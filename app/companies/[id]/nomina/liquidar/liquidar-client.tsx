"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import {
  OVERTIME_TYPES,
  calculatePayroll,
  daysInPeriod,
  emptyNovelties,
  type Novelties,
  type OvertimeType,
  type PayrollResult,
} from "@/lib/payroll/calc";
import { days360, formatDate, formatPeriod, periodAfter, periodContaining, todayBogota, toISO, type Periodicity } from "@/lib/payroll/dates";
import { money } from "@/lib/format";
import InfoTip from "@/components/info-tip";
import EmptyState from "@/components/empty-state";
import { Breakdown } from "@/components/payroll-ui";
import { savePayrollRun } from "../actions";
import { paramsFor, payrollBlock } from "@/lib/payroll/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";

type Employee = {
  id: string;
  first_name: string;
  last_name: string;
  position: string | null;
  salary: number;
  integral_salary: boolean;
  transport_aid: boolean;
  arl_class: number;
  hire_date: string;
  termination_date: string | null;
};
type Line = { include: boolean; nov: Novelties; open: boolean };

const activeIn = (e: Employee, start: string, end: string) =>
  e.hire_date <= end && (!e.termination_date || e.termination_date >= start);

const defaultDays = (e: Employee, start: string, end: string) =>
  daysInPeriod(start, end, e.hire_date, e.termination_date, days360);

function dayBefore(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return toISO(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate());
}

export default function LiquidarClient({ companyId, runId }: { companyId: string; runId: string | null }) {
  const router = useRouter();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [periodicity, setPeriodicity] = useState<Periodicity>("mensual");
  const [exonerated, setExonerated] = useState(true);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [payDate, setPayDate] = useState("");
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [loaded, setLoaded] = useState(false);
  const [canWrite, setCanWrite] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { table: taxTable, error: taxError } = useTaxTable();

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: u } = await supabase.auth.getUser();
      const [setRes, empRes, memRes, lastRes] = await Promise.all([
        supabase.from("payroll_settings").select("periodicity, exonerated").eq("company_id", companyId).maybeSingle(),
        supabase
          .from("employees")
          .select("id, first_name, last_name, position, salary, integral_salary, transport_aid, arl_class, hire_date, termination_date")
          .eq("company_id", companyId)
          .order("last_name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", u.user?.id ?? "").maybeSingle(),
        supabase
          .from("payroll_runs")
          .select("period_end")
          .eq("company_id", companyId)
          .neq("status", "voided")
          .order("period_end", { ascending: false })
          .limit(1),
      ]);
      const emps = ((empRes.data ?? []) as Employee[]).map((e) => ({ ...e, salary: Number(e.salary) }));
      const per = (setRes.data?.periodicity as Periodicity | undefined) ?? "mensual";

      let s: string;
      let en: string;
      let pay: string;
      const next: Record<string, Line> = {};
      let isLocked = false;

      if (runId) {
        const [runRes, itemsRes] = await Promise.all([
          supabase.from("payroll_runs").select("period_start, period_end, payment_date, status").eq("id", runId).maybeSingle(),
          supabase
            .from("payroll_items")
            .select("employee_id, days, hours, commissions, salary_bonus, non_salary_pay, other_deductions, withholding_override")
            .eq("run_id", runId),
        ]);
        if (!active) return;
        if (!runRes.data) {
          setError("No se encontró la liquidación.");
          setLoaded(true);
          return;
        }
        s = runRes.data.period_start;
        en = runRes.data.period_end;
        pay = runRes.data.payment_date;
        isLocked = runRes.data.status !== "draft";
        for (const it of itemsRes.data ?? []) {
          next[it.employee_id] = {
            include: true,
            open: false,
            nov: {
              days: Number(it.days),
              hours: (it.hours ?? {}) as Partial<Record<OvertimeType, number>>,
              commissions: Number(it.commissions),
              salaryBonus: Number(it.salary_bonus),
              nonSalaryPay: Number(it.non_salary_pay),
              otherDeductions: Number(it.other_deductions),
              withholdingOverride: it.withholding_override === null ? null : Number(it.withholding_override),
            },
          };
        }
      } else {
        const lastEnd = lastRes.data?.[0]?.period_end as string | undefined;
        const p = lastEnd ? periodAfter(lastEnd, per) : periodContaining(todayBogota(), per);
        s = p.start;
        en = p.end;
        pay = p.end;
      }
      for (const e of emps) {
        if (!next[e.id] && activeIn(e, s, en)) {
          next[e.id] = { include: !runId, open: false, nov: emptyNovelties(defaultDays(e, s, en)) };
        }
      }
      if (!active) return;
      setEmployees(emps);
      setPeriodicity(per);
      setExonerated(setRes.data?.exonerated ?? true);
      setStart(s);
      setEnd(en);
      setPayDate(pay);
      setLines(next);
      setLocked(isLocked);
      setCanWrite(memRes.data?.role === "owner" || memRes.data?.role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, runId]);

  // Cambiar el periodo recalcula los días de cada empleado y quién entra
  function changePeriod(s: string, en: string) {
    if (!s || !en) return;
    setStart(s);
    setEnd(en);
    setPayDate(en);
    setLines((prev) => {
      const next: Record<string, Line> = {};
      for (const e of employees) {
        if (!activeIn(e, s, en)) continue;
        const old = prev[e.id];
        next[e.id] = old
          ? { ...old, nov: { ...old.nov, days: defaultDays(e, s, en) } }
          : { include: true, open: false, nov: emptyNovelties(defaultDays(e, s, en)) };
      }
      return next;
    });
  }

  const updateNov = (id: string, patch: Partial<Novelties>) =>
    setLines((prev) => ({ ...prev, [id]: { ...prev[id], nov: { ...prev[id].nov, ...patch } } }));
  const updateLine = (id: string, patch: Partial<Line>) =>
    setLines((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const visibleEmployees = useMemo(() => employees.filter((e) => lines[e.id]), [employees, lines]);

  // Salario mínimo, auxilio y UVT vigentes al cierre del periodo (parámetros tributarios)
  const params = useMemo(() => (taxTable && end ? paramsFor(end, taxTable) : null), [taxTable, end]);
  const taxBlock = taxError ? `${taxError}. Vuelve a cargar la página.` : params ? payrollBlock(params) : null;

  const results = useMemo(() => {
    const out: Record<string, PayrollResult> = {};
    if (!end || !params) return out;
    for (const e of visibleEmployees) {
      out[e.id] = calculatePayroll(
        { salary: e.salary, integral: e.integral_salary, transportAid: e.transport_aid, arlClass: e.arl_class },
        lines[e.id].nov,
        end,
        { exonerated },
        params,
      );
    }
    return out;
  }, [visibleEmployees, lines, end, exonerated, params]);

  const included = visibleEmployees.filter((e) => lines[e.id].include);
  const totals = included.reduce(
    (t, e) => {
      const r = results[e.id];
      if (!r) return t;
      return {
        earned: t.earned + r.totalEarned,
        deductions: t.deductions + r.totalDeductions,
        net: t.net + r.netPay,
        cost: t.cost + r.totalCost,
      };
    },
    { earned: 0, deductions: 0, net: 0, cost: 0 },
  );

  async function handleSave() {
    setError(null);
    if (included.length === 0) {
      setError("Incluye al menos un empleado.");
      return;
    }
    if (taxBlock) {
      setError(taxBlock);
      return;
    }
    if (!params) {
      setError("Espera un momento: estamos cargando los valores del año.");
      return;
    }
    const negative = included.find((e) => results[e.id].netPay < 0);
    if (negative) {
      setError(`El neto de ${negative.first_name} ${negative.last_name} es negativo: revisa sus descuentos.`);
      return;
    }
    setSaving(true);
    const res = await savePayrollRun({
      companyId,
      runId,
      periodStart: start,
      periodEnd: end,
      paymentDate: payDate,
      lines: included.map((e) => ({ employeeId: e.id, novelties: lines[e.id].nov })),
    });
    setSaving(false);
    if (res.error || !res.runId) {
      setError(res.error ?? "No se pudo guardar la liquidación.");
      return;
    }
    router.push(`/companies/${companyId}/nomina/${res.runId}`);
  }

  const numberInput = (value: number, onChange: (n: number) => void, opts: { step?: string; label: string }) => (
    <input
      type="number"
      min="0"
      step={opts.step ?? "1"}
      inputMode="decimal"
      aria-label={opts.label}
      value={value === 0 ? "" : value}
      placeholder="0"
      onChange={(ev) => onChange(Number(ev.target.value) || 0)}
      className="sc-input"
    />
  );

  return (
    <main className="sc-page gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">{runId ? "Editar liquidación" : "Liquidar nómina"}</h1>
        <p className="text-sm text-gray-600">
          Revisa los días y las novedades de cada persona. Las cifras se calculan mientras escribes; nada queda en
          firme hasta que contabilices.
        </p>
      </header>

      {loaded && !canWrite && (
        <p className="sc-alert">Tu rol en esta empresa es Lector: puedes ver las liquidaciones, pero no crearlas.</p>
      )}
      {locked && (
        <p className="sc-alert">
          Esta liquidación ya está contabilizada. Para cambiarla, anúlala desde su detalle y vuelve a liquidar el periodo.
        </p>
      )}

      {loaded && canWrite && !locked && (
        <>
          <section className="sc-card flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <label className="sc-field-label">
                Desde
                <input type="date" value={start} onChange={(e) => changePeriod(e.target.value, end)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Hasta
                <input type="date" value={end} onChange={(e) => changePeriod(start, e.target.value)} className="sc-input" />
              </label>
              <div className="sc-field-label">
                <span className="flex items-center">
                  <label htmlFor="pay-date">Fecha de pago</label>
                  <InfoTip>El día en que el dinero llega a los empleados. Se usa en el archivo para el banco.</InfoTip>
                </span>
                <input id="pay-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="sc-input" />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="sc-btn text-sm"
                  onClick={() => {
                    const p = periodContaining(dayBefore(start), periodicity);
                    changePeriod(p.start, p.end);
                  }}
                >
                  ‹ Anterior
                </button>
                <button
                  type="button"
                  className="sc-btn text-sm"
                  onClick={() => {
                    const p = periodAfter(end, periodicity);
                    changePeriod(p.start, p.end);
                  }}
                >
                  Siguiente ›
                </button>
              </div>
            </div>
            <p className="text-sm text-gray-600">
              Periodo del {start && end ? formatPeriod(start, end) : "…"} · nómina {periodicity}
              {exonerated ? " · empresa exonerada de salud, ICBF y SENA (art. 114-1)" : ""}.{" "}
              <Link href={`/companies/${companyId}/nomina/configuracion`} className="underline">
                Cambiar configuración
              </Link>
            </p>
          </section>

          {taxBlock && (
            <p className="sc-alert" data-tone="warn" role="status">
              {taxBlock} Mientras tanto no se puede guardar esta nómina.
            </p>
          )}

          {!params ? (
            !taxError && <p className="text-sm text-gray-600">Cargando los valores del año…</p>
          ) : visibleEmployees.length === 0 ? (
            <EmptyState title="No hay empleados activos en este periodo">
              <Link href={`/companies/${companyId}/nomina/empleados`} className="underline">
                Crea o revisa los empleados
              </Link>{" "}
              y vuelve a liquidar.
            </EmptyState>
          ) : (
            <ul className="flex flex-col gap-3">
              {visibleEmployees.map((e) => {
                const line = lines[e.id];
                const r = results[e.id];
                const name = `${e.first_name} ${e.last_name}`;
                return (
                  <li key={e.id} className="sc-payline" data-off={line.include ? undefined : ""}>
                    <div className="sc-payline-main">
                      <label className="sc-payline-name">
                        <input
                          type="checkbox"
                          checked={line.include}
                          onChange={(ev) => updateLine(e.id, { include: ev.target.checked })}
                          aria-label={`Incluir a ${name}`}
                        />
                        <span>
                          <strong>{name}</strong>
                          <small>
                            {e.position ? `${e.position} · ` : ""}
                            {money(e.salary)}
                            {e.integral_salary ? " integral" : ""}
                          </small>
                        </span>
                      </label>
                      <label className="sc-payline-days">
                        Días
                        <input
                          type="number"
                          min="0"
                          max="30"
                          step="1"
                          value={line.nov.days}
                          disabled={!line.include}
                          onChange={(ev) => updateNov(e.id, { days: Math.min(30, Number(ev.target.value) || 0) })}
                          className="sc-input"
                        />
                      </label>
                      <div className="sc-payline-figure">
                        <small>Neto a pagar</small>
                        <strong>{line.include ? money(r.netPay) : "—"}</strong>
                      </div>
                      <div className="sc-payline-figure">
                        <small>Costo empresa</small>
                        <span>{line.include ? money(r.totalCost) : "—"}</span>
                      </div>
                      <button
                        type="button"
                        className="sc-btn text-sm"
                        disabled={!line.include}
                        aria-expanded={line.open}
                        onClick={() => updateLine(e.id, { open: !line.open })}
                      >
                        {line.open ? "Ocultar" : "Novedades y detalle"}
                      </button>
                    </div>

                    {line.include && r.warnings.length > 0 && !line.open && (
                      <p className="sc-payline-warn">{r.warnings.join(" ")}</p>
                    )}

                    {line.include && line.open && (
                      <div className="sc-payline-detail">
                        <div className="flex flex-col gap-4">
                          <fieldset className="sc-fieldset">
                            <legend className="flex items-center">
                              Horas extras y recargos (número de horas)
                              <InfoTip>
                                Escribe cuántas horas de cada tipo trabajó en el periodo. El valor de la hora es el salario
                                dividido entre las horas de la jornada (210 al mes desde el 15 de julio de 2026).
                              </InfoTip>
                            </legend>
                            <div className="grid gap-3 sm:grid-cols-2">
                              {OVERTIME_TYPES.map((o) => (
                                <div key={o.type} className="sc-field-label">
                                  <span className="flex items-center">
                                    {o.label}
                                    <InfoTip>{o.help}</InfoTip>
                                  </span>
                                  {numberInput(
                                    line.nov.hours[o.type] ?? 0,
                                    (n) => updateNov(e.id, { hours: { ...line.nov.hours, [o.type]: n } }),
                                    { step: "0.5", label: `${o.label} de ${name}` },
                                  )}
                                </div>
                              ))}
                            </div>
                          </fieldset>
                          <fieldset className="sc-fieldset">
                            <legend>Otros pagos del periodo</legend>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <div className="sc-field-label">
                                <span className="flex items-center">
                                  Comisiones
                                  <InfoTip>Comisiones por ventas. Son salario: cotizan y suman para prestaciones.</InfoTip>
                                </span>
                                {numberInput(line.nov.commissions, (n) => updateNov(e.id, { commissions: n }), { label: `Comisiones de ${name}` })}
                              </div>
                              <div className="sc-field-label">
                                <span className="flex items-center">
                                  Bonificación salarial
                                  <InfoTip>Pagos por el trabajo que remuneran el servicio (por ejemplo, por cumplir metas). Son salario.</InfoTip>
                                </span>
                                {numberInput(line.nov.salaryBonus, (n) => updateNov(e.id, { salaryBonus: n }), { label: `Bonificación de ${name}` })}
                              </div>
                              <div className="sc-field-label">
                                <span className="flex items-center">
                                  Pagos no salariales
                                  <InfoTip>
                                    Auxilios o bonos pactados como no salariales (alimentación, por ejemplo). No suman para
                                    prestaciones; si pasan del 40 % del total pagado, el exceso sí cotiza.
                                  </InfoTip>
                                </span>
                                {numberInput(line.nov.nonSalaryPay, (n) => updateNov(e.id, { nonSalaryPay: n }), { label: `Pagos no salariales de ${name}` })}
                              </div>
                            </div>
                          </fieldset>
                          <fieldset className="sc-fieldset">
                            <legend>Descuentos</legend>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="sc-field-label">
                                <span className="flex items-center">
                                  Otros descuentos
                                  <InfoTip>Préstamos, libranzas o descuentos que el empleado autorizó por escrito.</InfoTip>
                                </span>
                                {numberInput(line.nov.otherDeductions, (n) => updateNov(e.id, { otherDeductions: n }), { label: `Otros descuentos de ${name}` })}
                              </div>
                              <div className="sc-field-label">
                                <span className="flex items-center">
                                  Retención en la fuente
                                  <InfoTip>
                                    Se calcula con el procedimiento 1 sin deducciones voluntarias (dependientes, medicina
                                    prepagada, intereses de vivienda). Si el empleado las tiene, digítala a mano; ante la duda,
                                    revísala con tu contador.
                                  </InfoTip>
                                </span>
                                <label className="flex items-center gap-2 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={line.nov.withholdingOverride !== null}
                                    onChange={(ev) =>
                                      updateNov(e.id, { withholdingOverride: ev.target.checked ? r.withholdingCalculated : null })
                                    }
                                  />
                                  Digitarla a mano (calculada: {money(r.withholdingCalculated)})
                                </label>
                                {line.nov.withholdingOverride !== null &&
                                  numberInput(line.nov.withholdingOverride, (n) => updateNov(e.id, { withholdingOverride: n }), {
                                    label: `Retención de ${name}`,
                                  })}
                              </div>
                            </div>
                          </fieldset>
                        </div>
                        <Breakdown r={r} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {params && visibleEmployees.length > 0 && (
            <section className="sc-paybar" aria-label="Totales de la liquidación">
              <div className="sc-paybar-extra">
                <small>Empleados</small>
                <strong>{included.length}</strong>
              </div>
              <div className="sc-paybar-extra">
                <small>Devengado</small>
                <strong>{money(totals.earned)}</strong>
              </div>
              <div className="sc-paybar-extra">
                <small>Deducciones</small>
                <strong>{money(totals.deductions)}</strong>
              </div>
              <div>
                <small>Neto a pagar</small>
                <strong>{money(totals.net)}</strong>
              </div>
              <div>
                <small>Costo total</small>
                <strong>{money(totals.cost)}</strong>
              </div>
              <button type="button" onClick={handleSave} disabled={saving || included.length === 0 || !!taxBlock} className="sc-btn-primary">
                {saving ? "Guardando..." : runId ? "Guardar cambios" : "Guardar liquidación"}
              </button>
            </section>
          )}
          {error && <p className="text-red-700">{error}</p>}
          <p className="text-xs text-gray-600">
            Pago el {payDate ? formatDate(payDate) : "…"}. Al guardar queda como borrador; luego la contabilizas y
            generas el archivo para el banco.
          </p>
        </>
      )}
    </main>
  );
}
