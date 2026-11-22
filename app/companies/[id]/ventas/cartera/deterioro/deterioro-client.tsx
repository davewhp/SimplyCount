"use client";

// Deterioro de cartera: calcula a una fecha cuánto de la cartera vencida probablemente no se va a
// cobrar (por edades o factura por factura) y registra la diferencia con lo que ya estaba
// (impairment_preview muestra el cálculo; run_impairment lo guarda y crea el asiento).
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { IMPAIRMENT_BANDS, IMPAIRMENT_DEFAULT_RATES, impairmentBand, impairmentEntry, shortDate } from "@/lib/ventas/calc";
import { DateChip, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import { EntryTable, TotalsBox } from "@/components/ventas-ui";

type Row = {
  invoice_id: string;
  number: string;
  tercero_id: string;
  days_overdue: number;
  balance: number;
  pct: number;
  is_manual: boolean;
  required: number;
  previous: number;
};
type Run = { id: string; run_date: string; rates: number[]; total_required: number; increase: number; decrease: number };
type Method = "edades" | "factura";

// "5", "5,5" o "5.5" → 5,5; vacío → 0; fuera de 0 a 100 → null
const parsePct = (s: string) => {
  if (!s.trim()) return 0;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};
const pctText = (n: number) => `${n.toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
const signed = (n: number) => (n < 0 ? `−${money(-n)}` : money(n));

export default function DeterioroClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [names, setNames] = useState<Record<string, string>>({});
  const [runs, setRuns] = useState<Run[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [ready, setReady] = useState(false);
  const [reload, setReload] = useState(0);

  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<Method>("edades");
  const [rates, setRates] = useState<string[]>(IMPAIRMENT_DEFAULT_RATES.map(String));
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Datos de la empresa: clientes, cálculos anteriores y permisos. Al abrir la página se parte de
  // los porcentajes del último cálculo (después de registrar se dejan los que están en pantalla).
  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [ter, run, mem] = await Promise.all([
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase
          .from("impairment_runs")
          .select("id, run_date, rates, total_required, increase, decrease")
          .eq("company_id", companyId)
          .order("run_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(12),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      const list = ((run.data as Record<string, unknown>[]) ?? []).map((r) => ({
        id: String(r.id),
        run_date: String(r.run_date),
        rates: ((r.rates as unknown[]) ?? []).map(Number),
        total_required: Number(r.total_required),
        increase: Number(r.increase),
        decrease: Number(r.decrease),
      }));
      setRuns(list);
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      const last = list[0];
      if (last && reload === 0) {
        // Se parte de lo que se usó la última vez, incluidos los porcentajes individuales
        const manual = await supabase.from("impairment_lines").select("invoice_id, pct").eq("run_id", last.id).eq("is_manual", true);
        if (!active) return;
        const byAge = last.rates.some((r) => r > 0);
        setMethod(byAge ? "edades" : "factura");
        if (byAge) setRates(last.rates.map(String));
        setOverrides(Object.fromEntries(((manual.data as { invoice_id: string; pct: number }[]) ?? []).map((l) => [l.invoice_id, String(Number(l.pct))])));
      }
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, reload]);

  const rateNums = method === "factura" ? [0, 0, 0, 0] : rates.map(parsePct);
  const overrideEntries = Object.entries(overrides).map(([k, v]) => [k, parsePct(v)] as const);
  const invalid = rateNums.some((r) => r === null) || overrideEntries.some(([, v]) => v === null);
  const pRates = JSON.stringify(rateNums);
  const pOverrides = JSON.stringify(Object.fromEntries(overrideEntries));

  // Cálculo a la fecha elegida (se recalcula al cambiar la fecha o un porcentaje)
  useEffect(() => {
    if (!ready || invalid || !date) return;
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      const supabase = createSupabaseBrowserClient();
      const { data, error: e } = await supabase.rpc("impairment_preview", {
        p_company_id: companyId,
        p_date: date,
        p_rates: JSON.parse(pRates),
        p_overrides: JSON.parse(pOverrides),
      });
      if (!active) return;
      setLoading(false);
      if (e) {
        setError(e.message);
        return;
      }
      setError(null);
      setRows(
        ((data as Record<string, unknown>[]) ?? []).map((r) => ({
          invoice_id: String(r.invoice_id),
          number: String(r.number),
          tercero_id: String(r.tercero_id),
          days_overdue: Number(r.days_overdue),
          balance: Number(r.balance),
          pct: Number(r.pct),
          is_manual: Boolean(r.is_manual),
          required: Number(r.required),
          previous: Number(r.previous),
        })),
      );
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [companyId, date, pRates, pOverrides, ready, invalid, reload]);

  const live = rows.filter((r) => r.balance > 0 || r.previous > 0 || r.required > 0);
  const relevant = live.filter((r) => method === "factura" || r.pct > 0 || r.previous > 0 || r.is_manual);
  const hidden = live.length - relevant.length;
  const shown = showAll ? live : relevant;
  const over90 = live.filter((r) => r.days_overdue > 90 && r.balance > 0);
  const over90Total = over90.reduce((s, r) => s + r.balance, 0);
  const calcTotal = live.reduce((s, r) => s + r.required, 0);
  const prevTotal = live.reduce((s, r) => s + r.previous, 0);
  const adjust = calcTotal - prevTotal;
  const increase = live.reduce((s, r) => s + Math.max(r.required - r.previous, 0), 0);
  const decrease = live.reduce((s, r) => s + Math.max(r.previous - r.required, 0), 0);
  const entry = impairmentEntry(increase, decrease);
  const lastRun = runs[0] ?? null;
  const beforeLast = lastRun !== null && date < lastRun.run_date;
  const monthName = date ? new Date(`${date}T12:00:00`).toLocaleDateString("es-CO", { month: "long" }) : "";

  function setRate(k: number, v: string) {
    setRates((r) => r.map((x, i) => (i === k ? v : x)));
  }
  function setOverride(id: string, v: string | null) {
    setOverrides((o) => {
      const next = { ...o };
      if (v === null) delete next[id];
      else next[id] = v;
      return next;
    });
  }

  async function handleRegister() {
    setStatus(null);
    setError(null);
    if (invalid) return setError("Los porcentajes deben estar entre 0 y 100");
    if (date > today) return setError("La fecha del cálculo no puede ser futura");
    if (beforeLast) return setError(`Ya hay un cálculo al ${shortDate(lastRun?.run_date ?? "")}: usa esa fecha o una más reciente`);
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc("run_impairment", {
      p_company_id: companyId,
      p_date: date,
      p_rates: JSON.parse(pRates),
      p_overrides: JSON.parse(pOverrides),
    });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(
      adjust === 0
        ? `Deterioro registrado al ${shortDate(date)}, sin cambios.`
        : `Deterioro registrado al ${shortDate(date)}: ${adjust > 0 ? `${money(adjust)} al gasto` : `${money(-adjust)} vuelven como ingreso`}.`,
    );
    setReload((n) => n + 1);
  }

  const registerBtn = canWrite && (
    <button type="button" className="sc-btn-primary" disabled={busy || loading || invalid || beforeLast || (increase === 0 && decrease === 0)} onClick={handleRegister}>
      <Icon name="check" size={18} stroke={2} />
      {busy ? "Registrando…" : "Registrar deterioro"}
    </button>
  );

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`/companies/${companyId}/ventas/cartera`} className="sc-crumb">
        ‹ Cartera
      </Link>
      <PanelHead
        title="Deterioro de cartera"
        subtitle="Calcula cuánto de la cartera vencida probablemente no vas a cobrar y regístralo."
        actions={
          <>
            <DateChip>Al {shortDate(date || today)}</DateChip>
            {registerBtn}
          </>
        }
      />
      {status && <p className="sc-alert">{status}</p>}

      <section className="sc-card">
        <h2 className="sc-h2">
          Cómo se calcula
          <InfoTip>El deterioro reconoce la parte de la cartera vencida que probablemente no vas a cobrar. Se registra como gasto del mes.</InfoTip>
        </h2>
        <div className="sc-form-grid mt-3">
          <label className="sc-form-field">
            Calcular al
            <input className="sc-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            {beforeLast && <small className="text-red-700">Ya hay un cálculo al {shortDate(lastRun?.run_date ?? "")}: usa esa fecha o una más reciente.</small>}
          </label>
          <div className="sc-form-field">
            Método
            <div className="sc-seg" role="group" aria-label="Método de cálculo">
              <button type="button" aria-pressed={method === "edades"} onClick={() => setMethod("edades")}>
                Por edades
              </button>
              <button type="button" aria-pressed={method === "factura"} onClick={() => setMethod("factura")}>
                Factura por factura
              </button>
            </div>
          </div>
        </div>
        {method === "edades" ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {IMPAIRMENT_BANDS.map((b, k) => (
                <label key={b} className="sc-form-field">
                  {k === 0 ? "Hasta 3 meses de vencida" : b}
                  <span className="flex items-center gap-2">
                    <input
                      className="sc-input text-right"
                      inputMode="decimal"
                      value={rates[k]}
                      onChange={(e) => setRate(k, e.target.value)}
                      aria-invalid={parsePct(rates[k]) === null}
                    />
                    %
                  </span>
                </label>
              ))}
            </div>
            <p className="sc-note mt-3">
              Vienen con los porcentajes de la provisión general que acepta la DIAN (art. 1.2.1.18.21 del Decreto 1625 de 2016). Puedes cambiarlos o
              poner un porcentaje propio a una factura en la tabla, por ejemplo si el cliente entró en reorganización.
            </p>
          </>
        ) : (
          <p className="sc-note mt-3">Escribe en la tabla el porcentaje de cada factura según lo que esperas cobrar. Las que dejes vacías quedan en 0 %.</p>
        )}
        {invalid && <p className="mt-2 text-sm text-red-700">Los porcentajes deben estar entre 0 y 100.</p>}
      </section>

      <SummaryStrip
        items={[
          { label: "Vencido a más de 90 días", value: money(over90Total), icon: "warn", tone: "coral", hint: `${over90.length} factura(s)` },
          {
            label: "Deterioro calculado",
            value: money(calcTotal),
            icon: "pie",
            tone: "lav",
            hint: over90Total ? `${pctText((calcTotal / over90Total) * 100)} de esas facturas` : undefined,
          },
          { label: "Ya registrado", value: money(prevTotal), icon: "book", tone: "indigo", hint: lastRun ? `Al ${shortDate(lastRun.run_date)}` : "Primer cálculo" },
          {
            label: "Ajuste",
            value: signed(adjust),
            icon: "trend",
            tone: adjust > 0 ? "coral" : "mint",
            hint: adjust > 0 ? `Va al gasto de ${monthName}` : adjust < 0 ? "Vuelve como ingreso" : "Sin cambios",
            ...(adjust > 0 ? { trend: "bad" as const } : {}),
          },
        ]}
      />

      <section className="sc-card">
        <div className="sc-head-row">
          <h2 className="sc-h2">Facturas con deterioro</h2>
          {method === "edades" && hidden > 0 && (
            <button type="button" className="sc-link-btn" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Ver solo las que tienen deterioro" : `Ver también las vencidas con 0 % (${hidden})`}
            </button>
          )}
        </div>
        <p className="sc-note mb-2 mt-1">Las facturas que te van pagando o que castigas salen solas del cálculo.</p>
        {!ready || (loading && rows.length === 0) ? (
          <p className="text-sm text-gray-600">Calculando…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-gray-600">
            {live.length === 0 ? `No hay facturas vencidas al ${shortDate(date)}.` : "Ninguna factura tiene deterioro con estos porcentajes."}
          </p>
        ) : (
          <div className="sc-table-box">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Factura</th>
                  <th className="text-left">Cliente</th>
                  <th className="text-right">Vencida hace</th>
                  <th className="text-right">Saldo</th>
                  <th className="text-right">Porcentaje</th>
                  <th className="text-right">Calculado</th>
                  <th className="text-right">Ya registrado</th>
                  <th className="text-right">Ajuste</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const editing = method === "factura" || r.invoice_id in overrides;
                  return (
                    <tr key={r.invoice_id}>
                      <td>
                        <Link href={`/companies/${companyId}/ventas/facturas/${r.invoice_id}`} className="sc-cell-link">
                          {r.number}
                        </Link>
                      </td>
                      <td>{names[r.tercero_id] ?? ""}</td>
                      <td className="text-right">{r.balance > 0 ? `${r.days_overdue} días` : "Pagada"}</td>
                      <td className="text-right">{money(r.balance)}</td>
                      <td className="text-right">
                        {editing ? (
                          <>
                            <span className="inline-flex items-center gap-1">
                              <input
                                className="sc-input w-20 text-right"
                                inputMode="decimal"
                                aria-label={`Porcentaje de ${r.number}`}
                                value={overrides[r.invoice_id] ?? ""}
                                placeholder="0"
                                onChange={(e) => setOverride(r.invoice_id, e.target.value)}
                                aria-invalid={parsePct(overrides[r.invoice_id] ?? "") === null}
                              />
                              %
                            </span>
                            {method === "edades" && (
                              <span className="sc-cell-sub">
                                Individual ·{" "}
                                <button type="button" className="sc-link-btn" onClick={() => setOverride(r.invoice_id, null)}>
                                  quitar
                                </button>
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            {pctText(r.pct)}
                            <span className="sc-cell-sub">
                              {r.balance > 0 ? IMPAIRMENT_BANDS[impairmentBand(r.days_overdue)].toLowerCase() : "sin saldo"}
                              {r.balance > 0 && canWrite && (
                                <>
                                  {" · "}
                                  <button type="button" className="sc-link-btn" onClick={() => setOverride(r.invoice_id, String(r.pct))}>
                                    cambiar
                                  </button>
                                </>
                              )}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="text-right">
                        <strong>{money(r.required)}</strong>
                      </td>
                      <td className={`text-right${r.previous ? "" : " text-gray-600"}`}>{r.previous ? money(r.previous) : "—"}</td>
                      <td className="text-right">{signed(r.required - r.previous)}</td>
                    </tr>
                  );
                })}
                <tr className="is-total">
                  <td colSpan={3}>Total</td>
                  <td className="text-right">{money(shown.reduce((s, r) => s + r.balance, 0))}</td>
                  <td />
                  <td className="text-right">{money(shown.reduce((s, r) => s + r.required, 0))}</td>
                  <td className="text-right">{money(shown.reduce((s, r) => s + r.previous, 0))}</td>
                  <td className="text-right">{signed(shown.reduce((s, r) => s + r.required - r.previous, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {error && <p className="mt-2 text-red-700">{error}</p>}
      </section>

      <div className="sc-doc-cols">
        <section className="sc-card">
          <h2 className="sc-h2">
            Así quedará el asiento
            <InfoTip>Se crea al registrar el deterioro, con la fecha del cálculo.</InfoTip>
          </h2>
          <div className="mt-2">
            {entry.length ? <EntryTable rows={entry} /> : <p className="text-sm text-gray-600">No hay cambios que registrar con estos porcentajes.</p>}
          </div>
          <p className="sc-note mt-3">
            Si el calculado queda por debajo de lo registrado (porque te pagaron o cambiaste el porcentaje), la diferencia vuelve como ingreso:
            débito 139905 y crédito 425035 Recuperaciones de deterioro.
          </p>
        </section>
        <div className="sc-panel-col">
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Registrar</h3>
                <p>Al {shortDate(date || today)}</p>
              </div>
            </header>
            <TotalsBox
              rows={[
                { label: "Deterioro calculado", value: calcTotal },
                { label: "Ya registrado", value: prevTotal, negative: true },
                { label: adjust < 0 ? "Ajuste (vuelve como ingreso)" : "Ajuste", value: Math.abs(adjust), kind: "total" },
              ]}
            />
            {registerBtn && <div className="mt-3 flex">{registerBtn}</div>}
            {!canWrite && ready && <p className="sc-note mt-2">Tu usuario puede ver el deterioro, pero no registrarlo.</p>}
            <p className="sc-note mt-2">Puedes calcularlo cuando quieras; lo ideal es al cierre de cada mes.</p>
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Cálculos anteriores</h3>
                <p>{runs.length ? "Los más recientes primero" : "Todavía no has registrado ninguno"}</p>
              </div>
            </header>
            {runs.length > 0 && (
              <ul className="sc-tl">
                {runs.map((r) => (
                  <li key={r.id}>
                    <span>
                      {shortDate(r.run_date)} · ajuste {signed(r.increase - r.decrease)}
                      <small>
                        Deterioro total {money(r.total_required)}
                        {r.rates.some((x) => x > 0) ? ` · ${r.rates.map((x) => pctText(x)).join(" / ")}` : " · factura por factura"}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
