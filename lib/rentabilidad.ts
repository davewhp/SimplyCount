// Rentabilidad: estado de resultados por mes, márgenes, «de cada $ 100», punto de equilibrio y avisos en
// palabras sencillas. Los datos salen de profitability_months, _products y _clients (migración 0023).
// Los avisos son reglas fijas (sin IA): pérdidas del mes y su causa, márgenes bajos, concentración de
// clientes, el mes en curso y la provisión de renta.
import type { IconName } from "@/components/icons";

export type MonthRow = {
  company_id: string;
  month: string; // AAAA-MM
  sales: number;
  other_income: number;
  cost: number;
  admin: number;
  selling: number;
  other_expenses: number;
  income_tax: number;
  depreciation: number;
  impairment: number;
};

export type ProductRow = { product_id: string | null; name: string; code: string | null; kind: string; quantity: number; sales: number; cost: number; invoices: number };
export type ClientRow = { tercero_id: string; name: string; invoices: number; sales: number; cost: number; receivable: number };

const NUM = ["sales", "other_income", "cost", "admin", "selling", "other_expenses", "income_tax", "depreciation", "impairment"] as const;

export function toMonthRow(r: Record<string, unknown>): MonthRow {
  const out = { company_id: String(r.company_id), month: String(r.month) } as MonthRow;
  for (const k of NUM) out[k] = Number(r[k] ?? 0);
  return out;
}

export function toProductRow(r: Record<string, unknown>): ProductRow {
  return {
    product_id: (r.product_id as string | null) ?? null,
    name: String(r.name ?? ""),
    code: (r.code as string | null) ?? null,
    kind: String(r.kind ?? "producto"),
    quantity: Number(r.quantity ?? 0),
    sales: Number(r.sales ?? 0),
    cost: Number(r.cost ?? 0),
    invoices: Number(r.invoices ?? 0),
  };
}

export function toClientRow(r: Record<string, unknown>): ClientRow {
  return {
    tercero_id: String(r.tercero_id),
    name: String(r.name ?? ""),
    invoices: Number(r.invoices ?? 0),
    sales: Number(r.sales ?? 0),
    cost: Number(r.cost ?? 0),
    receivable: Number(r.receivable ?? 0),
  };
}

export type PL = {
  sales: number;
  otherIncome: number;
  cost: number;
  admin: number;
  selling: number;
  otherExpenses: number;
  incomeTax: number;
  depreciation: number;
  impairment: number;
  gross: number;
  expenses: number; // administración + ventas
  operating: number;
  beforeTax: number;
  net: number;
  ebitda: number;
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  ebitdaMargin: number | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Margen en porcentaje; null si no hubo ventas. */
export function marginOf(part: number, sales: number): number | null {
  return sales > 0 ? (part / sales) * 100 : null;
}

export function pl(rows: MonthRow[]): PL {
  const s = (k: (typeof NUM)[number]) => r2(rows.reduce((a, r) => a + r[k], 0));
  const sales = s("sales");
  const cost = s("cost");
  const admin = s("admin");
  const selling = s("selling");
  const otherIncome = s("other_income");
  const otherExpenses = s("other_expenses");
  const incomeTax = s("income_tax");
  const depreciation = s("depreciation");
  const impairment = s("impairment");
  const gross = r2(sales - cost);
  const expenses = r2(admin + selling);
  const operating = r2(gross - expenses);
  const beforeTax = r2(operating + otherIncome - otherExpenses);
  const net = r2(beforeTax - incomeTax);
  const ebitda = r2(operating + depreciation);
  return {
    sales,
    otherIncome,
    cost,
    admin,
    selling,
    otherExpenses,
    incomeTax,
    depreciation,
    impairment,
    gross,
    expenses,
    operating,
    beforeTax,
    net,
    ebitda,
    grossMargin: marginOf(gross, sales),
    operatingMargin: marginOf(operating, sales),
    netMargin: marginOf(net, sales),
    ebitdaMargin: marginOf(ebitda, sales),
  };
}

// ---------------------------------------------------------------- Periodos
export type PeriodKey = "mes" | "3m" | "anio" | "12m";
export const PERIODS: { key: PeriodKey; label: string; short: string }[] = [
  { key: "mes", label: "Este mes", short: "Mes" },
  { key: "3m", label: "Últimos 3 meses", short: "3 meses" },
  { key: "anio", label: "Este año", short: "Año" },
  { key: "12m", label: "Últimos 12 meses", short: "12 meses" },
];

export const MONTH_LONG = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const MONTH_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export const monthLong = (m: string) => MONTH_LONG[Number(m.slice(5, 7)) - 1];
export const monthShort = (m: string) => MONTH_SHORT[Number(m.slice(5, 7)) - 1];

function shiftMonth(ym: string, delta: number) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + delta;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/** Desde y hasta (hoy) del periodo, y los meses que cubre. */
export function periodRange(key: PeriodKey, today: string): { from: string; to: string; months: string[] } {
  const cur = today.slice(0, 7);
  const first = key === "mes" ? cur : key === "3m" ? shiftMonth(cur, -2) : key === "12m" ? shiftMonth(cur, -11) : `${cur.slice(0, 4)}-01`;
  const from = `${first}-01`;
  return { from, to: today, months: monthsBetween(from, today) };
}

/** Una fila por mes del periodo (en cero si no hubo movimiento), para una empresa. */
export function fillMonths(rows: MonthRow[], months: string[], companyId: string): MonthRow[] {
  const by = new Map(rows.filter((r) => r.company_id === companyId).map((r) => [r.month, r]));
  return months.map(
    (m) =>
      by.get(m) ?? { company_id: companyId, month: m, sales: 0, other_income: 0, cost: 0, admin: 0, selling: 0, other_expenses: 0, income_tax: 0, depreciation: 0, impairment: 0 },
  );
}

/** El mes de hoy está en curso si todavía no se ha cerrado (Cierre de mes). */
export function openMonthOf(today: string, closedThrough: string | null): string | null {
  const cur = today.slice(0, 7);
  return closedThrough && closedThrough.slice(0, 7) >= cur ? null : cur;
}

/** Desde qué mes hay datos: el primero con movimiento en el estado de resultados. */
export function firstActiveMonth(rows: MonthRow[]): string | null {
  const m = rows.find((r) => NUM.some((k) => r[k] !== 0));
  return m ? m.month : null;
}

// ---------------------------------------------------------------- De cada $ 100 que vendes
export type HundredRow = { key: string; label: string; short: string; start: number; end: number; value: number; tone: "sale" | "cost" | "plus" | "result" | "none" };

export function hundred(p: PL): HundredRow[] | null {
  if (!(p.sales > 0)) return null;
  const per = (n: number) => (n / p.sales) * 100;
  const c = per(p.cost);
  const g = per(p.expenses);
  const o = per(p.otherIncome - p.otherExpenses);
  const t = per(p.incomeTax);
  const n = per(p.net);
  const a1 = 100 - c;
  const a2 = a1 - g;
  const a3 = a2 + o;
  const clamp = (x: number) => Math.max(0, Math.min(100, x));
  const seg = (a: number, b: number) => ({ start: clamp(Math.min(a, b)), end: clamp(Math.max(a, b)) });
  return [
    { key: "ventas", label: "Vendiste", short: "Vendiste", ...seg(0, 100), value: 100, tone: "sale" },
    { key: "costo", label: "Costo de ventas", short: "Costo", ...seg(a1, 100), value: -c, tone: "cost" },
    { key: "gastos", label: "Gastos de administración y ventas", short: "Gastos", ...seg(a2, a1), value: -g, tone: "cost" },
    { key: "otros", label: "Otros ingresos y gastos", short: "Otros (neto)", ...seg(a2, a3), value: o, tone: o >= 0 ? "plus" : "cost" },
    { key: "renta", label: "Impuesto de renta", short: "Renta", ...seg(a3 - t, a3), value: -t, tone: t > 0 ? "cost" : "none" },
    { key: "neta", label: n >= 0 ? "Te quedan" : "Pierdes", short: n >= 0 ? "Te quedan" : "Pierdes", ...seg(0, n), value: n, tone: "result" },
  ];
}

// ---------------------------------------------------------------- Punto de equilibrio
/** Ventas del mes que cubren los gastos fijos (administración y ventas) con el margen bruto de los meses completos. */
export function breakEven(full: PL, monthsCount: number): { monthly: number; average: number; over: number } | null {
  if (monthsCount <= 0 || !(full.sales > 0) || !(full.gross > 0)) return null;
  const fixed = full.expenses / monthsCount;
  const monthly = fixed / (full.gross / full.sales);
  const average = full.sales / monthsCount;
  return { monthly, average, over: monthly > 0 ? (average / monthly - 1) * 100 : 0 };
}

// ---------------------------------------------------------------- Formatos
export function pct(x: number | null, digits = 1) {
  if (x === null || !Number.isFinite(x)) return "—";
  return `${x.toLocaleString("es-CO", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`.replace("-", "−");
}

/** Millones con una cifra decimal: $ 66,3 M */
export function millions(n: number, digits = 1) {
  const v = Math.abs(n) / 1e6;
  return `${n < 0 ? "−" : ""}$ ${v.toLocaleString("es-CO", { minimumFractionDigits: digits, maximumFractionDigits: digits })} M`;
}

/** Pesos por cada $ 100: $ 61,3 */
export function per100(n: number) {
  return `$ ${Math.abs(n).toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

// ---------------------------------------------------------------- Avisos («Lo que vemos»)
export type Insight = { key: string; tone: "coral" | "lav" | "gray" | "mint"; icon: IconName; title: string; detail: string };

const fmtMoney = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const peso = (n: number) => fmtMoney.format(Math.round(n)).replace("-", "−");

export function productMargin(p: ProductRow): number | null {
  if (p.kind === "servicio" && p.cost === 0) return null; // sin costo directo
  return marginOf(p.sales - p.cost, p.sales);
}

export function insights(args: { months: MonthRow[]; openMonth: string | null; products?: ProductRow[]; clients?: ClientRow[] }): Insight[] {
  const { months, openMonth } = args;
  const out: Insight[] = [];
  const total = pl(months);

  // 1. El último mes completo que cerró en pérdida, y si el deterioro de cartera lo explica
  const lost = [...months].reverse().find((m) => m.month !== openMonth && pl([m]).net < 0 && pl([m]).sales + pl([m]).cost + pl([m]).expenses > 0);
  if (lost) {
    const p = pl([lost]);
    const without = p.net + lost.impairment;
    const detail =
      lost.impairment > 0 && without > 0 && p.sales > 0
        ? `El deterioro de cartera del mes fue de ${peso(lost.impairment)}. Sin ese gasto, el margen de ${monthLong(lost.month).toLowerCase()} habría sido ${pct((without / p.sales) * 100)}.`
        : `Los costos y gastos del mes (${peso(p.cost + p.expenses + p.otherExpenses + p.incomeTax)}) superaron lo que vendiste (${peso(p.sales + p.otherIncome)}).`;
    out.push({ key: "perdida", tone: "coral", icon: "warn", title: `${monthLong(lost.month)} cerró en pérdida: ${peso(p.net)}`, detail });
  }

  // 2. Productos: vendidos por debajo del costo, o el de margen más bajo frente al resto
  const goods = (args.products ?? []).filter((p) => p.kind === "producto" && p.sales > 0 && p.cost > 0);
  const below = goods.filter((p) => p.sales < p.cost);
  if (below.length > 0) {
    out.push({
      key: "bajo-costo",
      tone: "coral",
      icon: "box",
      title: below.length === 1 ? `Vendiste ${below[0].name} por debajo de su costo` : `Vendiste ${below.length} productos por debajo de su costo`,
      detail: `Perdiste ${peso(below.reduce((a, p) => a + (p.cost - p.sales), 0))} en esas ventas. Revisa sus precios o los descuentos.`,
    });
  } else if (goods.length >= 2) {
    const low = goods.reduce((a, b) => ((b.sales - b.cost) / b.sales < (a.sales - a.cost) / a.sales ? b : a));
    const top = goods.reduce((a, b) => (b.sales - b.cost > a.sales - a.cost ? b : a));
    const rest = goods.filter((p) => p !== low);
    const restMargin = (rest.reduce((a, p) => a + p.sales - p.cost, 0) / rest.reduce((a, p) => a + p.sales, 0)) * 100;
    const lowMargin = ((low.sales - low.cost) / low.sales) * 100;
    if (restMargin - lowMargin >= 3) {
      out.push({
        key: "margen-bajo",
        tone: "lav",
        icon: "box",
        title: low === top ? `${low.name}: el que más deja, con el margen más bajo` : `${low.name} tiene el margen más bajo`,
        detail: `${millions(low.sales - low.cost)} de utilidad bruta con ${pct(lowMargin)} de margen; el resto de tus productos deja ${pct(restMargin)}. Revisa su precio o su costo.`,
      });
    }
  }

  // 3. Concentración de la utilidad en pocos clientes
  const clients = (args.clients ?? []).filter((c) => c.sales > 0);
  const gp = clients.reduce((a, c) => a + (c.sales - c.cost), 0);
  if (gp > 0 && clients.length >= 5) {
    const top3 = [...clients].sort((a, b) => b.sales - b.cost - (a.sales - a.cost)).slice(0, 3);
    const share = (top3.reduce((a, c) => a + c.sales - c.cost, 0) / gp) * 100;
    if (share >= 50) {
      out.push({
        key: "concentracion",
        tone: "lav",
        icon: "people",
        title: `3 clientes dejan el ${pct(share, 0)} de tu utilidad bruta`,
        detail: `${top3[0].name}, ${top3[1].name} y ${top3[2].name}. Si uno de ellos se va, se nota.`,
      });
    }
  } else if (gp > 0 && clients.length >= 2) {
    const top = [...clients].sort((a, b) => b.sales - b.cost - (a.sales - a.cost))[0];
    const share = ((top.sales - top.cost) / gp) * 100;
    if (share >= 40) {
      out.push({ key: "concentracion", tone: "lav", icon: "people", title: `${top.name} deja el ${pct(share, 0)} de tu utilidad bruta`, detail: "Depender de un solo cliente es un riesgo: si se va, se nota." });
    }
  }

  // 4. El mes en curso
  if (openMonth && months.some((m) => m.month === openMonth)) {
    out.push({
      key: "en-curso",
      tone: "gray",
      icon: "clock",
      title: `${monthLong(openMonth)} va en curso`,
      detail: "El mes no está cerrado: la utilidad puede cambiar cuando registres la nómina, las depreciaciones o el cierre.",
    });
  }

  // 5. Utilidad sin provisión de impuesto de renta
  if (total.beforeTax > 0 && total.incomeTax === 0) {
    out.push({
      key: "renta",
      tone: "gray",
      icon: "scale",
      title: "No hay provisión de impuesto de renta",
      detail: "La utilidad neta real será menor. Pídele a tu contador que registre la provisión.",
    });
  }
  return out;
}

// ---------------------------------------------------------------- Comparativo de empresas
export type CompanyStatus = "loss" | "low" | "ok" | "empty";

export function companyStatus(p: PL): { status: CompanyStatus; weight: { label: string; per100: number } | null } {
  const moved = p.sales !== 0 || p.cost !== 0 || p.expenses !== 0 || p.otherIncome !== 0 || p.otherExpenses !== 0;
  if (!moved) return { status: "empty", weight: null };
  const status: CompanyStatus = p.net < 0 ? "loss" : (p.netMargin ?? 0) < 5 ? "low" : "ok";
  const parts = [
    { label: "Costo de ventas", v: p.cost },
    { label: "Gastos de administración", v: p.admin },
    { label: "Gastos de ventas", v: p.selling },
    { label: "Otros gastos", v: p.otherExpenses },
  ].sort((a, b) => b.v - a.v);
  const weight = p.sales > 0 && parts[0].v > 0 ? { label: parts[0].label, per100: Math.round((parts[0].v / p.sales) * 100) } : null;
  return { status, weight };
}
