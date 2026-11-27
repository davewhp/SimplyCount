"use client";

// Cuenta personal › Mi renta: compara lo que la persona registró con los cinco topes del año que declara
// (con la UVT de ESE año) y si es responsable de IVA. Dice si debe declarar, cuándo y con qué UVT.
import Link from "next/link";
import { useMemo, useState } from "react";
import Dialog from "@/components/dialog";
import MoneyInput from "@/components/money-input";
import { YearSelect } from "@/components/personal-ui";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { CATEGORIES, CATEGORY_KEYS, ORIGINS } from "@/lib/personal/catalog";
import { MARK, TOPE_LABELS, invoiceAmount, rentaCheck, rentaYear, whenToFile, yearTotals, type TopeRow } from "@/lib/personal/renta";
import { usePersonal, yearOptions, type RentaInputs } from "@/lib/personal/use-personal";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { joinEs, missingMessage } from "@/lib/tax/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { PrintButton } from "@/components/descargas";

const STATUS_LABEL: Record<TopeRow["status"], string> = {
  supera: "Supera el tope",
  cerca: "Cerca del tope",
  debajo: "Por debajo",
  falta: "Sin indicar",
};

const uvtText = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });

export default function RentaClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [year, setYear] = useState(() => rentaYear(today));
  const { data, error, reload } = usePersonal(companyId, year);
  const { table, error: taxError } = useTaxTable();
  const [form, setForm] = useState<RentaInputs | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showData, setShowData] = useState(false);

  const base = `/companies/${companyId}`;
  const canEdit = data?.role === "owner" || data?.role === "accountant";
  const totals = useMemo(() => (data ? yearTotals(data.incomes, data.invoices, year) : null), [data, year]);
  const result = useMemo(() => {
    if (!data || !totals || !table) return null;
    return rentaCheck(
      {
        year,
        ingresos: totals.ingresos,
        compras: totals.compras,
        patrimonio: data.inputs.patrimonio_bruto,
        consignaciones: data.inputs.consignaciones,
        tarjeta: data.inputs.consumos_tarjeta,
        ivaResponsible: data.profile.has_rut === false ? false : data.profile.iva_responsible,
      },
      table,
    );
  }, [data, totals, table, year]);

  const yearOpen = year >= Number(today.slice(0, 4));

  async function saveInputs() {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.from("personal_renta_inputs").upsert({ company_id: companyId, year, ...form }, { onConflict: "company_id,year" });
    setSaving(false);
    if (e) return setFormError(e.message);
    setForm(null);
    reload();
  }

  // Resultado en palabras
  let title = "";
  let lead = "";
  let more: string[] = [];
  if (result && !result.ok) {
    title = `Falta la UVT de ${year}`;
    lead = missingMessage(result.missing, year);
  } else if (result?.ok && result.must) {
    title = "Sí debes declarar renta";
    lead = result.reasons[0];
    more = result.reasons.slice(1);
  } else if (result?.ok && result.pending.length > 0) {
    title = "Por ahora no llegas a los topes";
    lead = `Te falta indicar ${joinEs(result.pending.map((k) => TOPE_LABELS[k].toLowerCase()))} para darte el resultado completo.`;
  } else if (result?.ok) {
    title = yearOpen ? "Por ahora no debes declarar renta" : "No debes declarar renta";
    lead = yearOpen
      ? "Con lo que llevas registrado del año no llegas a ningún tope. Revísalo de nuevo cuando cierre el año."
      : "No llegas a ningún tope y no eres responsable de IVA.";
  }

  const iva = data?.profile.has_rut === false ? false : data?.profile.iva_responsible ?? null;
  const byOrigin = (data?.incomes ?? []).reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.origin]: (acc[i.origin] ?? 0) + i.amount }), {});
  const byCategory = (data?.invoices ?? [])
    .filter((i) => i.kind === "compra")
    .reduce<Record<string, { n: number; total: number }>>((acc, i) => {
      const cur = acc[i.category] ?? { n: 0, total: 0 };
      return { ...acc, [i.category]: { n: cur.n + 1, total: cur.total + invoiceAmount(i) } };
    }, {});

  return (
    <main className="sc-page sc-page-wide gap-6">
      <header className="sc-panel-header sc-panel-head">
        <div>
          <p className="sc-eyebrow">
            Contabilidad personal{data ? ` · ${data.company.name}` : ""} · <YearSelect value={year} options={yearOptions(today)} onChange={setYear} />
          </p>
          <h1>¿Debes declarar renta por el año {year}?</h1>
        </div>
        {canEdit && data && (
          <div className="sc-head-actions">
            <button
              type="button"
              className="sc-btn"
              onClick={() => {
                setFormError(null);
                setForm({ ...data.inputs });
              }}
            >
              Actualizar mis datos
            </button>
          </div>
        )}
      </header>

      {(error || taxError) && (
        <p className="sc-alert" data-tone="warn" role="alert">
          {error ?? `${taxError}. Vuelve a cargar la página.`}
        </p>
      )}

      {!result || !data || !totals ? (
        !error && !taxError && <p className="text-sm text-gray-600">Cargando…</p>
      ) : (
        <>
          <div className="sc-renta-grid">
            <section className="sc-panel-card" aria-labelledby="topes-t">
              <div className="sc-panel-card-head">
                <h3 id="topes-t">Los topes del año {year}</h3>
                <p className="text-sm text-gray-600">Basta con superar uno · la línea marca el tope</p>
              </div>
              {result.ok ? (
                result.rows.map((r) => (
                  <div key={r.key} className="sc-tope">
                    <div className="sc-tope-head">
                      <span>
                        <strong>{r.label}</strong> <small>· {r.source}</small>
                      </span>
                      <span className="sc-tope-badge" data-status={r.status}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </div>
                    <div
                      className="sc-tope-bar"
                      role="img"
                      aria-label={`${r.label}: ${r.value === null ? "sin indicar" : money(r.value)}; tope ${money(r.tope)}`}
                    >
                      <i style={{ width: `${r.fill * 100}%` }} />
                      <b style={{ left: `${MARK * 100}%` }} />
                    </div>
                    <div className="sc-tope-foot">
                      <span>
                        Tú:{" "}
                        {r.value === null ? (
                          canEdit ? (
                            <button type="button" onClick={() => setForm({ ...data.inputs })}>
                              indícalo
                            </button>
                          ) : (
                            "sin indicar"
                          )
                        ) : (
                          <strong>{money(r.value)}</strong>
                        )}
                      </span>
                      <span>
                        Tope {uvtText(r.topeUvt)} UVT: {money(r.tope)}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-gray-600">Cuando quede cargada la UVT de {year} verás aquí cada tope.</p>
              )}
              <div className="sc-tope-iva">
                <strong>Responsable de IVA al 31 de diciembre</strong>
                {iva === null ? (
                  <Link href={`${base}/personal#rut`} className="sc-tope-badge" data-status="falta">
                    Sin responder
                  </Link>
                ) : (
                  <span className="sc-tope-badge" data-status={iva ? "supera" : "debajo"}>
                    {iva ? "Sí" : "No"}
                  </span>
                )}
              </div>
            </section>

            <aside className="sc-result" aria-live="polite">
              <span className="sc-result-tag">Resultado</span>
              <h2>{title}</h2>
              <p>{lead}</p>
              {more.length > 0 && (
                <ul>
                  {more.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
              {result.ok && (
                <>
                  <hr />
                  {result.must && (
                    <div>
                      <h3>¿Cuándo?</h3>
                      <p>{whenToFile(year, today)}</p>
                    </div>
                  )}
                  <div>
                    <h3>¿Con qué UVT?</h3>
                    <p>
                      La de {year} ({money(result.uvt)}), porque los topes se calculan con la UVT del año que declaras.
                    </p>
                  </div>
                </>
              )}
              <button type="button" className="sc-result-btn" onClick={() => setShowData((v) => !v)} aria-expanded={showData}>
                {showData ? "Ocultar mis datos" : "Ver mis datos para la declaración"}
              </button>
            </aside>
          </div>

          <p className="sc-disclaimer">Es una orientación con los datos que registraste. Revísala con tu contador antes de declarar.</p>

          {showData && (
            <section className="sc-panel-card sc-ddata" aria-labelledby="dd-t">
              <div className="sc-panel-card-head">
                <div>
                  <h3 id="dd-t">Tus datos de {year}</h3>
                  <p>Para llevarle a tu contador o tenerlos a mano al declarar.</p>
                </div>
                <span className="sc-noprint">
                  <PrintButton companyId={companyId} module="renta" title={`Mi renta · datos de ${year}`} className="sc-btn sc-btn-sm">
                    Imprimir
                  </PrintButton>
                </span>
              </div>

              <h4>Ingresos</h4>
              <table className="sc-ptable">
                <tbody>
                  {Object.entries(byOrigin).map(([o, v]) => (
                    <tr key={o}>
                      <td>{ORIGINS[o as keyof typeof ORIGINS].label}</td>
                      <td className="num">{money(v)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>Facturas que emitiste (sin IVA)</td>
                    <td className="num">{money(totals.facturado)}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Ingresos brutos</strong>
                    </td>
                    <td className="num">
                      <strong>{money(totals.ingresos)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
              {data.incomes.some((i) => !i.has_support) && (
                <p className="sc-pnote">
                  Te falta el soporte de: {joinEs(data.incomes.filter((i) => !i.has_support).map((i) => `${ORIGINS[i.origin].label.toLowerCase()} (${i.payer})`))}.
                </p>
              )}

              <h4>Compras y consumos de tus facturas</h4>
              <table className="sc-ptable">
                <tbody>
                  {CATEGORY_KEYS.filter((c) => byCategory[c]).map((c) => (
                    <tr key={c}>
                      <td>
                        {CATEGORIES[c]} <small>{byCategory[c].n} factura(s)</small>
                      </td>
                      <td className="num">{money(byCategory[c].total)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <strong>Total</strong>
                    </td>
                    <td className="num">
                      <strong>{money(totals.compras)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>

              <h4>Lo que indicaste</h4>
              <table className="sc-ptable">
                <tbody>
                  <tr>
                    <td>Patrimonio bruto al 31 de diciembre</td>
                    <td className="num">{data.inputs.patrimonio_bruto === null ? "Sin indicar" : money(data.inputs.patrimonio_bruto)}</td>
                  </tr>
                  <tr>
                    <td>Consignaciones, depósitos e inversiones</td>
                    <td className="num">{data.inputs.consignaciones === null ? "Sin indicar" : money(data.inputs.consignaciones)}</td>
                  </tr>
                  <tr>
                    <td>Consumos con tarjeta de crédito</td>
                    <td className="num">{data.inputs.consumos_tarjeta === null ? "Sin indicar" : money(data.inputs.consumos_tarjeta)}</td>
                  </tr>
                  <tr>
                    <td>Responsable de IVA</td>
                    <td className="num">{iva === null ? "Sin responder" : iva ? "Sí" : "No"}</td>
                  </tr>
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      <Dialog
        open={!!form}
        onClose={() => setForm(null)}
        title="Actualizar mis datos"
        subtitle={`Lo que la app no sabe de tu año ${year}. Si no sabes un valor, déjalo vacío.`}
        icon="pencil"
        footer={
          <>
            <button type="button" className="sc-btn" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <button type="button" className="sc-btn-primary" disabled={saving} onClick={saveInputs}>
              {saving ? "Guardando…" : "Guardar"}
            </button>
          </>
        }
      >
        {form && (
          <div className="flex flex-col gap-3">
            <label className="sc-form-field">
              Patrimonio bruto al 31 de diciembre de {year}
              <MoneyInput value={form.patrimonio_bruto} onChange={(v) => setForm({ ...form, patrimonio_bruto: v })} />
              <small>Lo que tienes a esa fecha (casa, carro, ahorros, inversiones…) por su valor, sin restar deudas.</small>
            </label>
            <label className="sc-form-field">
              Consignaciones, depósitos e inversiones de {year}
              <MoneyInput value={form.consignaciones} onChange={(v) => setForm({ ...form, consignaciones: v })} />
              <small>Todo lo que entró a tus cuentas, billeteras y fondos durante el año.</small>
            </label>
            <label className="sc-form-field">
              Consumos con tarjeta de crédito de {year}
              <MoneyInput value={form.consumos_tarjeta} onChange={(v) => setForm({ ...form, consumos_tarjeta: v })} />
              <small>Lo que pagaste con tarjetas de crédito, según los extractos.</small>
            </label>
            {formError && (
              <p className="text-sm text-red-700" role="alert">
                {formError}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </main>
  );
}
