"use client";

// Datos de Rentabilidad para las tres pestañas: estado de resultados por mes (y el mismo periodo del año
// anterior), productos, clientes y totales del balance. Mientras carga otro periodo deja ver el anterior.
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import type { Cell } from "@/lib/xlsx";
import type { ExcelSpec } from "@/lib/descargas";
import { rangeLabel } from "@/lib/periodos";
import { useDateFilter, type DateFilterProps } from "@/components/date-filter";
import {
  fillMonths,
  firstActiveMonth,
  monthLong,
  monthsBetween,
  openMonthOf,
  pl,
  productMargin,
  toClientRow,
  toMonthRow,
  toProductRow,
  type ClientRow,
  type MonthRow,
  type ProductRow,
} from "@/lib/rentabilidad";

export type ProfitData = {
  company: { name: string; nit: string };
  from: string;
  to: string;
  months: MonthRow[]; // un mes por fila, desde el primero con movimiento
  prev: MonthRow[]; // el mismo periodo del año anterior
  products: ProductRow[];
  clients: ClientRow[];
  balance: { assets: number; liabilities: number; equity: number } | null;
  openMonth: string | null;
  firstMonth: string | null; // primer mes con movimiento del periodo
  role: string | null;
};

const lastYear = (d: string) => {
  const y = Number(d.slice(0, 4)) - 1;
  const md = d.slice(5) === "02-29" ? "02-28" : d.slice(5);
  return `${y}-${md}`;
};

/** Filtro de fechas compartido por las tres pestañas (mes a mes, productos y clientes): lo elegido en una sigue en las otras. */
export function useProfitFilter(companyId: string) {
  const today = todayBogota();
  const f = useDateFilter({ screen: "rentabilidad", companyId, today, defaultValue: { kind: "preset", key: "anio" }, capToday: true });
  const range = { from: f.range.from ?? `${today.slice(0, 4)}-01-01`, to: f.range.to ?? today };
  const filterProps: DateFilterProps = {
    value: f.selection,
    onChange: f.setSelection,
    today,
    range,
    presets: ["mes", "ultimos-3-meses", "anio", "ultimos-12-meses"],
    allowAll: false,
    label: "Periodo de la rentabilidad",
  };
  return { range, filterProps };
}

export function useProfitability(companyId: string, range: { from: string; to: string }) {
  const today = todayBogota();
  const { from, to } = range;
  const key = `${from}|${to}`;
  const [state, setState] = useState<{ key: string; data: ProfitData | null; error: string | null } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [comp, mon, prev, prod, cli, bal, mem] = await Promise.all([
        supabase.from("companies").select("name, nit, closed_through").eq("id", companyId).maybeSingle(),
        supabase.rpc("profitability_months", { p_company_ids: [companyId], p_from: from, p_to: to }),
        supabase.rpc("profitability_months", { p_company_ids: [companyId], p_from: lastYear(from), p_to: lastYear(to) }),
        supabase.rpc("profitability_products", { p_company_id: companyId, p_from: from, p_to: to }),
        supabase.rpc("profitability_clients", { p_company_id: companyId, p_from: from, p_to: to }),
        supabase.rpc("balance_totals", { p_company_id: companyId, p_date: to }),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      const error = comp.error?.message ?? mon.error?.message ?? prod.error?.message ?? cli.error?.message ?? bal.error?.message ?? null;
      const rows = ((mon.data as Record<string, unknown>[] | null) ?? []).map(toMonthRow);
      const all = fillMonths(rows, monthsBetween(from, to), companyId);
      const firstMonth = firstActiveMonth(all);
      const b = (bal.data as Record<string, unknown>[] | null)?.[0];
      setState({
        key: `${from}|${to}`,
        error,
        data: comp.data
          ? {
              company: { name: (comp.data.name as string) ?? "", nit: (comp.data.nit as string) ?? "" },
              from,
              to,
              months: firstMonth ? all.filter((m) => m.month >= firstMonth) : [],
              prev: ((prev.data as Record<string, unknown>[] | null) ?? []).map(toMonthRow),
              products: ((prod.data as Record<string, unknown>[] | null) ?? []).map(toProductRow),
              clients: ((cli.data as Record<string, unknown>[] | null) ?? []).map(toClientRow),
              balance: b ? { assets: Number(b.assets), liabilities: Number(b.liabilities), equity: Number(b.equity) } : null,
              openMonth: openMonthOf(today, (comp.data.closed_through as string | null) ?? null),
              firstMonth,
              role: (mem.data?.role as string | undefined) ?? null,
            }
          : null,
      });
    })();
    return () => {
      active = false;
    };
  }, [companyId, from, to, today]);

  return { data: state?.data ?? null, error: state?.error ?? null, loading: state?.key !== key, today };
}

// Un solo libro de Excel para las tres pestañas: mes a mes, por producto y por cliente
export function exportRentabilidad(d: ProfitData): ExcelSpec {
  const r1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
  const periodo = rangeLabel({ from: d.from, to: d.to });
  const mes: Cell[][] = [
    ["Mes", "Ventas", "Costo de ventas", "Utilidad bruta", "Margen bruto (%)", "Gastos de administración", "Gastos de ventas", "Utilidad operacional", "Otros ingresos", "Otros gastos", "Impuesto de renta", "Utilidad neta", "Margen neto (%)"],
  ];
  const row = (label: string, p: ReturnType<typeof pl>): Cell[] => [
    label,
    p.sales,
    p.cost,
    p.gross,
    r1(p.grossMargin),
    p.admin,
    p.selling,
    p.operating,
    p.otherIncome,
    p.otherExpenses,
    p.incomeTax,
    p.net,
    r1(p.netMargin),
  ];
  d.months.forEach((m) => mes.push(row(`${monthLong(m.month)} ${m.month.slice(0, 4)}${m.month === d.openMonth ? " (en curso)" : ""}`, pl([m]))));
  mes.push(row("Total", pl(d.months)));
  const prod: Cell[][] = [["Producto", "Código", "Tipo", "Vendidas", "Ventas", "Costo de ventas", "Utilidad bruta", "Margen (%)"]];
  d.products.forEach((p) => prod.push([p.name, p.code ?? "", p.kind === "servicio" ? "Servicio" : "Producto", p.quantity, p.sales, p.cost, p.sales - p.cost, r1(productMargin(p))]));
  const cli: Cell[][] = [["Cliente", "Facturas", "Ventas", "Costo de ventas", "Utilidad bruta", "Margen (%)", "Por cobrar hoy"]];
  d.clients.forEach((c) => cli.push([c.name, c.invoices, c.sales, c.cost, c.sales - c.cost, r1(c.sales > 0 ? ((c.sales - c.cost) / c.sales) * 100 : null), c.receivable]));
  return {
    module: "rentabilidad",
    title: "Rentabilidad",
    range: periodo,
    meta: { desde: d.from, hasta: d.to },
    sheets: [
      { name: "Mes a mes", title: `Rentabilidad mes a mes · ${periodo}`, rows: mes, bold: [mes.length - 1] },
      { name: "Por producto", title: `Rentabilidad por producto · ${periodo}`, rows: prod },
      { name: "Por cliente", title: `Rentabilidad por cliente · ${periodo}`, rows: cli },
    ],
  };
}
