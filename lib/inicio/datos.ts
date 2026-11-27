"use client";

// Inicio a tu medida: los datos de cada tablero de la empresa. Solo se piden los de los tableros que la persona
// tiene en su Inicio; las consultas que comparten varios tableros se hacen una sola vez.
import { useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { addDays, agingBucket } from "@/lib/ventas/calc";
import { monthPeriod, vatPeriods } from "@/lib/compras/calc";
import { shortDay, standardDue } from "@/lib/tax/calendar";
import { lastDigit, obligations, type PersonType, type VatPeriod } from "@/lib/tax/profile";
import { formatPeriodShort, periodAfter, periodContaining, upcomingPayrollEvents, type Periodicity } from "@/lib/payroll/dates";
import type { ModuleKey } from "@/lib/modules";
import type { TableroId } from "./tableros";
import { agruparGastos, diasEntre } from "./calc";

export type Empresa = {
  name: string;
  nit: string;
  setup_completed: boolean;
  vat_responsible: boolean | null;
  vat_period: VatPeriod | null;
  person_type: PersonType;
  rut_responsibilities: string[] | null;
  municipality_name: string | null;
  tax_profile_completed_at: string | null;
  modules: string[] | null;
  purpose: string | null;
  cutoff_date: string | null;
  closed_through: string | null;
};

export const EMPRESA_COLUMNS =
  "name, nit, setup_completed, vat_responsible, vat_period, person_type, rut_responsibilities, municipality_name, tax_profile_completed_at, modules, purpose, cutoff_date, closed_through";

export type Ctx = { companyId: string; today: string; base: string; empresa: Empresa; on: ReadonlySet<ModuleKey> };

export type Evento = { key: string; when: string; title: string; detail: string; href?: string; tone?: "warn"; action?: string };
export type Mes = { month: string; income: number; expenses: number; costs: number };
export type Cuenta = { id: string; name: string; kind: string; balance: number };

export type Datos = {
  meses: Mes[]; // 12 meses; el último es el actual
  corte: { income: number; spend: number; mes: string; dia: number }; // el mes anterior hasta el mismo día
  tesoreria: Cuenta[];
  pendientes: Evento[];
  vencimientos: { eventos: Evento[]; sinPerfil: boolean };
  cartera: { buckets: number[]; total: number; facturas: number };
  por_pagar: { total: number; vencido: number; cuantas: number; filas: { key: string; proveedor: string; numero: string; due: string; open: number }[] };
  productos: { id: string; name: string; sales: number; margin: number | null }[];
  clientes: { id: string; name: string; sales: number; invoices: number }[];
  nomina: { mes: string; status: "draft" | "posted" | "paid" | null; cost: number; net: number; employees: number; activos: number; href: string };
  inventario: { id: string; name: string; qty: number; min: number }[];
  flujo: { month: string; inflow: number; outflow: number }[];
  impuestos: { key: string; label: string; detail: string; amount: number }[];
  gastos: { label: string; amount: number }[];
};
export type Fuente = keyof Datos;

// Qué datos necesita cada tablero (Indicadores usa la tabla de parámetros que ya carga la página)
export const FUENTES: Partial<Record<TableroId, Fuente[]>> = {
  caja: ["tesoreria"],
  ingresos_mes: ["meses", "corte"],
  gastos_mes: ["meses", "corte"],
  utilidad_mes: ["meses"],
  ingresos_gastos: ["meses"],
  vencimientos: ["vencimientos"],
  pendientes: ["pendientes"],
  cartera: ["cartera"],
  por_pagar: ["por_pagar"],
  saldos: ["tesoreria"],
  rent_productos: ["productos"],
  clientes: ["clientes"],
  nomina: ["nomina"],
  inventario_bajo: ["inventario"],
  flujo_caja: ["flujo"],
  impuestos: ["impuestos"],
  gastos_tipo: ["gastos"],
};

export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

type SB = ReturnType<typeof createSupabaseBrowserClient>;
type Res<T> = { data: T | null; error: { message: string } | null };
function ok<T>(res: Res<T>): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as T;
}

// Consultas que usan varios tableros: una sola vez por visita
type Memo = Map<string, Promise<unknown>>;
function once<T>(memo: Memo, key: string, fn: () => Promise<T>): Promise<T> {
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key) as Promise<T>;
}

function empleadosActivos(sb: SB, ctx: Ctx, memo: Memo) {
  return once(memo, "empleados", async () => {
    const rows = ok(await sb.from("employees").select("hire_date, termination_date").eq("company_id", ctx.companyId)) as { hire_date: string; termination_date: string | null }[];
    return rows.filter((e) => e.hire_date <= ctx.today && (!e.termination_date || e.termination_date >= ctx.today)).length;
  });
}

function bajoMinimo(sb: SB, ctx: Ctx, memo: Memo) {
  return once(memo, "inventario", async () => {
    type Row = { id: string; name: string; min_stock: number; inventory_items: { quantity: number } | { quantity: number }[] | null };
    const rows = ok(
      await sb.from("products").select("id, name, min_stock, inventory_items(quantity)").eq("company_id", ctx.companyId).eq("track_stock", true).gt("min_stock", 0),
    ) as Row[];
    return rows
      .map((p) => {
        const it = Array.isArray(p.inventory_items) ? p.inventory_items[0] : p.inventory_items;
        return { id: p.id, name: p.name, qty: Number(it?.quantity ?? 0), min: Number(p.min_stock) };
      })
      .filter((p) => p.qty <= p.min)
      .sort((a, b) => a.qty / a.min - b.qty / b.min || a.name.localeCompare(b.name));
  });
}

async function meses(sb: SB, ctx: Ctx): Promise<Datos["meses"]> {
  const rows = ok(await sb.rpc("monthly_results", { p_company_id: ctx.companyId, p_months: 12 })) as Mes[];
  return rows.map((m) => ({ month: String(m.month).slice(0, 10), income: Number(m.income), expenses: Number(m.expenses), costs: Number(m.costs) }));
}

// Para comparar sin engaños: el mes anterior hasta el mismo día de hoy (lo mismo que suma monthly_results)
async function corte(sb: SB, ctx: Ctx): Promise<Datos["corte"]> {
  const [y, m, d] = ctx.today.split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const dia = Math.min(d, new Date(Date.UTC(py, pm, 0)).getUTCDate());
  type Row = { sales: number; other_income: number; cost: number; admin: number; selling: number; other_expenses: number; income_tax: number };
  const rows = ok(await sb.rpc("profitability_months", { p_company_ids: [ctx.companyId], p_from: iso(py, pm, 1), p_to: iso(py, pm, dia) })) as Row[];
  return {
    income: sum(rows.map((r) => Number(r.sales) + Number(r.other_income))),
    spend: sum(rows.map((r) => Number(r.cost) + Number(r.admin) + Number(r.selling) + Number(r.other_expenses) + Number(r.income_tax))),
    mes: MESES[pm - 1],
    dia,
  };
}

async function tesoreria(sb: SB, ctx: Ctx): Promise<Datos["tesoreria"]> {
  const [tr, tb] = await Promise.all([
    sb.from("treasury_accounts").select("id, name, kind, account_id").eq("company_id", ctx.companyId).eq("is_active", true),
    sb.rpc("trial_balance", { p_company_id: ctx.companyId, p_date_to: ctx.today }),
  ]);
  const balances = new Map((ok(tb) as { account_id: string; balance: number }[]).map((r) => [r.account_id, Number(r.balance)]));
  return (ok(tr) as { id: string; name: string; kind: string; account_id: string }[])
    .map((t) => ({ id: t.id, name: t.name, kind: t.kind, balance: balances.get(t.account_id) ?? 0 }))
    .sort((a, b) => b.balance - a.balance);
}

// Lo que falta por hacer
async function pendientes(sb: SB, ctx: Ctx, memo: Memo): Promise<Evento[]> {
  const { companyId, today, base, empresa: comp, on } = ctx;
  const prevEnd = addDays(`${today.slice(0, 7)}-01`, -1);
  const prev = monthPeriod(prevEnd);
  type Treasury = { id: string; name: string; kind: string; account_id: string };
  const [todayRes, draftsRes, dueRes, apRes, taxPaidRes, banksRes] = await Promise.all([
    sb.from("journal_entries").select("id").eq("company_id", companyId).eq("entry_date", today).eq("status", "posted").limit(1),
    sb.from("journal_entries").select("id").eq("company_id", companyId).eq("status", "draft"),
    sb.from("sales_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
    sb.from("purchase_invoices").select("net_total, paid, due_date").eq("company_id", companyId).eq("status", "posted").lte("due_date", addDays(today, 7)),
    sb.from("tax_payments").select("tax, period_start").eq("company_id", companyId).eq("status", "posted"),
    on.has("conciliacion")
      ? sb.from("treasury_accounts").select("id, name, kind, account_id").eq("company_id", companyId).eq("is_active", true).in("kind", ["banco", "ahorros"])
      : Promise.resolve({ data: [] as Treasury[], error: null }),
  ]);
  const ev: Evento[] = [];

  if (!comp.tax_profile_completed_at) {
    ev.push({ key: "perfil", when: "Pendiente", title: "Completa el perfil tributario", detail: "Así te decimos qué impuestos declaras y cuándo vencen", href: `${base}/perfil-tributario`, tone: "warn" });
  }
  if (!comp.setup_completed) {
    ev.push({ key: "setup", when: "Pendiente", title: "Configuración inicial", detail: "Registra tus cuentas y saldos de arranque", href: `${base}/setup`, tone: "warn" });
  } else if (ok(todayRes).length === 0 && on.has("tesoreria")) {
    ev.push({ key: "today", when: "Hoy", title: "Movimientos del día", detail: "Aún no registras entradas ni salidas de hoy", href: `${base}/treasury`, tone: "warn" });
  }
  const drafts = ok(draftsRes).length;
  if (drafts > 0 && on.has("contabilidad")) {
    ev.push({ key: "drafts", when: "Pendiente", title: `${drafts} asiento(s) en borrador`, detail: "No cuentan en los reportes hasta que los contabilices", href: `${base}/entries` });
  }
  // Cierre del mes anterior, si la contabilidad ya venía de antes
  if (on.has("contabilidad") && comp.setup_completed && comp.cutoff_date && comp.cutoff_date <= prevEnd && (!comp.closed_through || comp.closed_through < prevEnd)) {
    ev.push({ key: "cierre", when: "Sin hacer", title: `Cierre de ${prev.label}`, detail: comp.closed_through ? `Cerrado hasta el ${shortDay(comp.closed_through)}` : "Aún no cierras ningún mes", href: `${base}/cierre` });
  }
  // Conciliación del mes anterior: cuentas de banco con movimientos sin conciliar hasta fin de mes que aún no se
  // han conciliado contra un extracto de esa fecha o posterior (las partidas que quedan pendientes en una
  // conciliación hecha no cuentan)
  const banks = ok(banksRes) as Treasury[];
  if (banks.length > 0) {
    const checks = await Promise.all(
      banks.map((b) =>
        Promise.all([
          sb
            .from("journal_lines")
            .select("id, journal_entries!inner(entry_date, status)")
            .eq("company_id", companyId)
            .eq("account_id", b.account_id)
            .is("reconciled_on", null)
            .eq("journal_entries.status", "posted")
            .lte("journal_entries.entry_date", prevEnd)
            .limit(1),
          sb.from("journal_lines").select("id").eq("company_id", companyId).eq("account_id", b.account_id).gte("reconciled_on", prevEnd).limit(1),
        ]),
      ),
    );
    const names = banks.filter((_, i) => (checks[i][0].data ?? []).length > 0 && (checks[i][1].data ?? []).length === 0).map((b) => b.name);
    if (names.length > 0) {
      const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
      ev.push({ key: "conciliacion", when: "Sin hacer", title: `Conciliación de ${prev.label.split(" ")[0]}`, detail: list, href: `${base}/conciliacion` });
    }
  }
  const due = (ok(dueRes) as { net_total: number; paid: number }[]).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
  if (due.length > 0 && on.has("ventas")) {
    ev.push({ key: "cartera", when: "Pendiente", title: `${due.length} factura(s) vencida(s)`, detail: `${money(sum(due))} por cobrar`, href: `${base}/ventas/cartera`, tone: "warn" });
  }
  // Cuentas por pagar: vencidas y de los próximos 7 días
  const ap = (ok(apRes) as { net_total: number; paid: number; due_date: string }[])
    .map((i) => ({ due: i.due_date, open: Number(i.net_total) - Number(i.paid) }))
    .filter((i) => i.open > 0);
  const apLate = ap.filter((i) => i.due < today);
  const apSoon = ap.filter((i) => i.due >= today);
  if (apLate.length > 0 && on.has("compras")) {
    ev.push({ key: "ap-late", when: "Vencido", title: `${apLate.length} factura(s) de proveedor vencida(s)`, detail: `${money(sum(apLate.map((i) => i.open)))} por pagar`, href: `${base}/compras`, tone: "warn" });
  }
  if (apSoon.length > 0 && on.has("compras")) {
    ev.push({ key: "ap-soon", when: "Próximos 7 días", title: `${apSoon.length} pago(s) a proveedores`, detail: `${money(sum(apSoon.map((i) => i.open)))} por pagar`, href: `${base}/compras` });
  }
  if (on.has("inventario")) {
    const low = await bajoMinimo(sb, ctx, memo);
    if (low.length > 0) {
      ev.push({
        key: "stock",
        when: "Reponer",
        title: `${low.length} producto(s) con poco inventario`,
        detail: low.length === 1 ? low[0].name : `${low[0].name} y ${low.length - 1} más`,
        href: `${base}/inventario`,
        tone: "warn",
      });
    }
  }
  // Impuestos del último periodo cerrado sin pago registrado; vencen el mes siguiente según el último dígito del NIT
  if (on.has("impuestos")) {
    const digit = lastDigit(comp.nit ?? "");
    const dueText = (to: string) => {
      const y = Number(to.slice(0, 4));
      const m = Number(to.slice(5, 7));
      const d = m === 12 ? standardDue(y + 1, 1, digit) : standardDue(y, m + 1, digit);
      return d < today ? `Venció el ${shortDay(d)}` : `Vence el ${shortDay(d)}`;
    };
    const paid = new Set((ok(taxPaidRes) as { tax: string; period_start: string }[]).map((t) => `${t.tax}-${t.period_start}`));
    const y = Number(today.slice(0, 4));
    const kind = comp.vat_period ?? "cuatrimestral";
    const lastVat = [...vatPeriods(y - 1, kind), ...vatPeriods(y, kind)].filter((x) => x.to < today).pop();
    const asks = [
      !paid.has(`retencion-${prev.from}`) ? { ...prev, tax: "retencion", label: `Retención en la fuente de ${prev.label}` } : null,
      comp.vat_responsible !== false && lastVat && !paid.has(`iva-${lastVat.from}`) ? { ...lastVat, tax: "iva", label: `IVA ${lastVat.label}` } : null,
    ].filter((x) => x !== null);
    const sums = await Promise.all(asks.map((t) => sb.rpc("tax_summary", { p_company_id: companyId, p_tax: t.tax, p_from: t.from, p_to: t.to })));
    asks.forEach((t, i) => {
      const lines = ((sums[i].data ?? []) as { amount: number }[]).map((l) => Number(l.amount));
      const amount = t.tax === "iva" ? sum(lines) : sum(lines.filter((v) => v > 0));
      if (amount > 0) ev.push({ key: `tax-${t.tax}`, when: dueText(t.to), title: t.label, detail: `${money(amount)} por pagar a la DIAN`, href: `${base}/impuestos`, tone: "warn" });
    });
  }
  if (on.has("nomina")) {
    const activos = await empleadosActivos(sb, ctx, memo);
    if (activos > 0) {
      const [setRes, lastRes] = await Promise.all([
        sb.from("payroll_settings").select("periodicity").eq("company_id", companyId).maybeSingle(),
        sb.from("payroll_runs").select("period_end").eq("company_id", companyId).neq("status", "voided").order("period_end", { ascending: false }).limit(1),
      ]);
      const per = ((setRes.data as { periodicity?: Periodicity } | null)?.periodicity ?? "mensual") as Periodicity;
      const lastEnd = (lastRes.data as { period_end: string }[] | null)?.[0]?.period_end;
      const next = lastEnd ? periodAfter(lastEnd, per) : periodContaining(today, per);
      ev.push({ key: "payroll", when: formatPeriodShort(next.start, next.end), title: "Liquidar nómina", detail: `${activos} empleado(s) activo(s)`, href: `${base}/nomina/liquidar` });
    }
  }
  return ev;
}

// Lo que vence: impuestos de la empresa (según su perfil tributario) y fechas de la nómina
async function vencimientos(sb: SB, ctx: Ctx, memo: Memo): Promise<Datos["vencimientos"]> {
  const { today, base, empresa: comp, on } = ctx;
  const ev: (Evento & { date: string })[] = [];
  if (on.has("impuestos") && comp.tax_profile_completed_at) {
    const list = obligations(
      { person_type: comp.person_type, nit: comp.nit, rut: comp.rut_responsibilities ?? [], vat_period: comp.vat_period ?? "cuatrimestral", municipality_name: comp.municipality_name },
      today,
    );
    for (const o of list) {
      if (!o.due) continue;
      ev.push({ key: `due-${o.key}`, date: o.due, when: `Vence el ${shortDay(o.due)}`, title: `${o.name} · ${o.period}`, detail: o.detail ?? o.form, href: `${base}/impuestos` });
    }
  }
  if (on.has("nomina") && (await empleadosActivos(sb, ctx, memo)) > 0) {
    for (const e of upcomingPayrollEvents(today, { nit: comp.nit, nextPaymentDate: null })) {
      ev.push({ key: `nom-${e.title}-${e.date}`, date: e.date, when: e.when, title: e.title, detail: e.detail, href: `${base}/nomina` });
    }
  }
  ev.sort((a, b) => a.date.localeCompare(b.date));
  return {
    eventos: ev.slice(0, 5).map((e) => ({ key: e.key, when: e.when, title: e.title, detail: e.detail, href: e.href })),
    sinPerfil: on.has("impuestos") && !comp.tax_profile_completed_at,
  };
}

async function cartera(sb: SB, ctx: Ctx): Promise<Datos["cartera"]> {
  const rows = ok(await sb.from("sales_invoices").select("net_total, paid, due_date").eq("company_id", ctx.companyId).eq("status", "posted")) as {
    net_total: number;
    paid: number;
    due_date: string;
  }[];
  const buckets = [0, 0, 0, 0, 0];
  let facturas = 0;
  for (const r of rows) {
    const open = Number(r.net_total) - Number(r.paid);
    if (open <= 0) continue;
    buckets[agingBucket(diasEntre(r.due_date, ctx.today))] += open;
    facturas++;
  }
  return { buckets, total: sum(buckets), facturas };
}

async function porPagar(sb: SB, ctx: Ctx): Promise<Datos["por_pagar"]> {
  const [invRes, terRes] = await Promise.all([
    sb.from("purchase_invoices").select("id, number, supplier_number, tercero_id, net_total, paid, due_date").eq("company_id", ctx.companyId).eq("status", "posted"),
    sb.from("terceros").select("id, name").eq("company_id", ctx.companyId).eq("is_supplier", true),
  ]);
  const names = new Map((ok(terRes) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
  const open = (ok(invRes) as { id: string; number: number; supplier_number: string | null; tercero_id: string; net_total: number; paid: number; due_date: string }[])
    .map((i) => ({
      key: i.id,
      proveedor: names.get(i.tercero_id) ?? "Proveedor",
      numero: i.supplier_number ? `Factura ${i.supplier_number}` : `FC-${String(i.number).padStart(4, "0")}`,
      due: i.due_date,
      open: Number(i.net_total) - Number(i.paid),
    }))
    .filter((i) => i.open > 0)
    .sort((a, b) => a.due.localeCompare(b.due));
  return {
    total: sum(open.map((i) => i.open)),
    vencido: sum(open.filter((i) => i.due < ctx.today).map((i) => i.open)),
    cuantas: open.length,
    filas: open.slice(0, 5),
  };
}

async function productos(sb: SB, ctx: Ctx): Promise<Datos["productos"]> {
  const rows = ok(await sb.rpc("profitability_products", { p_company_id: ctx.companyId, p_from: `${ctx.today.slice(0, 4)}-01-01`, p_to: ctx.today })) as {
    product_id: string;
    name: string;
    sales: number;
    cost: number;
  }[];
  return rows
    .map((r) => ({ id: r.product_id, name: r.name, sales: Number(r.sales), margin: Number(r.sales) > 0 ? (Number(r.sales) - Number(r.cost)) / Number(r.sales) : null }))
    .filter((r) => r.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5);
}

async function clientes(sb: SB, ctx: Ctx): Promise<Datos["clientes"]> {
  const rows = ok(await sb.rpc("profitability_clients", { p_company_id: ctx.companyId, p_from: `${ctx.today.slice(0, 4)}-01-01`, p_to: ctx.today })) as {
    tercero_id: string;
    name: string;
    sales: number;
    invoices: number;
  }[];
  return rows
    .map((r) => ({ id: r.tercero_id, name: r.name, sales: Number(r.sales), invoices: Number(r.invoices) }))
    .filter((r) => r.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5);
}

async function nomina(sb: SB, ctx: Ctx, memo: Memo): Promise<Datos["nomina"]> {
  const mes = monthPeriod(ctx.today);
  const [runsRes, activos] = await Promise.all([
    sb
      .from("payroll_runs")
      .select("id, period_start, period_end, status, total_cost, total_net, employees_count")
      .eq("company_id", ctx.companyId)
      .neq("status", "voided")
      .lte("period_start", mes.to)
      .gte("period_end", mes.from)
      .order("period_start"),
    empleadosActivos(sb, ctx, memo),
  ]);
  const runs = ok(runsRes) as { id: string; status: "draft" | "posted" | "paid"; total_cost: number; total_net: number; employees_count: number }[];
  const status = runs.length === 0 ? null : runs.some((r) => r.status === "draft") ? "draft" : runs.every((r) => r.status === "paid") ? "paid" : "posted";
  return {
    mes: mes.label.charAt(0).toUpperCase() + mes.label.slice(1),
    status,
    cost: sum(runs.map((r) => Number(r.total_cost))),
    net: sum(runs.map((r) => Number(r.total_net))),
    employees: Math.max(0, ...runs.map((r) => Number(r.employees_count))),
    activos,
    href: runs.length === 1 ? `${ctx.base}/nomina/${runs[0].id}` : runs.length === 0 && activos > 0 ? `${ctx.base}/nomina/liquidar` : `${ctx.base}/nomina`,
  };
}

async function flujo(sb: SB, ctx: Ctx): Promise<Datos["flujo"]> {
  const rows = ok(await sb.rpc("cash_flow_months", { p_company_id: ctx.companyId, p_months: 12 })) as { month: string; inflow: number; outflow: number }[];
  return rows.map((r) => ({ month: String(r.month).slice(0, 10), inflow: Number(r.inflow), outflow: Number(r.outflow) }));
}

// Lo que va de los periodos en curso: IVA del bimestre o cuatrimestre y retención del mes
async function impuestos(sb: SB, ctx: Ctx): Promise<Datos["impuestos"]> {
  const { companyId, today, empresa: comp } = ctx;
  const abbr = (d: string) => MESES[Number(d.slice(5, 7)) - 1].slice(0, 3);
  const asks: { key: string; tax: string; from: string; to: string; label: string; detail: string }[] = [];
  if (comp.vat_responsible !== false) {
    const per = vatPeriods(Number(today.slice(0, 4)), comp.vat_period ?? "cuatrimestral").find((p) => p.from <= today && today <= p.to);
    if (per) asks.push({ key: "iva", tax: "iva", from: per.from, to: per.to, label: `IVA ${abbr(per.from)}–${abbr(per.to)}`, detail: "Generado menos descontable" });
  }
  const mes = monthPeriod(today);
  asks.push({ key: "retencion", tax: "retencion", from: mes.from, to: mes.to, label: `Retención de ${mes.label.split(" ")[0]}`, detail: "Retenciones que practicaste" });
  const res = await Promise.all(asks.map((a) => sb.rpc("tax_summary", { p_company_id: companyId, p_tax: a.tax, p_from: a.from, p_to: a.to })));
  return asks.map((a, i) => {
    const lines = (ok(res[i]) as { amount: number }[]).map((l) => Number(l.amount));
    return { key: a.key, label: a.label, detail: a.detail, amount: a.tax === "iva" ? sum(lines) : sum(lines.filter((v) => v > 0)) };
  });
}

async function gastos(sb: SB, ctx: Ctx): Promise<Datos["gastos"]> {
  const rows = ok(await sb.rpc("expense_breakdown", { p_company_id: ctx.companyId, p_from: `${ctx.today.slice(0, 4)}-01-01`, p_to: ctx.today })) as {
    code: string;
    name: string;
    amount: number;
  }[];
  return agruparGastos(rows);
}

const CARGAR: { [F in Fuente]: (sb: SB, ctx: Ctx, memo: Memo) => Promise<Datos[F]> } = {
  meses,
  corte,
  tesoreria,
  pendientes,
  vencimientos,
  cartera,
  por_pagar: porPagar,
  productos,
  clientes,
  nomina,
  inventario: (sb, ctx, memo) => bajoMinimo(sb, ctx, memo),
  flujo,
  impuestos,
  gastos,
};

// Pide los datos que faltan de los tableros a la vista (también los de un tablero recién agregado)
export function useDatosInicio(ctx: Ctx | null, fuentes: Fuente[]) {
  const [datos, setDatos] = useState<Partial<Datos>>({});
  const [errores, setErrores] = useState<Partial<Record<Fuente, string>>>({});
  const pedidas = useRef(new Set<Fuente>());
  const memo = useRef<Memo>(new Map());
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  const key = [...new Set(fuentes)].sort().join(",");
  useEffect(() => {
    if (!ctx || !key) return;
    const sb = createSupabaseBrowserClient();
    for (const f of key.split(",") as Fuente[]) {
      if (pedidas.current.has(f)) continue;
      pedidas.current.add(f);
      (CARGAR[f] as (sb: SB, ctx: Ctx, memo: Memo) => Promise<unknown>)(sb, ctx, memo.current).then(
        (d) => {
          if (vivo.current) setDatos((prev) => ({ ...prev, [f]: d }));
        },
        (e: unknown) => {
          pedidas.current.delete(f);
          if (vivo.current) setErrores((prev) => ({ ...prev, [f]: e instanceof Error ? e.message : String(e) }));
        },
      );
    }
  }, [ctx, key]);
  return { datos, errores };
}
