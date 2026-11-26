"use client";

// Cuenta personal › Tus ingresos y facturas: si tiene RUT y si es responsable de IVA, los ingresos que
// no llegan con factura (con su soporte) y las facturas electrónicas que sube en XML o ZIP.
import Link from "next/link";
import { useMemo, useState } from "react";
import Dialog from "@/components/dialog";
import { Icon } from "@/components/icons";
import MoneyInput from "@/components/money-input";
import { YearSelect, YesNo, counterpart, invoiceDetail, invoiceValue } from "@/components/personal-ui";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { ORIGIN_KEYS, ORIGINS, type Origin } from "@/lib/personal/catalog";
import { classifyInvoice, guessCategory } from "@/lib/personal/einvoice";
import { readInvoiceFiles, type ReadProblem } from "@/lib/personal/files";
import { rentaYear, yearTotals } from "@/lib/personal/renta";
import { usePersonal, yearOptions, type PersonalIncome, type PersonalProfile } from "@/lib/personal/use-personal";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { joinEs } from "@/lib/tax/params";

type IncomeDraft = { id: string | null; origin: Origin; payer: string; amount: number | null; has_support: boolean; note: string };
type UploadReport = { read: number; inserted: number; repeated: number; review: number; otherYears: number[]; problems: ReadProblem[] };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function PersonalClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [year, setYear] = useState(() => rentaYear(today));
  const { data, error, reload } = usePersonal(companyId, year);
  const [profile, setProfile] = useState<PersonalProfile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<IncomeDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<UploadReport | null>(null);

  const base = `/companies/${companyId}`;
  const canEdit = data?.role === "owner" || data?.role === "accountant";
  const rut = profile ?? data?.profile ?? { has_rut: null, iva_responsible: null };
  const totals = useMemo(() => (data ? yearTotals(data.incomes, data.invoices, year) : null), [data, year]);

  // Pasos del diseño: el actual es el primero que falta
  const rutDone = rut.has_rut === false || (rut.has_rut === true && rut.iva_responsible !== null);
  const steps = [
    { n: 1, label: "Tu RUT", href: "#rut", done: rutDone },
    { n: 2, label: "Ingresos", href: "#ingresos", done: (data?.incomes.length ?? 0) > 0 },
    { n: 3, label: "Facturas", href: "#facturas", done: (totals?.facturas ?? 0) > 0 && (totals?.porRevisar ?? 0) === 0 },
    { n: 4, label: "Renta", href: `${base}/renta`, done: false },
  ];
  const current = steps.find((s) => !s.done)?.n ?? 4;

  async function saveProfile(next: PersonalProfile) {
    setProfile(next);
    setMsg(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.from("personal_profiles").upsert({ company_id: companyId, ...next }, { onConflict: "company_id" });
    if (e) {
      setProfile(null);
      setMsg(e.message);
      return;
    }
    reload();
  }

  function openNew() {
    setDraftError(null);
    setDraft({ id: null, origin: "salario", payer: "", amount: null, has_support: false, note: "" });
  }

  function openEdit(inc: PersonalIncome) {
    setDraftError(null);
    setDraft({ id: inc.id, origin: inc.origin, payer: inc.payer, amount: inc.amount, has_support: inc.has_support, note: inc.note ?? "" });
  }

  async function saveIncome() {
    if (!draft) return;
    if (!draft.payer.trim()) return setDraftError(`Escribe ${ORIGINS[draft.origin].payer.toLowerCase()}`);
    if (!draft.amount || draft.amount <= 0) return setDraftError("Escribe el valor del año");
    setSaving(true);
    setDraftError(null);
    const row = {
      company_id: companyId,
      year,
      origin: draft.origin,
      payer: draft.payer.trim(),
      amount: draft.amount,
      has_support: draft.has_support,
      note: draft.note.trim() || null,
    };
    const supabase = createSupabaseBrowserClient();
    const { error: e } = draft.id
      ? await supabase.from("personal_incomes").update(row).eq("id", draft.id)
      : await supabase.from("personal_incomes").insert(row);
    setSaving(false);
    if (e) return setDraftError(e.message);
    setDraft(null);
    reload();
  }

  async function deleteIncome() {
    if (!draft?.id) return;
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.from("personal_incomes").delete().eq("id", draft.id);
    setSaving(false);
    if (e) return setDraftError(e.message);
    setDraft(null);
    reload();
  }

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (!data || list.length === 0 || busy) return;
    setBusy(true);
    setReport(null);
    setMsg(null);
    try {
      const inputs = await Promise.all(list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const read = await readInvoiceFiles(inputs);
      const problems = [...read.problems];
      const rows = read.items.flatMap(({ file, invoice: inv }) => {
        if (inv.cufe.length < 8 || inv.cufe.length > 200) {
          problems.push({ file, error: "El CUFE de la factura no es válido" });
          return [];
        }
        const currency = /^[A-Z]{3}$/.test(inv.currency) ? inv.currency : "COP";
        // En otra moneda no se suma sola: queda por revisar
        const kind = currency === "COP" ? classifyInvoice(inv, data.company.nit) : "revisar";
        return [
          {
            company_id: companyId,
            cufe: inv.cufe,
            doc_type: inv.docType,
            kind,
            number: inv.number?.slice(0, 60) ?? null,
            issue_date: inv.issueDate,
            issuer_id: inv.issuer.id?.slice(0, 30) ?? null,
            issuer_name: inv.issuer.name?.slice(0, 300) ?? null,
            customer_id: inv.customer.id?.slice(0, 30) ?? null,
            customer_name: inv.customer.name?.slice(0, 300) ?? null,
            currency,
            subtotal: inv.subtotal,
            taxes: inv.taxes,
            total: inv.total,
            category: kind === "compra" ? guessCategory(inv.issuer.name, inv.description) : "otros",
            description: inv.description,
            file_name: file.slice(-200),
          },
        ];
      });
      const supabase = createSupabaseBrowserClient();
      const inserted: { kind: string; issue_date: string }[] = [];
      for (let i = 0; i < rows.length; i += 200) {
        const { data: ins, error: e } = await supabase
          .from("personal_invoices")
          .upsert(rows.slice(i, i + 200), { onConflict: "company_id,cufe", ignoreDuplicates: true })
          .select("kind, issue_date");
        if (e) throw new Error(e.message);
        inserted.push(...((ins ?? []) as { kind: string; issue_date: string }[]));
      }
      const otherYears = [...new Set(inserted.map((x) => Number(x.issue_date.slice(0, 4))).filter((y) => y !== year))].sort();
      setReport({
        read: rows.length,
        inserted: inserted.length,
        repeated: rows.length - inserted.length + read.repeated,
        review: inserted.filter((x) => x.kind === "revisar").length,
        otherYears,
        problems,
      });
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No pudimos subir las facturas");
    } finally {
      setBusy(false);
    }
  }

  const recent = (data?.invoices ?? []).filter((i) => i.kind !== "descartada").slice(0, 5);

  return (
    <main className="sc-page sc-page-wide gap-6">
      <header className="sc-panel-header sc-panel-head">
        <div>
          <p className="sc-eyebrow">
            Contabilidad personal · <YearSelect value={year} options={yearOptions(today)} onChange={setYear} />
          </p>
          <h1>Tus ingresos y facturas</h1>
        </div>
        <nav className="sc-head-actions sc-pills" aria-label="Pasos">
          {steps.map((s) => (
            <a
              key={s.n}
              href={s.href}
              className="sc-pill"
              data-state={s.done ? "done" : s.n === current ? "current" : "todo"}
              aria-current={s.n === current ? "step" : undefined}
            >
              {s.done && <Icon name="check" size={14} />}
              {s.n} {s.label}
            </a>
          ))}
        </nav>
      </header>

      {error && (
        <p className="sc-alert" data-tone="warn">
          {error}
        </p>
      )}
      {msg && (
        <p className="sc-alert" data-tone="warn" role="alert">
          {msg}
        </p>
      )}

      {!data || !totals ? (
        !error && <p className="text-sm text-gray-600">Cargando…</p>
      ) : (
        <div className="sc-personal-grid">
          <div className="sc-panel-col">
            <section className="sc-panel-card" id="rut" aria-labelledby="rut-t">
              <div className="sc-panel-card-head">
                <h3 id="rut-t">Tu RUT</h3>
              </div>
              <div className="sc-yn-row">
                <span>¿Tienes RUT?</span>
                <YesNo
                  label="¿Tienes RUT?"
                  value={rut.has_rut}
                  disabled={!canEdit}
                  onChange={(v) => saveProfile({ has_rut: v, iva_responsible: v ? rut.iva_responsible : null })}
                />
              </div>
              {rut.has_rut === true && (
                <div className="sc-yn-row">
                  <span>¿Eres responsable de IVA?</span>
                  <YesNo
                    label="¿Eres responsable de IVA?"
                    value={rut.iva_responsible}
                    disabled={!canEdit}
                    onChange={(v) => saveProfile({ has_rut: true, iva_responsible: v })}
                  />
                </div>
              )}
              <p className="sc-pnote">
                {rut.has_rut === false
                  ? "Sin RUT igual llevas tus cuentas aquí. Si llegas a un tope de renta, te lo decimos para que te inscribas antes de declarar."
                  : "Si eres responsable de IVA, debes declarar renta aunque no llegues a los topes."}
              </p>
            </section>

            <section className="sc-panel-card" id="ingresos" aria-labelledby="ing-t">
              <div className="sc-panel-card-head">
                <div>
                  <h3 id="ing-t">Ingresos que no llegan con factura</h3>
                  <p>Valor de todo {year}</p>
                </div>
                {canEdit && (
                  <button type="button" className="sc-btn sc-btn-sm" onClick={openNew}>
                    <Icon name="plus" size={16} /> Agregar ingreso
                  </button>
                )}
              </div>
              {data.incomes.length === 0 ? (
                <p className="text-sm text-gray-600">Salario, arriendos, pensión, intereses… Agrégalos con el valor del año y dinos si ya tienes el soporte.</p>
              ) : (
                <div className="sc-scroll-x">
                  <table className="sc-ptable">
                    <thead>
                      <tr>
                        <th>Origen</th>
                        <th>De quién</th>
                        <th className="num">Valor del año</th>
                        <th className="sc-hide-sm">Soporte</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.incomes.map((inc) => (
                        <tr key={inc.id}>
                          <td>{ORIGINS[inc.origin].label}</td>
                          <td>
                            {canEdit ? (
                              <button type="button" className="sc-linkbtn" onClick={() => openEdit(inc)}>
                                {inc.payer}
                              </button>
                            ) : (
                              inc.payer
                            )}
                            <span className="sc-tag sc-only-sm" data-status={inc.has_support ? "ok" : "missing"}>
                              {inc.has_support ? ORIGINS[inc.origin].support : ORIGINS[inc.origin].missing}
                            </span>
                          </td>
                          <td className="num">{money(inc.amount)}</td>
                          <td className="sc-hide-sm">
                            <span className="sc-tag" data-status={inc.has_support ? "ok" : "missing"}>
                              {inc.has_support ? ORIGINS[inc.origin].support : ORIGINS[inc.origin].missing}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {data.incomes.length > 1 && (
                      <tfoot>
                        <tr>
                          <td colSpan={2}>
                            <strong>Total</strong>
                          </td>
                          <td className="num">
                            <strong>{money(totals.sinFactura)}</strong>
                          </td>
                          <td className="sc-hide-sm" />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              )}
              <p className="sc-pnote">{ORIGINS.salario.hint}</p>
            </section>
          </div>

          <section className="sc-panel-card" id="facturas" aria-labelledby="fac-t">
            <div className="sc-panel-card-head">
              <h3 id="fac-t">Facturas electrónicas</h3>
            </div>
            {canEdit && (
              <label
                className="sc-drop"
                data-over={over || undefined}
                aria-busy={busy}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  void upload(e.dataTransfer.files);
                }}
              >
                <Icon name="upload" size={24} />
                <span className="sc-drop-title">{busy ? "Leyendo tus facturas…" : "Arrastra los XML o ZIP que te llegan al correo"}</span>
                <span className="sc-drop-sub">O toca para escogerlos. Las que tú emites cuentan como ingreso; las que te emiten a ti, como compras.</span>
                <input
                  type="file"
                  multiple
                  accept=".xml,.zip"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    if (e.target.files) void upload(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            )}

            {report && (
              <div className="sc-alert mt-3" data-tone={report.problems.length > 0 || report.review > 0 ? "warn" : "ok"} role="status">
                <p>
                  Leímos {plural(report.read, "factura", "facturas")}: {plural(report.inserted, "nueva", "nuevas")}
                  {report.repeated > 0 ? `, ${report.repeated} ya estaban` : ""}
                  {report.review > 0 ? `, ${report.review} por revisar` : ""}.
                </p>
                {report.otherYears.length > 0 && <p>Algunas son de {joinEs(report.otherYears.map(String))}: cambia el año arriba para verlas.</p>}
                {report.review > 0 && (
                  <p>
                    <Link href={`${base}/personal/facturas?anio=${year}&ver=revisar`}>Revisa las que no traen tu documento</Link>
                  </p>
                )}
                {report.problems.length > 0 && (
                  <details>
                    <summary>{plural(report.problems.length, "archivo no se pudo leer", "archivos no se pudieron leer")}</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {report.problems.map((p, i) => (
                        <li key={`${p.file}-${i}`}>
                          {p.file}: {p.error}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            {recent.length === 0 ? (
              <p className="mt-3 text-sm text-gray-600">Todavía no hay facturas de {year}.</p>
            ) : (
              <ul className="sc-invlist">
                {recent.map((inv) => (
                  <li key={inv.id}>
                    <div>
                      <strong>{counterpart(inv)}</strong>
                      <small>{invoiceDetail(inv)}</small>
                    </div>
                    <span className="num">{money(invoiceValue(inv))}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="sc-inv-foot">
              <span>
                {plural(totals.facturas, "factura", "facturas")} en {year}
                {totals.porRevisar > 0 ? ` · ${totals.porRevisar} por revisar` : ""} ·{" "}
                <Link href={`${base}/personal/facturas?anio=${year}`}>Ver todas</Link>
              </span>
              <span>
                Compras <strong>{money(totals.compras)}</strong>
              </span>
            </div>
          </section>
        </div>
      )}

      <Dialog
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Editar ingreso" : "Agregar ingreso"}
        subtitle={`Lo que recibiste en todo ${year}`}
        icon="coins"
        footer={
          <>
            {draft?.id && (
              <button type="button" className="sc-btn-warn" disabled={saving} onClick={deleteIncome}>
                Eliminar
              </button>
            )}
            <button type="button" className="sc-btn" onClick={() => setDraft(null)}>
              Cancelar
            </button>
            <button type="button" className="sc-btn-primary" disabled={saving} onClick={saveIncome}>
              {saving ? "Guardando…" : "Guardar"}
            </button>
          </>
        }
      >
        {draft && (
          <div className="flex flex-col gap-3">
            <label className="sc-form-field">
              De dónde viene
              <select className="sc-input" value={draft.origin} onChange={(e) => setDraft({ ...draft, origin: e.target.value as Origin })}>
                {ORIGIN_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {ORIGINS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-form-field">
              {ORIGINS[draft.origin].payer}
              <input
                className="sc-input"
                value={draft.payer}
                maxLength={160}
                placeholder={ORIGINS[draft.origin].example}
                onChange={(e) => setDraft({ ...draft, payer: e.target.value })}
              />
            </label>
            <label className="sc-form-field">
              Valor del año
              <MoneyInput value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} />
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={draft.has_support} onChange={(e) => setDraft({ ...draft, has_support: e.target.checked })} />
              <span>
                Ya tengo el soporte ({ORIGINS[draft.origin].support.toLowerCase()})
                <small className="block text-gray-600">{ORIGINS[draft.origin].hint}</small>
              </span>
            </label>
            <label className="sc-form-field">
              Nota (opcional)
              <input className="sc-input" value={draft.note} maxLength={300} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </label>
            {draftError && (
              <p className="text-sm text-red-700" role="alert">
                {draftError}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </main>
  );
}
