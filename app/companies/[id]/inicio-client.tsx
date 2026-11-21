"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { compactMoney, money } from "@/lib/format";
import { paramsFor } from "@/lib/payroll/params";
import {
  formatPeriodShort,
  monthLabel,
  periodAfter,
  periodContaining,
  todayBogota,
  upcomingPayrollEvents,
  type Periodicity,
} from "@/lib/payroll/dates";
import Link from "next/link";
import { ChartCard, GroupedColumns, INCOME_EXPENSE } from "@/components/charts";
import { Icon } from "@/components/icons";
import { EventsCard, IndicatorsCard, PanelHeader, SummaryStrip } from "@/components/panel";

type Month = { month: string; income: number; expenses: number; costs: number };
type Account = { id: string; name: string; kind: string; balance: number };
type PanelEvent = { key: string; when: string; title: string; detail: string; href?: string; tone?: "warn" };

const KIND: Record<string, string> = { caja: "Caja", banco: "Cuenta corriente", ahorros: "Cuenta de ahorros", billetera: "Billetera" };

export default function InicioClient({ companyId }: { companyId: string }) {
  const [company, setCompany] = useState<{ name: string; nit: string; setup_completed: boolean } | null>(null);
  const [months, setMonths] = useState<Month[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [events, setEvents] = useState<PanelEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  const today = todayBogota();
  const p = paramsFor(today);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const base = `/companies/${companyId}`;
      const [compRes, monthsRes, trRes, tbRes, todayRes, draftsRes, empRes, setRes, lastRunRes, dueRes] = await Promise.all([
        supabase.from("companies").select("name, nit, setup_completed").eq("id", companyId).single(),
        supabase.rpc("monthly_results", { p_company_id: companyId, p_months: 6 }),
        supabase.from("treasury_accounts").select("id, name, kind, account_id").eq("company_id", companyId).eq("is_active", true),
        supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: today }),
        supabase.from("journal_entries").select("id").eq("company_id", companyId).eq("entry_date", today).eq("status", "posted").limit(1),
        supabase.from("journal_entries").select("id").eq("company_id", companyId).eq("status", "draft"),
        supabase.from("employees").select("hire_date, termination_date").eq("company_id", companyId),
        supabase.from("payroll_settings").select("periodicity").eq("company_id", companyId).maybeSingle(),
        supabase
          .from("payroll_runs")
          .select("period_end")
          .eq("company_id", companyId)
          .neq("status", "voided")
          .order("period_end", { ascending: false })
          .limit(1),
        supabase.from("sales_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
      ]);
      if (!active) return;
      if (compRes.error) {
        setError(compRes.error.message);
        return;
      }
      const comp = compRes.data as { name: string; nit: string; setup_completed: boolean };
      const balances = new Map(
        ((tbRes.data ?? []) as { account_id: string; balance: number }[]).map((r) => [r.account_id, Number(r.balance)]),
      );
      const accs = ((trRes.data ?? []) as { id: string; name: string; kind: string; account_id: string }[])
        .map((t) => ({ id: t.id, name: t.name, kind: t.kind, balance: balances.get(t.account_id) ?? 0 }))
        .sort((a, b) => b.balance - a.balance);

      const ev: PanelEvent[] = [];
      if (!comp.setup_completed) {
        ev.push({ key: "setup", when: "Pendiente", title: "Configuración inicial", detail: "Registra tus cuentas y saldos de arranque", href: `${base}/setup`, tone: "warn" });
      } else if ((todayRes.data ?? []).length === 0) {
        ev.push({ key: "today", when: "Hoy", title: "Movimientos del día", detail: "Aún no registras entradas ni salidas de hoy", href: `${base}/treasury`, tone: "warn" });
      }
      const drafts = (draftsRes.data ?? []).length;
      if (drafts > 0) {
        ev.push({ key: "drafts", when: "Pendiente", title: `${drafts} asiento(s) en borrador`, detail: "No cuentan en los reportes hasta que los contabilices", href: `${base}/entries` });
      }
      const due = (dueRes.data ?? []).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
      if (due.length > 0) {
        ev.push({
          key: "cartera",
          when: "Pendiente",
          title: `${due.length} factura(s) vencida(s)`,
          detail: `${money(due.reduce((a, b) => a + b, 0))} por cobrar`,
          href: `${base}/ventas/cartera`,
          tone: "warn",
        });
      }
      const activeEmp = (empRes.data ?? []).filter((e) => e.hire_date <= today && (!e.termination_date || e.termination_date >= today)).length;
      if (activeEmp > 0) {
        const per = (setRes.data?.periodicity as Periodicity | undefined) ?? "mensual";
        const lastEnd = lastRunRes.data?.[0]?.period_end as string | undefined;
        const next = lastEnd ? periodAfter(lastEnd, per) : periodContaining(today, per);
        ev.push({
          key: "payroll",
          when: formatPeriodShort(next.start, next.end),
          title: "Liquidar nómina",
          detail: `${activeEmp} empleado(s) activo(s)`,
          href: `${base}/nomina/liquidar`,
        });
        for (const e of upcomingPayrollEvents(today, { nit: comp.nit, nextPaymentDate: null }).slice(0, 3)) {
          ev.push({ key: `${e.title}-${e.date}`, when: e.when, title: e.title, detail: e.detail });
        }
      }

      setCompany(comp);
      setMonths(
        ((monthsRes.data ?? []) as Month[]).map((m) => ({
          month: m.month,
          income: Number(m.income),
          expenses: Number(m.expenses),
          costs: Number(m.costs),
        })),
      );
      setAccounts(accs);
      setEvents(ev);
    })();
    return () => {
      active = false;
    };
  }, [companyId, today]);

  const current = months[months.length - 1];
  const income = current?.income ?? 0;
  const spend = (current?.expenses ?? 0) + (current?.costs ?? 0);
  const cash = accounts.reduce((s, a) => s + a.balance, 0);
  const chart = months.map((m) => {
    const [y, mm] = m.month.split("-").map(Number);
    return { label: monthLabel(y, mm), values: [m.income, m.expenses + m.costs] };
  });

  return (
    <main className="sc-page sc-page-wide gap-6">
      {error && <p className="text-red-700">{error}</p>}
      {company && (
        <>
          <PanelHeader
            name={company.name}
            subtitle="Aquí ves el resumen de tu empresa, sus reportes y accesos rápidos."
            actions={
              <Link href={`/companies/${companyId}/treasury`} className="sc-btn-primary">
                <Icon name="plus" size={18} />
                Registrar movimiento
              </Link>
            }
          />

          <SummaryStrip
            items={[
              { label: "Caja y bancos", value: money(cash), icon: "bank", tone: "indigo", hint: `${accounts.length} cuenta(s)` },
              { label: "Ingresos del mes", value: money(income), icon: "up", tone: "mint" },
              { label: "Gastos y costos del mes", value: money(spend), icon: "down", tone: "coral" },
              {
                label: "Utilidad del mes",
                value: money(income - spend),
                icon: "money",
                tone: "lav",
                hint: income > 0 ? `Margen ${Math.round(((income - spend) / income) * 100)} %` : undefined,
              },
            ]}
          />

          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <ChartCard
                title="Ingresos y gastos"
                subtitle="Por mes, últimos 6 meses. Solo asientos contabilizados."
                table={{
                  columns: ["Mes", "Ingresos", "Gastos y costos"],
                  rows: chart.map((d) => [d.label, money(d.values[0]), money(d.values[1])]),
                }}
              >
                {chart.every((d) => d.values[0] === 0 && d.values[1] === 0) ? (
                  <p className="sc-chart-empty">Aparecerá cuando registres ingresos o gastos.</p>
                ) : (
                  <GroupedColumns data={chart} series={["Ingresos", "Gastos y costos"]} colors={INCOME_EXPENSE} format={money} axisFormat={compactMoney} />
                )}
              </ChartCard>
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Saldos por cuenta</h3>
                    <p>Al día de hoy</p>
                  </div>
                </header>
                {accounts.length === 0 ? (
                  <p className="sc-chart-empty">Aún no tienes cuentas de tesorería.</p>
                ) : (
                  <table className="sc-entry-table w-full text-sm">
                    <tbody>
                      {accounts.map((a) => (
                        <tr key={a.id}>
                          <td>
                            {a.name}
                            <span className="sc-effect">{KIND[a.kind] ?? a.kind}</span>
                          </td>
                          <td className={`text-right ${a.balance < 0 ? "text-red-700" : ""}`}>{money(a.balance)}</td>
                        </tr>
                      ))}
                      <tr className="sc-total-row">
                        <td>Total</td>
                        <td className="text-right">{money(cash)}</td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </section>
            </div>
            <div className="sc-panel-col">
              <IndicatorsCard
                items={[
                  { label: "Salario mínimo", sub: String(p.year), value: money(p.smmlv) },
                  { label: "Auxilio de transporte", sub: String(p.year), value: money(p.auxTransporte) },
                  { label: "UVT", sub: `Unidad de valor tributario · ${p.year}`, value: money(p.uvt) },
                ]}
              />
              <EventsCard title="Pendientes y eventos" events={events} empty="Todo al día." />
            </div>
          </div>
        </>
      )}
    </main>
  );
}
