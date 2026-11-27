"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { compactMoney, money } from "@/lib/format";
import { paramsFor } from "@/lib/payroll/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { TaxNotice } from "@/components/tax-notice";
import { monthPeriod, vatPeriods } from "@/lib/compras/calc";
import { addDays } from "@/lib/ventas/calc";
import { shortDay, standardDue } from "@/lib/tax/calendar";
import { lastDigit, obligations, type PersonType, type VatPeriod } from "@/lib/tax/profile";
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
import PersonalHome from "@/components/personal-home";
import { activeModules, type ModuleKey } from "@/lib/modules";

type Month = { month: string; income: number; expenses: number; costs: number };
type Account = { id: string; name: string; kind: string; balance: number };
type PanelEvent = { key: string; when: string; title: string; detail: string; href?: string; tone?: "warn" };

const KIND: Record<string, string> = { caja: "Caja", banco: "Cuenta corriente", ahorros: "Cuenta de ahorros", billetera: "Billetera" };

export default function InicioClient({ companyId }: { companyId: string }) {
  const [company, setCompany] = useState<{ name: string; nit: string; setup_completed: boolean } | null>(null);
  const [personalName, setPersonalName] = useState<string | null>(null);
  const [months, setMonths] = useState<Month[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [events, setEvents] = useState<PanelEvent[]>([]);
  const [dues, setDues] = useState<PanelEvent[]>([]);
  // Módulos encendidos en Tu panel: los avisos de los apagados no se muestran
  const [mods, setMods] = useState<Set<ModuleKey> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const today = todayBogota();
  const { table: taxTable } = useTaxTable();
  const p = taxTable ? paramsFor(today, taxTable) : null;
  // Valor del año, «Por confirmar» si aún no está aprobado, «…» mientras carga
  const yearValue = (key: "smmlv" | "aux_transporte" | "uvt", v: number) => (!p ? "…" : p.missing.includes(key) ? "Por confirmar" : money(v));
  const year = today.slice(0, 4);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const base = `/companies/${companyId}`;
      const [compRes, monthsRes, trRes, tbRes, todayRes, draftsRes, empRes, setRes, lastRunRes, dueRes, apRes, stockRes, taxPaidRes] = await Promise.all([
        supabase
          .from("companies")
          .select("name, nit, setup_completed, vat_responsible, vat_period, person_type, rut_responsibilities, municipality_name, tax_profile_completed_at, modules, purpose")
          .eq("id", companyId)
          .single(),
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
        supabase.from("purchase_invoices").select("net_total, paid, due_date").eq("company_id", companyId).eq("status", "posted").lte("due_date", addDays(today, 7)),
        supabase.from("products").select("name, min_stock, inventory_items(quantity)").eq("company_id", companyId).eq("track_stock", true).gt("min_stock", 0),
        supabase.from("tax_payments").select("tax, period_start").eq("company_id", companyId).eq("status", "posted"),
      ]);
      if (!active) return;
      if (compRes.error) {
        setError(compRes.error.message);
        return;
      }
      const comp = compRes.data as { name: string; nit: string; setup_completed: boolean; purpose: string | null };
      // La cuenta personal tiene su propio Inicio
      if (comp.purpose === "personal") {
        setPersonalName(comp.name);
        return;
      }
      const on = activeModules((compRes.data as { modules: string[] | null }).modules);
      const balances = new Map(
        ((tbRes.data ?? []) as { account_id: string; balance: number }[]).map((r) => [r.account_id, Number(r.balance)]),
      );
      const accs = ((trRes.data ?? []) as { id: string; name: string; kind: string; account_id: string }[])
        .map((t) => ({ id: t.id, name: t.name, kind: t.kind, balance: balances.get(t.account_id) ?? 0 }))
        .sort((a, b) => b.balance - a.balance);

      const ev: PanelEvent[] = [];
      if (!comp.setup_completed) {
        ev.push({ key: "setup", when: "Pendiente", title: "Configuración inicial", detail: "Registra tus cuentas y saldos de arranque", href: `${base}/setup`, tone: "warn" });
      } else if ((todayRes.data ?? []).length === 0 && on.has("tesoreria")) {
        ev.push({ key: "today", when: "Hoy", title: "Movimientos del día", detail: "Aún no registras entradas ni salidas de hoy", href: `${base}/treasury`, tone: "warn" });
      }
      const drafts = (draftsRes.data ?? []).length;
      if (drafts > 0 && on.has("contabilidad")) {
        ev.push({ key: "drafts", when: "Pendiente", title: `${drafts} asiento(s) en borrador`, detail: "No cuentan en los reportes hasta que los contabilices", href: `${base}/entries` });
      }
      const due = (dueRes.data ?? []).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
      if (due.length > 0 && on.has("ventas")) {
        ev.push({
          key: "cartera",
          when: "Pendiente",
          title: `${due.length} factura(s) vencida(s)`,
          detail: `${money(due.reduce((a, b) => a + b, 0))} por cobrar`,
          href: `${base}/ventas/cartera`,
          tone: "warn",
        });
      }
      // Cuentas por pagar: vencidas y de los próximos 7 días
      const ap = ((apRes.data ?? []) as { net_total: number; paid: number; due_date: string }[])
        .map((i) => ({ due: i.due_date, open: Number(i.net_total) - Number(i.paid) }))
        .filter((i) => i.open > 0);
      const apLate = ap.filter((i) => i.due < today);
      const apSoon = ap.filter((i) => i.due >= today);
      if (apLate.length > 0 && on.has("compras")) {
        ev.push({
          key: "ap-late",
          when: "Vencido",
          title: `${apLate.length} factura(s) de proveedor vencida(s)`,
          detail: `${money(apLate.reduce((a, b) => a + b.open, 0))} por pagar`,
          href: `${base}/compras`,
          tone: "warn",
        });
      }
      if (apSoon.length > 0 && on.has("compras")) {
        ev.push({ key: "ap-soon", when: "Próximos 7 días", title: `${apSoon.length} pago(s) a proveedores`, detail: `${money(apSoon.reduce((a, b) => a + b.open, 0))} por pagar`, href: `${base}/compras` });
      }
      // Inventario en el mínimo
      const low = ((stockRes.data ?? []) as { name: string; min_stock: number; inventory_items: { quantity: number } | { quantity: number }[] | null }[]).filter((p0) => {
        const it = Array.isArray(p0.inventory_items) ? p0.inventory_items[0] : p0.inventory_items;
        return Number(it?.quantity ?? 0) <= Number(p0.min_stock);
      });
      if (low.length > 0 && on.has("inventario")) {
        ev.push({
          key: "stock",
          when: "Reponer",
          title: `${low.length} producto(s) con poco inventario`,
          detail: low.length === 1 ? low[0].name : `${low[0].name} y ${low.length - 1} más`,
          href: `${base}/inventario`,
          tone: "warn",
        });
      }
      // Impuestos del último periodo cerrado sin pago registrado
      const cd = compRes.data as { nit: string; vat_responsible?: boolean; vat_period?: "bimestral" | "cuatrimestral" };
      // Vence el mes siguiente al periodo, según el último dígito del NIT (Decreto 2229 de 2023)
      const digit = lastDigit(cd.nit ?? "");
      const dueText = (to: string) => {
        const y = Number(to.slice(0, 4));
        const m = Number(to.slice(5, 7));
        const due = m === 12 ? standardDue(y + 1, 1, digit) : standardDue(y, m + 1, digit);
        return due < today ? `Venció el ${shortDay(due)}` : `Vence el ${shortDay(due)}`;
      };
      const paidTax = new Set(((taxPaidRes.data ?? []) as { tax: string; period_start: string }[]).map((t) => `${t.tax}-${t.period_start}`));
      const prevMonth = monthPeriod(addDays(`${today.slice(0, 7)}-01`, -1));
      const y = Number(today.slice(0, 4));
      const lastVat = [...vatPeriods(y - 1, cd.vat_period ?? "cuatrimestral"), ...vatPeriods(y, cd.vat_period ?? "cuatrimestral")].filter((x) => x.to < today).pop();
      const asks = on.has("impuestos")
        ? [
            !paidTax.has(`retencion-${prevMonth.from}`) ? { ...prevMonth, tax: "retencion", label: `Retención en la fuente de ${prevMonth.label}` } : null,
            cd.vat_responsible !== false && lastVat && !paidTax.has(`iva-${lastVat.from}`) ? { ...lastVat, tax: "iva", label: `IVA ${lastVat.label}` } : null,
          ].filter((x) => x !== null)
        : [];
      const sums = await Promise.all(asks.map((t) => supabase.rpc("tax_summary", { p_company_id: companyId, p_tax: t.tax, p_from: t.from, p_to: t.to })));
      if (!active) return;
      asks.forEach((t, i) => {
        const lines = ((sums[i].data ?? []) as { amount: number }[]).map((l) => Number(l.amount));
        const amount = t.tax === "iva" ? lines.reduce((a, b) => a + b, 0) : lines.filter((v) => v > 0).reduce((a, b) => a + b, 0);
        if (amount > 0) {
          ev.push({ key: `tax-${t.tax}`, when: dueText(t.to), title: t.label, detail: `${money(amount)} por pagar a la DIAN`, href: `${base}/impuestos`, tone: "warn" });
        }
      });

      const activeEmp = (empRes.data ?? []).filter((e) => e.hire_date <= today && (!e.termination_date || e.termination_date >= today)).length;
      if (activeEmp > 0 && on.has("nomina")) {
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
      setMods(on);
      const prof = compRes.data as {
        nit: string;
        person_type: PersonType;
        rut_responsibilities: string[] | null;
        vat_period: VatPeriod | null;
        municipality_name: string | null;
        tax_profile_completed_at: string | null;
      };
      setDues(
        prof.tax_profile_completed_at
          ? obligations(
              { person_type: prof.person_type, nit: prof.nit, rut: prof.rut_responsibilities ?? [], vat_period: prof.vat_period ?? "cuatrimestral", municipality_name: prof.municipality_name },
              today,
            )
              .filter((o) => o.due)
              .slice(0, 4)
              .map((o) => ({ key: `due-${o.key}`, when: `Vence el ${shortDay(o.due as string)}`, title: `${o.name} · ${o.period}`, detail: o.detail ?? o.form, href: `${base}/impuestos` }))
          : [
              {
                key: "perfil",
                when: "Pendiente",
                title: "Completa el perfil tributario",
                detail: "Así te decimos qué impuestos declaras y cuándo vencen para tu NIT",
                href: `${base}/perfil-tributario`,
                tone: "warn",
              },
            ],
      );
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

  if (personalName !== null) return <PersonalHome companyId={companyId} name={personalName} />;
  const showDues = !mods || mods.has("impuestos") || dues.some((d) => d.key === "perfil");

  return (
    <main className="sc-page sc-page-wide gap-6">
      {error && <p className="text-red-700">{error}</p>}
      {company && (
        <>
          <PanelHeader
            name={company.name}
            subtitle="Aquí ves el resumen de tu empresa, sus reportes y accesos rápidos."
            actions={
              mods && !mods.has("tesoreria") ? undefined : (
                <Link href={`/companies/${companyId}/treasury`} className="sc-btn-primary">
                  <Icon name="plus" size={18} />
                  Registrar movimiento
                </Link>
              )
            }
          />

          <TaxNotice table={taxTable} today={today} />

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

          {/* Tableros en filas parejas: cada fila toma la altura del más alto y todos llegan al mismo borde */}
          <div className="sc-dash-grid">
            <div className="sc-span-8">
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
            </div>
            {showDues && (
              <div className="sc-span-4">
                <EventsCard title="Tus próximos vencimientos" events={dues} empty="No tienes vencimientos próximos." />
              </div>
            )}
            <div className="sc-span-4">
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
            <div className={showDues ? "sc-span-4" : "sc-span-6"}>
              <EventsCard title="Pendientes y eventos" events={events} empty="Todo al día." />
            </div>
            <div className={showDues ? "sc-span-4" : "sc-span-6"}>
              <IndicatorsCard
                items={[
                  { label: "Salario mínimo", sub: year, value: yearValue("smmlv", p?.smmlv ?? 0) },
                  { label: "Auxilio de transporte", sub: year, value: yearValue("aux_transporte", p?.auxTransporte ?? 0) },
                  { label: "UVT", sub: `Unidad de valor tributario · ${year}`, value: yearValue("uvt", p?.uvt ?? 0) },
                ]}
              />
            </div>
          </div>
        </>
      )}
    </main>
  );
}
