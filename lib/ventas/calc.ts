// Facturas de venta: valores por línea, IVA, retenciones que practica el cliente, asiento,
// consecutivo y cartera por edades. Todo en pesos enteros, con redondeo a la unidad.
//
// Las cuentas de línea usan aritmética entera para que el navegador, el servidor y la base
// de datos (que recalcula cada línea) den exactamente el mismo resultado.

export type VatCode = "19" | "5" | "exento" | "excluido";
export type Withholding = "compras" | "servicios" | "honorarios" | "ninguna";
export type ProductKind = "producto" | "servicio";

export const VAT_OPTIONS: { code: VatCode; label: string }[] = [
  { code: "19", label: "19 %" },
  { code: "5", label: "5 %" },
  { code: "exento", label: "Exento (0 %)" },
  { code: "excluido", label: "Excluido" },
];
export const vatRate = (c: VatCode) => (c === "19" ? 19 : c === "5" ? 5 : 0);
export const vatLabel = (c: VatCode) => VAT_OPTIONS.find((o) => o.code === c)?.label ?? c;

// Retención en la fuente que te practica el cliente. Tarifas y bases del Decreto 572 de 2025,
// que volvió a regir el 1 de julio de 2026: compras 2,5 % desde 10 UVT, servicios 4 % desde
// 2 UVT, honorarios y comisiones 11 % sin base mínima.
export const WITHHOLDING = {
  compras: { label: "compras 2,5 %", rateMil: 25, baseUvt: 10 },
  servicios: { label: "servicios 4 %", rateMil: 40, baseUvt: 2 },
  honorarios: { label: "honorarios 11 %", rateMil: 110, baseUvt: 0 },
} as const;
export const WITHHOLDING_OPTIONS: { code: Withholding; label: string }[] = [
  { code: "compras", label: "Compras · 2,5 %" },
  { code: "servicios", label: "Servicios · 4 %" },
  { code: "honorarios", label: "Honorarios · 11 %" },
  { code: "ninguna", label: "Ninguna" },
];
export const RETE_IVA_PCT = 15; // porcentaje del IVA

// Cuentas de ingreso del PUC que se pueden asignar a un producto o servicio
export const INCOME_ACCOUNTS = [
  { code: "4135", name: "Comercio al por mayor y al por menor" },
  { code: "4155", name: "Actividades inmobiliarias, empresariales y de alquiler" },
  { code: "4120", name: "Industrias manufactureras" },
  { code: "4130", name: "Construcción" },
  { code: "4140", name: "Hoteles y restaurantes" },
  { code: "4145", name: "Transporte, almacenamiento y comunicaciones" },
  { code: "4160", name: "Enseñanza" },
  { code: "4165", name: "Servicios sociales y de salud" },
  { code: "4170", name: "Otras actividades de servicios comunitarios, sociales y personales" },
];
export const incomeAccountName = (code: string) => INCOME_ACCOUNTS.find((a) => a.code === code)?.name ?? code;

export type InvoiceLineInput = {
  productId: string | null;
  description: string;
  kind: ProductKind;
  withholding: Withholding;
  incomeAccount: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  vat: VatCode;
};
export type LineAmounts = { gross: number; discount: number; base: number; vatAmount: number; total: number };

export function lineAmounts(l: Pick<InvoiceLineInput, "quantity" | "unitPrice" | "discountPct" | "vat">): LineAmounts {
  const q4 = Math.round(Math.max(0, l.quantity || 0) * 10000);
  const price = Math.round(Math.max(0, l.unitPrice || 0));
  const gross = Math.round((q4 * price) / 10000);
  const pct100 = Math.round(Math.min(100, Math.max(0, l.discountPct || 0)) * 100);
  const discount = Math.round((gross * pct100) / 10000);
  const base = gross - discount;
  const vatAmount = Math.round((base * vatRate(l.vat)) / 100);
  return { gross, discount, base, vatAmount, total: base + vatAmount };
}

export type RetentionChoice = {
  goods: boolean;
  services: boolean;
  fees: boolean;
  vat: boolean;
  ica: boolean;
  icaRate: number; // por mil
};
export type CustomerTax = { withholdsIncome: boolean; responsibilities: string[] };

export const NO_RETENTIONS: RetentionChoice = { goods: false, services: false, fees: false, vat: false, ica: false, icaRate: 0 };

export type InvoiceCalc = {
  lines: (InvoiceLineInput & LineAmounts)[];
  subtotal: number;
  discount: number;
  base: number;
  vat: number;
  vatByRate: { rate: VatCode; base: number; vat: number }[];
  total: number;
  bases: { goods: number; services: number; fees: number };
  thresholds: { goods: number; services: number; fees: number };
  ret: { goods: number; services: number; fees: number; vat: number; ica: number; total: number };
  net: number;
  income: { account: string; base: number }[];
};

export function thresholdsFor(uvt: number) {
  return {
    goods: WITHHOLDING.compras.baseUvt * uvt,
    services: WITHHOLDING.servicios.baseUvt * uvt,
    fees: WITHHOLDING.honorarios.baseUvt * uvt,
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function calculateInvoice(input: InvoiceLineInput[], choice: RetentionChoice, uvt: number): InvoiceCalc {
  const lines = input.map((l) => ({ ...l, ...lineAmounts(l) }));
  const subtotal = sum(lines.map((l) => l.gross));
  const discount = sum(lines.map((l) => l.discount));
  const base = subtotal - discount;
  const vat = sum(lines.map((l) => l.vatAmount));
  const vatByRate = (["19", "5", "exento", "excluido"] as VatCode[])
    .map((rate) => {
      const ls = lines.filter((l) => l.vat === rate);
      return { rate, base: sum(ls.map((l) => l.base)), vat: sum(ls.map((l) => l.vatAmount)) };
    })
    .filter((r) => r.base > 0);
  const baseOf = (w: Withholding) => sum(lines.filter((l) => l.withholding === w).map((l) => l.base));
  const bases = { goods: baseOf("compras"), services: baseOf("servicios"), fees: baseOf("honorarios") };
  const thresholds = thresholdsFor(uvt);
  const pick = (on: boolean, b: number, min: number, rateMil: number) =>
    on && b > 0 && b >= min ? Math.round((b * rateMil) / 1000) : 0;
  const icaRateX = Math.round(Math.max(0, choice.icaRate || 0) * 1000);
  const ret = {
    goods: pick(choice.goods, bases.goods, thresholds.goods, WITHHOLDING.compras.rateMil),
    services: pick(choice.services, bases.services, thresholds.services, WITHHOLDING.servicios.rateMil),
    fees: pick(choice.fees, bases.fees, thresholds.fees, WITHHOLDING.honorarios.rateMil),
    vat: choice.vat ? Math.round((vat * RETE_IVA_PCT) / 100) : 0,
    ica: choice.ica ? Math.round((base * icaRateX) / 1_000_000) : 0,
    total: 0,
  };
  ret.total = ret.goods + ret.services + ret.fees + ret.vat + ret.ica;
  const byAccount = new Map<string, number>();
  for (const l of lines) byAccount.set(l.incomeAccount, (byAccount.get(l.incomeAccount) ?? 0) + l.base);
  const income = [...byAccount.entries()]
    .filter(([, b]) => b > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([account, b]) => ({ account, base: b }));
  return { lines, subtotal, discount, base, vat, vatByRate, total: base + vat, bases, thresholds, ret, net: base + vat - ret.total, income };
}

// Retenciones que normalmente te practicaría este cliente con estas bases
export function suggestRetentions(
  customer: CustomerTax | null,
  bases: InvoiceCalc["bases"],
  vat: number,
  uvt: number,
  icaRate = 0,
): RetentionChoice {
  if (!customer) return { ...NO_RETENTIONS, icaRate };
  const t = thresholdsFor(uvt);
  const w = customer.withholdsIncome;
  return {
    goods: w && bases.goods > 0 && bases.goods >= t.goods,
    services: w && bases.services > 0 && bases.services >= t.services,
    fees: w && bases.fees > 0,
    vat: vat > 0 && customer.responsibilities.some((r) => r === "O-13" || r === "O-23"),
    ica: false,
    icaRate,
  };
}

export type EntryRow = { code: string; name: string; debit: number; credit: number };

// Asiento que crea la base de datos al contabilizar (misma lógica que post_sales_invoice)
export function invoiceEntry(calc: InvoiceCalc, customerName: string): EntryRow[] {
  const rows: EntryRow[] = [
    { code: "130505", name: `Clientes nacionales · ${customerName}`, debit: calc.net, credit: 0 },
    { code: "135515", name: "Retención en la fuente que te practicaron", debit: calc.ret.goods + calc.ret.services + calc.ret.fees, credit: 0 },
    { code: "135517", name: "IVA que te retuvieron", debit: calc.ret.vat, credit: 0 },
    { code: "135518", name: "ICA que te retuvieron", debit: calc.ret.ica, credit: 0 },
    ...calc.income.map((i) => ({ code: i.account, name: incomeAccountName(i.account), debit: 0, credit: i.base })),
    { code: "2408", name: "IVA por pagar (generado en ventas)", debit: 0, credit: calc.vat },
  ];
  return rows.filter((r) => r.debit > 0 || r.credit > 0);
}

// ---------- Fechas, consecutivos y cartera ----------

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
export const daysBetween = (fromIso: string, toIso: string) => Math.round((utc(toIso) - utc(fromIso)) / 86_400_000);

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]} ${y}`;
}

// Siguiente número a partir del último: "FE 1047" → "FE 1048", "FV-0099" → "FV-0100"
export function nextInvoiceNumber(last: string | null | undefined): string {
  if (!last) return "";
  const m = last.trim().match(/^(.*?)(\d+)$/);
  if (!m) return "";
  const n = String(Number(m[2]) + 1).padStart(m[2].length, "0");
  return m[1] + n;
}

export const AGING_BUCKETS = ["Por vencer", "1 a 30 días", "31 a 60 días", "61 a 90 días", "Más de 90 días"];
export const AGING_SHORT = ["Por vencer", "1 a 30", "31 a 60", "61 a 90", "Más de 90"];

export function agingBucket(daysOverdue: number): number {
  if (daysOverdue <= 0) return 0;
  if (daysOverdue <= 30) return 1;
  if (daysOverdue <= 60) return 2;
  if (daysOverdue <= 90) return 3;
  return 4;
}

export type InvoiceState = "draft" | "void" | "written_off" | "paid" | "due" | "partial" | "open";
export const INVOICE_STATE: Record<InvoiceState, { label: string; tag: string }> = {
  draft: { label: "Borrador", tag: "draft" },
  void: { label: "Anulada", tag: "reversed" },
  written_off: { label: "Castigada", tag: "written" },
  paid: { label: "Pagada", tag: "paid" },
  due: { label: "Vencida", tag: "due" },
  partial: { label: "Abono", tag: "partial" },
  open: { label: "Por cobrar", tag: "open" },
};

export function invoiceState(
  inv: { status: string; net_total: number; paid: number; due_date: string },
  today: string,
): InvoiceState {
  if (inv.status === "draft") return "draft";
  if (inv.status === "voided") return "void";
  if (inv.status === "written_off") return "written_off";
  if (Number(inv.net_total) - Number(inv.paid) <= 0) return "paid";
  if (inv.due_date < today) return "due";
  if (Number(inv.paid) > 0) return "partial";
  return "open";
}

// Reparte un valor entre facturas, de la más antigua a la más nueva
export function allocateOldestFirst(
  invoices: { id: string; due_date: string; issue_date: string; balance: number }[],
  amount: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.max(0, Math.round(amount));
  const sorted = [...invoices].sort((a, b) => (a.due_date === b.due_date ? a.issue_date.localeCompare(b.issue_date) : a.due_date.localeCompare(b.due_date)));
  for (const inv of sorted) {
    const take = Math.min(left, Math.max(0, inv.balance));
    out[inv.id] = take;
    left -= take;
  }
  return out;
}

export const receiptLabel = (n: number) => `RC-${String(n).padStart(4, "0")}`;

// Deterioro de cartera: porcentajes por tiempo de vencida (por defecto, los de la provisión general
// que acepta la DIAN: art. 1.2.1.18.21 del Decreto 1625 de 2016)
export const IMPAIRMENT_BANDS = ["Hasta 3 meses", "De 3 a 6 meses", "De 6 a 12 meses", "Más de 12 meses"];
export const IMPAIRMENT_DEFAULT_RATES = [0, 5, 10, 15];

export function impairmentBand(daysOverdue: number): number {
  if (daysOverdue > 365) return 3;
  if (daysOverdue > 180) return 2;
  if (daysOverdue > 90) return 1;
  return 0;
}

// Motivos para castigar una factura
export const WRITE_OFF_REASONS = [
  "Cliente en liquidación o insolvencia",
  "Deuda prescrita",
  "Cobro jurídico sin resultado",
  "Cliente no localizable",
  "Acuerdo de pago incumplido",
  "Otro",
];

// Asiento del castigo de una factura (misma lógica que write_off_invoices)
export function writeOffEntry(balance: number, impairment: number, customerName: string): EntryRow[] {
  const expense = Math.max(balance - impairment, 0);
  const released = Math.max(impairment - balance, 0);
  return [
    { code: "139905", name: "Deterioro · Clientes (lo que ya tenía)", debit: impairment, credit: 0 },
    { code: "519910", name: "Deterioro de cartera · Deudores (gasto)", debit: expense, credit: 0 },
    { code: "130505", name: `Clientes nacionales${customerName ? ` · ${customerName}` : ""}`, debit: 0, credit: balance },
    { code: "425035", name: "Recuperaciones · De deterioro", debit: 0, credit: released },
  ].filter((r) => r.debit > 0 || r.credit > 0);
}

// Asiento de un cálculo de deterioro: lo que sube va al gasto, lo que baja vuelve como ingreso
// (igual que run_impairment en la base de datos: cada factura sube o baja por separado).
export function impairmentEntry(increase: number, decrease: number): EntryRow[] {
  const net = increase - decrease;
  return [
    { code: "519910", name: "Deterioro de cartera · Deudores (gasto)", debit: increase, credit: 0 },
    { code: "139905", name: "Deterioro · Clientes", debit: net < 0 ? -net : 0, credit: net > 0 ? net : 0 },
    { code: "425035", name: "Recuperaciones · De deterioro (ingreso)", debit: 0, credit: decrease },
  ].filter((r) => r.debit > 0 || r.credit > 0);
}
