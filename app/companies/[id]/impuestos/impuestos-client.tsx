"use client";

// Impuestos: IVA por periodo (con las facturas de venta y de proveedor), retención en la fuente y
// reteICA por mes (con la contabilidad), registro de pagos, vencimientos según el NIT y el perfil tributario.
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money, plural } from "@/lib/format";
import { inRange, rangeLabel } from "@/lib/periodos";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { monthPeriod, vatPeriods } from "@/lib/compras/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import { shortDay, standardDue } from "@/lib/tax/calendar";
import { CODE_LABEL, lastDigit, obligations, type PersonType, type TaxProfile, type VatPeriod } from "@/lib/tax/profile";
import { PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import Dialog from "@/components/dialog";
import { StatusTag } from "@/components/ventas-ui";

type Tax = "iva" | "retencion" | "ica";
type Line = { code: string; label: string; amount: number };
type Period = { tax: Tax; from: string; to: string; label: string; lines: Line[]; total: number };
type Payment = { id: string; tax: Tax; period_start: string; period_end: string; payment_date: string; amount: number; reference: string | null; status: string; treasury_accounts: { name: string } | null };
type Settings = { vat_responsible: boolean; vat_period: "bimestral" | "cuatrimestral"; withholding_agent: boolean; large_taxpayer: boolean };

const TAX_LABEL: Record<Tax, string> = { iva: "IVA", retencion: "Retención en la fuente", ica: "ReteICA" };
const FORM: Record<Tax, string> = { iva: "Formulario 300", retencion: "Formulario 350", ica: "Declaración municipal" };

export default function ImpuestosClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const { selection, range, setSelection } = useDateFilter({ screen: "impuestos", companyId, today, defaultValue: { kind: "preset", key: "anio" } });
  // Periodos que tocan las fechas elegidas, hasta tres años hacia atrás
  const toYear = Number((range.to ?? today).slice(0, 4));
  const fromYear = Math.max(Number((range.from ?? `${toYear - 2}`).slice(0, 4)), toYear - 2);
  const rFrom = range.from ?? `${fromYear}-01-01`;
  const rTo = range.to ?? today;
  const [settings, setSettings] = useState<Settings>({ vat_responsible: true, vat_period: "cuatrimestral", withholding_agent: true, large_taxpayer: false });
  const [profile, setProfile] = useState<TaxProfile | null>(null);
  const [nit, setNit] = useState("");
  const [company, setCompany] = useState("");
  const [periods, setPeriods] = useState<Period[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [treasury, setTreasury] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [pay, setPay] = useState<Period | null>(null);
  const [payDate, setPayDate] = useState(today);
  const [payFrom, setPayFrom] = useState("");
  const [payRef, setPayRef] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [comp, tr, tp, mem] = await Promise.all([
        supabase
          .from("companies")
          .select("name, nit, vat_responsible, vat_period, withholding_agent, large_taxpayer, person_type, rut_responsibilities, municipality_name, tax_profile_completed_at")
          .eq("id", companyId)
          .maybeSingle(),
        supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("tax_payments").select("id, tax, period_start, period_end, payment_date, amount, reference, status, treasury_accounts(name)").eq("company_id", companyId).order("payment_date", { ascending: false }),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      const s: Settings = {
        vat_responsible: comp.data?.vat_responsible !== false,
        vat_period: (comp.data?.vat_period as Settings["vat_period"]) ?? "cuatrimestral",
        withholding_agent: comp.data?.withholding_agent !== false,
        large_taxpayer: !!comp.data?.large_taxpayer,
      };
      const years = Array.from({ length: toYear - fromYear + 1 }, (_, k) => fromYear + k);
      const touches = (p: { from: string; to: string }) => p.from <= rTo && p.to >= rFrom && p.from <= today;
      const ivaP = years.flatMap((y) => vatPeriods(y, s.vat_period)).filter(touches);
      const months = years.flatMap((y) => Array.from({ length: 12 }, (_, k) => monthPeriod(`${y}-${String(k + 1).padStart(2, "0")}-01`))).filter(touches);
      const asks = [
        ...ivaP.map((p) => ({ tax: "iva" as Tax, ...p })),
        ...months.map((p) => ({ tax: "retencion" as Tax, ...p })),
        ...months.map((p) => ({ tax: "ica" as Tax, ...p })),
      ];
      const res = await Promise.all(asks.map((a) => supabase.rpc("tax_summary", { p_company_id: companyId, p_tax: a.tax, p_from: a.from, p_to: a.to })));
      if (!active) return;
      setSettings(s);
      setCompany((comp.data?.name as string | undefined) ?? "");
      setNit((comp.data?.nit as string | undefined) ?? "");
      setProfile(
        comp.data?.tax_profile_completed_at
          ? {
              person_type: comp.data.person_type as PersonType,
              nit: comp.data.nit as string,
              rut: (comp.data.rut_responsibilities as string[] | null) ?? [],
              vat_period: (comp.data.vat_period as VatPeriod | null) ?? "cuatrimestral",
              municipality_name: comp.data.municipality_name as string | null,
            }
          : null,
      );
      const trs = (tr.data as { id: string; name: string; kind: string }[]) ?? [];
      setTreasury(trs);
      setPayFrom((prev) => prev || trs.find((t) => t.kind !== "caja")?.id || trs[0]?.id || "");
      setPayments(((tp.data as unknown as Payment[]) ?? []).map((p) => ({ ...p, amount: Number(p.amount) })));
      setPeriods(
        asks.map((a, i) => {
          const lines = ((res[i].data as Line[] | null) ?? []).map((l) => ({ ...l, amount: Number(l.amount) }));
          const total = a.tax === "iva" ? lines.reduce((s2, l) => s2 + l.amount, 0) : lines.filter((l) => l.amount > 0).reduce((s2, l) => s2 + l.amount, 0);
          return { ...a, lines, total };
        }),
      );
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setError(res.find((r) => r.error)?.error?.message ?? null);
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, fromYear, toYear, rFrom, rTo, reload, today]);

  const dueOf = (p: Period) => {
    const y = Number(p.to.slice(0, 4));
    const m = Number(p.to.slice(5, 7));
    return m === 12 ? standardDue(y + 1, 1, lastDigit(nit)) : standardDue(y, m + 1, lastDigit(nit));
  };
  const paidOf = (p: Period) => payments.find((x) => x.status === "posted" && x.tax === p.tax && x.period_start === p.from);
  const state = (p: Period) => {
    const paid = paidOf(p);
    if (paid) return { tag: "paid", text: `Pagado el ${shortDate(paid.payment_date)}` };
    if (p.to >= today) return { tag: "open", text: "En curso" };
    if (p.total <= 0) return { tag: "draft", text: p.tax === "iva" && p.total < 0 ? "Saldo a favor" : "Sin saldo" };
    const due = p.tax === "ica" ? null : dueOf(p);
    return { tag: "due", text: due ? `${due < today ? "Venció" : "Vence"} el ${shortDay(due)}` : "Por pagar" };
  };
  const iva = periods.filter((p) => p.tax === "iva");
  const ret = periods.filter((p) => p.tax === "retencion");
  const ica = periods.filter((p) => p.tax === "ica" && p.lines.length > 0);
  const dueNow = periods.filter((p) => state(p).tag === "due");
  const current = iva.find((p) => p.to >= today) ?? iva[iva.length - 1];
  const shownPayments = payments.filter((p) => inRange(p.payment_date, range));
  const paidInRange = shownPayments.filter((p) => p.status === "posted");
  const paidTotal = paidInRange.reduce((s, p) => s + p.amount, 0);

  async function registerPayment() {
    if (!pay) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createSupabaseBrowserClient().rpc("register_tax_payment", {
      p_company_id: companyId,
      p_tax: pay.tax,
      p_from: pay.from,
      p_to: pay.to,
      p_date: payDate,
      p_treasury_id: payFrom,
      p_reference: payRef,
    });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(`Pago de ${TAX_LABEL[pay.tax]} de ${pay.label} registrado con su asiento.`);
    setPay(null);
    setReload((n) => n + 1);
  }

  async function voidPayment(p: Payment) {
    if (!window.confirm(`¿Anular el pago de ${TAX_LABEL[p.tax]} por ${money(p.amount)}? Se crea el asiento inverso.`)) return;
    setBusy(true);
    const { error: e } = await createSupabaseBrowserClient().rpc("void_tax_payment", { p_payment_id: p.id, p_date: today });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus("Pago anulado.");
    setReload((n) => n + 1);
  }

  function exportar() {
    downloadXlsx(fileName("Impuestos", company, rangeLabel(range)), [
      { name: "IVA", rows: [["Periodo", "Desde", "Hasta", "Generado", "Descontable", "Retenido", "A pagar", "Estado"], ...iva.map((p) => [p.label, p.from, p.to, ...["generado", "descontable", "retenido"].map((c) => p.lines.find((l) => l.code === c)?.amount ?? 0), p.total, state(p).text])] },
      { name: "Retención en la fuente", rows: [["Mes", "Concepto", "Cuenta", "Valor"], ...ret.flatMap((p) => p.lines.map((l) => [p.label, l.label, l.code, l.amount])), ...ret.map((p) => [p.label, "Total a pagar", "", p.total])] },
      { name: "ReteICA", rows: [["Mes", "Valor", "Estado"], ...ica.map((p) => [p.label, p.total, state(p).text])] },
      { name: "Pagos", rows: [["Impuesto", "Periodo", "Pagado el", "Cuenta", "Valor", "Estado"], ...shownPayments.map((p) => [TAX_LABEL[p.tax], `${p.period_start} a ${p.period_end}`, p.payment_date, p.treasury_accounts?.name ?? "", p.amount, p.status === "voided" ? "Anulado" : "Registrado"])] },
    ]);
  }

  const row = (p: Period) => {
    const st = state(p);
    const key = `${p.tax}-${p.from}`;
    return (
      <Fragment key={key}>
        <tr>
          <td>
            <button type="button" className="sc-link-btn" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
              {p.label}
            </button>
          </td>
          {p.tax === "iva" &&
            ["generado", "descontable", "retenido"].map((c) => (
              <td key={c} className="text-right">
                {money(p.lines.find((l) => l.code === c)?.amount ?? 0)}
              </td>
            ))}
          <td className="text-right">
            <strong>{money(p.total)}</strong>
          </td>
          <td className="text-center">
            <StatusTag status={st.tag}>{st.text}</StatusTag>
          </td>
          <td className="text-right">
            {canWrite && st.tag === "due" && (
              <button type="button" className="sc-btn sc-btn-sm" aria-label={`Registrar el pago de ${p.label}`} onClick={() => { setPay(p); setPayDate(today); setPayRef(""); }}>
                Pagar
              </button>
            )}
          </td>
        </tr>
        {open === key && p.tax !== "iva" && (
          <tr>
            <td colSpan={4}>
              {p.lines.length === 0 ? (
                <span className="text-gray-600">Sin retenciones en este mes.</span>
              ) : (
                <ul className="grid gap-1">
                  {p.lines.map((l) => (
                    <li key={l.code} className="flex justify-between gap-4">
                      <span>
                        {l.label} <small className="text-gray-600">· {l.code}</small>
                      </span>
                      <span>{money(l.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Impuestos"
        subtitle="Cuánto le debes a la DIAN por IVA y retenciones, calculado con tus propios documentos."
        actions={
          <>
            <button type="button" className="sc-btn" onClick={exportar} disabled={!loaded}>
              <Icon name="down" size={18} />
              Exportar a Excel
            </button>
          </>
        }
      />
      {status && <p className="sc-alert" data-tone="ok">{status}</p>}
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}

      <DateFilter
        value={selection}
        onChange={setSelection}
        today={today}
        presets={["mes-anterior", "anio", "anio-anterior"]}
        periodTypes={["mes", "bimestre", "cuatrimestre", "anio"]}
        allowAll={false}
        summary={plural(periods.filter((p) => p.tax !== "ica").length, "periodo", "periodos")}
        label="Periodos de impuestos"
      />

      <SummaryStrip
        items={[
          {
            label: current ? `IVA · ${current.label}` : "IVA",
            value: money(current?.total ?? 0),
            icon: "scale",
            tone: "lav",
            hint: current ? (current.to >= today ? "Va corriendo: el periodo sigue abierto" : state(current).text) : undefined,
          },
          {
            label: "Por pagar ahora",
            value: money(dueNow.reduce((s, p) => s + p.total, 0)),
            icon: "alert",
            tone: "coral",
            hint: dueNow.length ? `${dueNow.length} periodo(s) cerrado(s) sin pago` : "Nada pendiente",
            ...(dueNow.length ? { trend: "bad" as const } : {}),
          },
          { label: "Pagado en estas fechas", value: money(paidTotal), icon: "check-circle", tone: "mint", hint: plural(paidInRange.length, "pago", "pagos") },
          { label: "Retención de este mes", value: money(ret.find((p) => p.from <= today && p.to >= today)?.total ?? 0), icon: "coins", tone: "indigo", hint: "Se paga el mes siguiente" },
        ]}
      />

      <section className="sc-card">
        <div className="sc-head-row">
          <h2 className="sc-h2">
            IVA · {settings.vat_period === "bimestral" ? "bimestral" : "cuatrimestral"}
            <InfoTip>
              IVA a pagar = el IVA que cobraste en tus ventas, menos el IVA que pagaste en tus compras, menos el IVA que te retuvieron tus clientes.
              Se declara en el formulario 300 el mes siguiente al cierre del periodo, según el último dígito del NIT.
            </InfoTip>
          </h2>
        </div>
        {!settings.vat_responsible ? (
          <p className="mt-2 text-sm text-gray-600">Tu empresa está marcada como no responsable de IVA: no declara IVA.</p>
        ) : (
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Periodo</th>
                  <th className="text-right">Cobraste (generado)</th>
                  <th className="text-right">Pagaste (descontable)</th>
                  <th className="text-right">Te retuvieron</th>
                  <th className="text-right">A pagar</th>
                  <th className="text-center">Estado</th>
                  <th className="text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>{iva.map(row)}</tbody>
            </table>
          </div>
        )}
      </section>

      <div className="sc-doc-cols">
        <section className="sc-card">
          <h2 className="sc-h2">
            Retención en la fuente · mensual
            <InfoTip>
              Lo que les retuviste a tus proveedores (compras, servicios, honorarios, arriendos) y a tus empleados. No es plata tuya: se paga a la DIAN
              en el formulario 350 el mes siguiente. Toca un mes para ver el detalle.
            </InfoTip>
          </h2>
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Mes</th>
                  <th className="text-right">A pagar</th>
                  <th className="text-center">Estado</th>
                  <th className="text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>{[...ret].reverse().map(row)}</tbody>
            </table>
          </div>
        </section>
        <div className="sc-panel-col">
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>ReteICA</h3>
                <p>Retención del impuesto de industria y comercio que practicaste</p>
              </div>
            </header>
            {ica.length === 0 ? (
              <p className="text-sm text-gray-600">No has practicado reteICA en estas fechas.</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>{[...ica].reverse().map(row)}</tbody>
              </table>
            )}
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Perfil tributario</h3>
                <p>Lo que dice tu RUT y tus próximos vencimientos</p>
              </div>
              {canWrite && (
                <Link className="sc-btn sc-btn-sm" href={`/companies/${companyId}/perfil-tributario`}>
                  {profile ? "Editar" : "Completar"}
                </Link>
              )}
            </header>
            {profile ? (
              <>
                <ul className="flex flex-col gap-1 text-sm">
                  {profile.rut
                    .filter((c) => CODE_LABEL[c])
                    .map((c) => (
                      <li key={c}>
                        {CODE_LABEL[c]} <span className="text-gray-600">· {c}</span>
                        {c === "48" && <span className="text-gray-600"> · IVA {settings.vat_period}</span>}
                      </li>
                    ))}
                </ul>
                <ul className="sc-tl mt-3">
                  {obligations(profile, today)
                    .filter((o) => o.due)
                    .slice(0, 4)
                    .map((o) => (
                      <li key={o.key}>
                        <span>
                          {o.name} · {o.period}
                          <small>
                            Vence el {shortDay(o.due as string)} · {o.form}
                          </small>
                        </span>
                      </li>
                    ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-gray-600">
                Completa el perfil tributario y la app te dice qué impuestos declaras, cada cuánto y cuándo vencen para tu NIT.
              </p>
            )}
          </section>
        </div>
      </div>

      <section className="sc-card">
        <h2 className="sc-h2">Pagos de impuestos</h2>
        {shownPayments.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">{payments.length === 0 ? "Todavía no has registrado pagos de impuestos." : "No hay pagos de impuestos en estas fechas."}</p>
        ) : (
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Impuesto</th>
                  <th className="text-left">Periodo</th>
                  <th className="text-center">Pagado el</th>
                  <th className="text-left">Salió de</th>
                  <th className="text-right">Valor</th>
                  <th className="text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownPayments.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {TAX_LABEL[p.tax]}
                      <span className="sc-cell-sub">{FORM[p.tax]}</span>
                    </td>
                    <td>
                      {shortDate(p.period_start)} a {shortDate(p.period_end)}
                    </td>
                    <td className="text-center">{shortDate(p.payment_date)}</td>
                    <td>{p.treasury_accounts?.name}</td>
                    <td className="text-right">{p.status === "voided" ? <s>{money(p.amount)}</s> : money(p.amount)}</td>
                    <td className="text-right">
                      {p.status === "voided" ? (
                        <StatusTag status="reversed">Anulado</StatusTag>
                      ) : (
                        canWrite && (
                          <button type="button" className="sc-btn sc-btn-sm" disabled={busy} onClick={() => voidPayment(p)}>
                            Anular
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sc-note mt-3">
          Las fechas para declarar y pagar dependen del último dígito del NIT: revísalas en el calendario tributario de la DIAN. La facturación
          electrónica y la presentación de los formularios ante la DIAN estarán disponibles muy pronto.
        </p>
      </section>

      {pay && (
        <Dialog
          open
          onClose={() => setPay(null)}
          title={`Pago de ${TAX_LABEL[pay.tax]}`}
          subtitle={`${pay.label} · ${FORM[pay.tax]}`}
          footer={
            <>
              <button type="button" className="sc-btn" onClick={() => setPay(null)}>
                Cancelar
              </button>
              <button type="button" className="sc-btn-primary" disabled={busy || !payFrom} onClick={registerPayment}>
                {busy ? "Registrando..." : `Registrar pago de ${money(pay.total)}`}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1 text-sm">
              {pay.lines.filter((l) => pay.tax === "iva" || l.amount > 0).map((l) => (
                <li key={l.code} className="flex justify-between gap-4">
                  <span>{l.label}</span>
                  <span>{money(l.amount)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-4 border-t pt-1 font-semibold">
                <span>Total a pagar</span>
                <span>{money(pay.total)}</span>
              </li>
            </ul>
            <label className="sc-form-field">
              Fecha del pago
              <input className="sc-input" type="date" value={payDate} max={today} onChange={(e) => setPayDate(e.target.value)} />
            </label>
            <label className="sc-form-field">
              Pagaste desde
              <select className="sc-input" value={payFrom} onChange={(e) => setPayFrom(e.target.value)}>
                {treasury.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-form-field">
              Referencia (opcional)
              <input className="sc-input" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Ej.: número del formulario" maxLength={120} />
            </label>
            {error && <p className="text-sm text-red-700">{error}</p>}
          </div>
        </Dialog>
      )}
    </main>
  );
}
