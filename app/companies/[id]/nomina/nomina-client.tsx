"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { compactMoney, money, plural } from "@/lib/format";
import { paramsFor } from "@/lib/payroll/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import {
  formatPeriod,
  formatPeriodShort,
  lastMonths,
  monthLabel,
  periodAfter,
  periodContaining,
  todayBogota,
  upcomingPayrollEvents,
  type Periodicity,
} from "@/lib/payroll/dates";
import { ChartCard, LineAreaChart, RankedBars } from "@/components/charts";
import { EventsCard, IndicatorsCard, PanelHeader, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import { RUN_STATUS } from "@/components/payroll-ui";
import DateFilter, { useDateFilter } from "@/components/date-filter";

type Run = {
  id: string;
  period_start: string;
  period_end: string;
  payment_date: string;
  status: "draft" | "posted" | "paid" | "voided";
  employees_count: number;
  total_net: number;
  total_cost: number;
};
type Item = Record<string, number>;

export default function NominaClient({ companyId }: { companyId: string }) {
  const [company, setCompany] = useState<{ name: string; nit: string } | null>(null);
  const [periodicity, setPeriodicity] = useState<Periodicity>("mensual");
  const [activeEmployees, setActiveEmployees] = useState(0);
  const [runs, setRuns] = useState<Run[]>([]);
  const [lastItems, setLastItems] = useState<Item[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = todayBogota();
  const { table: taxTable } = useTaxTable();
  const p = taxTable ? paramsFor(today, taxTable) : null;
  const yearValue = (key: "smmlv" | "aux_transporte" | "uvt", v: number) => (!p ? "…" : p.missing.includes(key) ? "Por confirmar" : money(v));
  const year = today.slice(0, 4);
  const { selection, range, setSelection } = useDateFilter({ screen: "nomina", companyId, today, defaultValue: { kind: "preset", key: "todo" } });
  // Una liquidación entra si su periodo toca las fechas elegidas
  const shownRuns = runs.filter((r) => (!range.to || r.period_start <= range.to) && (!range.from || r.period_end >= range.from));
  const liveRuns = shownRuns.filter((r) => r.status !== "voided" && r.status !== "draft");

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: u } = await supabase.auth.getUser();
      const [compRes, setRes, empRes, runsRes, memRes] = await Promise.all([
        supabase.from("companies").select("name, nit").eq("id", companyId).single(),
        supabase.from("payroll_settings").select("periodicity").eq("company_id", companyId).maybeSingle(),
        supabase.from("employees").select("hire_date, termination_date").eq("company_id", companyId),
        supabase
          .from("payroll_runs")
          .select("id, period_start, period_end, payment_date, status, employees_count, total_net, total_cost")
          .eq("company_id", companyId)
          .neq("status", "voided")
          .order("period_end", { ascending: false })
          .limit(24),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", u.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      if (compRes.error) {
        setError(compRes.error.message);
        return;
      }
      const list = ((runsRes.data ?? []) as Run[]).map((r) => ({
        ...r,
        total_net: Number(r.total_net),
        total_cost: Number(r.total_cost),
      }));
      let items: Item[] = [];
      if (list[0]) {
        const it = await supabase
          .from("payroll_items")
          .select(
            "basic_pay, commissions, salary_bonus, overtime_pay, transport_aid, non_salary_pay, health_employer, pension_employer, arl, ccf, icbf, sena, severance, severance_interest, service_bonus, vacation",
          )
          .eq("run_id", list[0].id);
        items = (it.data ?? []) as Item[];
      }
      if (!active) return;
      setCompany(compRes.data as { name: string; nit: string });
      setPeriodicity((setRes.data?.periodicity as Periodicity | undefined) ?? "mensual");
      setActiveEmployees(
        (empRes.data ?? []).filter((e) => e.hire_date <= today && (!e.termination_date || e.termination_date >= today)).length,
      );
      setRuns(list);
      setLastItems(items);
      setCanWrite(memRes.data?.role === "owner" || memRes.data?.role === "accountant");
    })();
    return () => {
      active = false;
    };
  }, [companyId, today]);

  const last = runs[0] ?? null;
  const next = last ? periodAfter(last.period_end, periodicity) : periodContaining(today, periodicity);
  const draft = runs.find((r) => r.status === "draft") ?? null;

  const costByMonth = lastMonths(today, 6).map((m) => {
    const [y, mm] = m.split("-").map(Number);
    const value = runs.filter((r) => r.period_end.slice(0, 7) === m.slice(0, 7)).reduce((s, r) => s + r.total_cost, 0);
    return { label: monthLabel(y, mm), value };
  });

  const sumItems = (...keys: string[]) =>
    lastItems.reduce((s, it) => s + keys.reduce((a, k) => a + Number(it[k] ?? 0), 0), 0);
  const concepts = (() => {
    const sum = sumItems;
    return [
      { label: "Salarios", value: sum("basic_pay", "commissions", "salary_bonus") },
      { label: "Prestaciones sociales", value: sum("severance", "severance_interest", "service_bonus", "vacation") },
      { label: "Seguridad social", value: sum("health_employer", "pension_employer", "arl") },
      { label: "Auxilio de transporte", value: sum("transport_aid") },
      { label: "Parafiscales", value: sum("ccf", "icbf", "sena") },
      { label: "Horas extras y recargos", value: sum("overtime_pay") },
      { label: "Pagos no salariales", value: sum("non_salary_pay") },
    ];
  })();

  const events = [
    ...(draft
      ? [
          {
            key: "draft",
            when: formatPeriodShort(draft.period_start, draft.period_end),
            title: "Liquidación en borrador",
            detail: "Revísala y contabilízala para pagarla",
            href: `/companies/${companyId}/nomina/${draft.id}`,
            tone: "warn" as const,
          },
        ]
      : []),
    ...upcomingPayrollEvents(today, { nit: company?.nit ?? "", nextPaymentDate: next.end })
      .slice(0, 5)
      .map((e) => ({ key: `${e.title}-${e.date}`, when: e.when, title: e.title, detail: e.detail })),
  ];

  return (
    <main className="sc-page sc-page-wide gap-6">
      {error && <p className="text-red-700">{error}</p>}
      {company && (
        <>
          <PanelHeader
            name={company.name}
            subtitle="Aquí ves el resumen de tu nómina, sus reportes y accesos rápidos."
            actions={
              canWrite ? (
                <Link href={`/companies/${companyId}/nomina/liquidar`} className="sc-btn-primary">
                  <Icon name="play" size={18} />
                  Ir a liquidar
                </Link>
              ) : undefined
            }
          />

          <SummaryStrip
            items={[
              { label: "Próximo periodo a liquidar", value: formatPeriodShort(next.start, next.end), icon: "calendar", tone: "indigo" },
              { label: "Empleados activos", value: String(activeEmployees), icon: "people", tone: "lav" },
              {
                label: "Total pago",
                value: last ? money(last.total_net) : "—",
                icon: "money",
                tone: "mint",
                hint: last ? "Neto del último periodo" : "Aún sin liquidaciones",
              },
              {
                label: "Total costo",
                value: last ? money(last.total_cost) : "—",
                icon: "cost",
                tone: "coral",
                hint: last ? "Incluye aportes y prestaciones" : undefined,
              },
            ]}
          />

          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <ChartCard
                title="Costo de nómina"
                subtitle="Por mes, últimos 6 meses"
                table={{ columns: ["Mes", "Costo"], rows: costByMonth.map((d) => [d.label, money(d.value)]) }}
              >
                {runs.length === 0 ? (
                  <p className="sc-chart-empty">Aparecerá cuando liquides la primera nómina.</p>
                ) : (
                  <LineAreaChart data={costByMonth} format={money} axisFormat={compactMoney} name="Costo de nómina" />
                )}
              </ChartCard>
              <ChartCard
                title="Costo del último periodo por concepto"
                subtitle={last ? formatPeriod(last.period_start, last.period_end) : undefined}
                table={{
                  columns: ["Concepto", "Valor"],
                  rows: concepts.filter((c) => c.value > 0).map((c) => [c.label, money(c.value)]),
                }}
              >
                {lastItems.length === 0 ? (
                  <p className="sc-chart-empty">Aparecerá cuando liquides la primera nómina.</p>
                ) : (
                  <RankedBars data={concepts} format={money} />
                )}
              </ChartCard>
            </div>
            <div className="sc-panel-col">
              <IndicatorsCard
                items={[
                  { label: "Salario mínimo", sub: year, value: yearValue("smmlv", p?.smmlv ?? 0) },
                  { label: "Auxilio de transporte", sub: year, value: yearValue("aux_transporte", p?.auxTransporte ?? 0) },
                  { label: "Salario integral mínimo", sub: `13 salarios mínimos · ${year}`, value: yearValue("smmlv", 13 * (p?.smmlv ?? 0)) },
                  { label: "UVT", sub: `Unidad de valor tributario · ${year}`, value: yearValue("uvt", p?.uvt ?? 0) },
                ]}
              />
              <EventsCard events={events} empty="No tienes eventos próximos." />
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="text-xl">Liquidaciones</h2>
            {runs.length > 0 && (
              <DateFilter
                value={selection}
                onChange={setSelection}
                today={today}
                presets={["todo", "mes", "mes-anterior", "anio"]}
                summary={plural(shownRuns.length, "liquidación", "liquidaciones")}
                label="Periodo de las liquidaciones"
              />
            )}
            {runs.length === 0 ? (
              <p className="text-sm text-gray-600">
                Aún no hay liquidaciones.{" "}
                {canWrite && (
                  <Link href={`/companies/${companyId}/nomina/empleados`} className="underline">
                    Empieza registrando a tus empleados.
                  </Link>
                )}
              </p>
            ) : (
              <div className="sc-card sc-table-box p-0">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="text-left">Periodo</th>
                      <th className="text-right">Empleados</th>
                      <th className="text-right">Neto pagado</th>
                      <th className="text-right">Costo total</th>
                      <th className="text-center">Estado</th>
                      <th className="text-right">
                        <span className="sr-only">Ver</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownRuns.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Link href={`/companies/${companyId}/nomina/${r.id}`} className="sc-cell-link">
                            {formatPeriod(r.period_start, r.period_end)}
                          </Link>
                        </td>
                        <td className="text-right">{r.employees_count}</td>
                        <td className="text-right">{money(r.total_net)}</td>
                        <td className="text-right">{money(r.total_cost)}</td>
                        <td className="text-center">
                          <span className="sc-tag" data-status={RUN_STATUS[r.status].key}>
                            {RUN_STATUS[r.status].label}
                          </span>
                        </td>
                        <td className="text-right">
                          <Link href={`/companies/${companyId}/nomina/${r.id}`} className="sc-btn text-sm">
                            Ver
                          </Link>
                        </td>
                      </tr>
                    ))}
                    {shownRuns.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-gray-600">
                          No hay liquidaciones en estas fechas.
                        </td>
                      </tr>
                    ) : (
                      <tr className="is-total">
                        <td colSpan={2}>Total contabilizado · {plural(liveRuns.length, "liquidación", "liquidaciones")}</td>
                        <td className="text-right">{money(liveRuns.reduce((t, r) => t + r.total_net, 0))}</td>
                        <td className="text-right">{money(liveRuns.reduce((t, r) => t + r.total_cost, 0))}</td>
                        <td colSpan={2} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
