// Cálculos de las facturas de proveedor (compras y gastos). La base de datos vuelve a calcular
// todo al guardar con las mismas reglas de redondeo (save_purchase_invoice).
import { lineAmounts, vatRate, type EntryRow, type VatCode } from "@/lib/ventas/calc";

export type PurchaseLineType = "inventario" | "gasto";
export type PurchaseWithholding = "compras" | "servicios" | "honorarios" | "arrendamientos" | "ninguna";

// Retención en la fuente que TÚ practicas al proveedor (Decreto 572 de 2025, vigente desde el
// 1 de julio de 2026): compras 2,5 % desde 10 UVT, servicios 4 % desde 2 UVT, honorarios 11 % sin
// base y arrendamiento de inmuebles 3,5 % desde 10 UVT.
export const PURCHASE_WITHHOLDING: Record<Exclude<PurchaseWithholding, "ninguna">, { label: string; rateMil: number; baseUvt: number; account: string }> = {
  compras: { label: "Compras 2,5 %", rateMil: 25, baseUvt: 10, account: "236540" },
  servicios: { label: "Servicios 4 %", rateMil: 40, baseUvt: 2, account: "236525" },
  honorarios: { label: "Honorarios 11 %", rateMil: 110, baseUvt: 0, account: "236515" },
  arrendamientos: { label: "Arrendamientos 3,5 %", rateMil: 35, baseUvt: 10, account: "236530" },
};
export const PURCHASE_WITHHOLDING_OPTIONS: { code: PurchaseWithholding; label: string }[] = [
  { code: "compras", label: "Compras · 2,5 %" },
  { code: "servicios", label: "Servicios · 4 %" },
  { code: "honorarios", label: "Honorarios · 11 %" },
  { code: "arrendamientos", label: "Arrendamientos · 3,5 %" },
  { code: "ninguna", label: "Sin retención" },
];
export const PURCHASE_RETE_IVA_PCT = 15;

// En qué se fue el gasto: nombres sencillos con su cuenta del PUC
export type ExpenseCategory = { code: string; name: string; group: string; withholding: PurchaseWithholding };
export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  { code: "512010", name: "Arriendo del local u oficina", group: "Arriendo y servicios", withholding: "arrendamientos" },
  { code: "513530", name: "Energía", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513525", name: "Agua y alcantarillado", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513535", name: "Teléfono e internet", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513505", name: "Aseo y vigilancia", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513550", name: "Transporte, fletes y acarreos", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513520", name: "Software y servicios en la nube", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "513595", name: "Otros servicios", group: "Arriendo y servicios", withholding: "servicios" },
  { code: "511030", name: "Contador o asesoría financiera", group: "Honorarios", withholding: "honorarios" },
  { code: "511025", name: "Abogado o asesoría jurídica", group: "Honorarios", withholding: "honorarios" },
  { code: "511095", name: "Otros honorarios", group: "Honorarios", withholding: "honorarios" },
  { code: "5145", name: "Mantenimiento y reparaciones", group: "Otros gastos", withholding: "servicios" },
  { code: "5130", name: "Seguros", group: "Otros gastos", withholding: "ninguna" },
  { code: "523560", name: "Publicidad y promoción", group: "Otros gastos", withholding: "servicios" },
  { code: "519530", name: "Útiles, papelería y fotocopias", group: "Otros gastos", withholding: "compras" },
  { code: "519525", name: "Elementos de aseo y cafetería", group: "Otros gastos", withholding: "compras" },
  { code: "519545", name: "Taxis y buses", group: "Otros gastos", withholding: "ninguna" },
  { code: "5155", name: "Gastos de viaje", group: "Otros gastos", withholding: "ninguna" },
  { code: "530505", name: "Gastos bancarios", group: "Otros gastos", withholding: "ninguna" },
  { code: "519595", name: "Otros gastos", group: "Otros gastos", withholding: "ninguna" },
  { code: "6205", name: "Mercancía sin control de inventario", group: "Mercancía y activos", withholding: "compras" },
  { code: "152805", name: "Equipo de cómputo (activo)", group: "Mercancía y activos", withholding: "compras" },
  { code: "152405", name: "Muebles y equipo de oficina (activo)", group: "Mercancía y activos", withholding: "compras" },
];
export const expenseName = (code: string) => EXPENSE_CATEGORIES.find((c) => c.code === code)?.name ?? `Cuenta ${code}`;
export const validAccount = (code: string) => /^[1567]\d{3}(\d{2}){0,2}$/.test(code) && !code.startsWith("14");

export type PurchaseLineInput = {
  lineType: PurchaseLineType;
  productId: string | null;
  accountCode: string;
  accountName: string;
  description: string;
  withholding: PurchaseWithholding;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  vat: VatCode;
};

export type PurchaseRetChoice = { goods: boolean; services: boolean; fees: boolean; rent: boolean; vat: boolean; ica: boolean; icaRate: number };
export const NO_PURCHASE_RET: PurchaseRetChoice = { goods: false, services: false, fees: false, rent: false, vat: false, ica: false, icaRate: 0 };

export type PurchaseCalc = {
  lines: (PurchaseLineInput & { gross: number; discount: number; base: number; vatAmount: number; total: number; cost: number })[];
  subtotal: number;
  discount: number;
  base: number;
  vat: number;
  total: number;
  bases: { goods: number; services: number; fees: number; rent: number };
  thresholds: { goods: number; services: number; fees: number; rent: number };
  ret: { goods: number; services: number; fees: number; rent: number; vat: number; ica: number; total: number };
  net: number;
  stock: number; // lo que entra al inventario
  expenses: { account: string; name: string; amount: number }[];
  vatDeductible: boolean;
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function purchaseThresholds(uvt: number) {
  return {
    goods: PURCHASE_WITHHOLDING.compras.baseUvt * uvt,
    services: PURCHASE_WITHHOLDING.servicios.baseUvt * uvt,
    fees: PURCHASE_WITHHOLDING.honorarios.baseUvt * uvt,
    rent: PURCHASE_WITHHOLDING.arrendamientos.baseUvt * uvt,
  };
}

export function calculatePurchase(input: PurchaseLineInput[], choice: PurchaseRetChoice, uvt: number, vatDeductible = true): PurchaseCalc {
  const lines = input.map((l) => {
    const a = lineAmounts(l);
    return { ...l, ...a, cost: a.base + (vatDeductible ? 0 : a.vatAmount) };
  });
  const baseOf = (w: PurchaseWithholding) => sum(lines.filter((l) => l.withholding === w).map((l) => l.base));
  const bases = { goods: baseOf("compras"), services: baseOf("servicios"), fees: baseOf("honorarios"), rent: baseOf("arrendamientos") };
  const thresholds = purchaseThresholds(uvt);
  const base = sum(lines.map((l) => l.base));
  const vat = sum(lines.map((l) => l.vatAmount));
  const pick = (on: boolean, b: number, min: number, rateMil: number) => (on && b > 0 && b >= min ? Math.round((b * rateMil) / 1000) : 0);
  const icaX = Math.round(Math.max(0, choice.icaRate || 0) * 1000);
  const ret = {
    goods: pick(choice.goods, bases.goods, thresholds.goods, PURCHASE_WITHHOLDING.compras.rateMil),
    services: pick(choice.services, bases.services, thresholds.services, PURCHASE_WITHHOLDING.servicios.rateMil),
    fees: pick(choice.fees, bases.fees, thresholds.fees, PURCHASE_WITHHOLDING.honorarios.rateMil),
    rent: pick(choice.rent, bases.rent, thresholds.rent, PURCHASE_WITHHOLDING.arrendamientos.rateMil),
    vat: choice.vat ? Math.round((vat * PURCHASE_RETE_IVA_PCT) / 100) : 0,
    ica: choice.ica ? Math.round((base * icaX) / 1_000_000) : 0,
    total: 0,
  };
  ret.total = ret.goods + ret.services + ret.fees + ret.rent + ret.vat + ret.ica;
  const byAccount = new Map<string, { name: string; amount: number }>();
  for (const l of lines.filter((x) => x.lineType === "gasto")) {
    const cur = byAccount.get(l.accountCode) ?? { name: l.accountName || expenseName(l.accountCode), amount: 0 };
    cur.amount += l.cost;
    byAccount.set(l.accountCode, cur);
  }
  return {
    lines,
    subtotal: sum(lines.map((l) => l.gross)),
    discount: sum(lines.map((l) => l.discount)),
    base,
    vat,
    total: base + vat,
    bases,
    thresholds,
    ret,
    net: base + vat - ret.total,
    stock: sum(lines.filter((l) => l.lineType === "inventario").map((l) => l.cost)),
    expenses: [...byAccount.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([account, v]) => ({ account, ...v })),
    vatDeductible,
  };
}

export type SupplierTax = { responsibilities: string[]; vatResponsible: boolean } | null;
export type CompanyTax = { withholdingAgent: boolean; largeTaxpayer: boolean };

// Retenciones que normalmente le practicas a este proveedor con estas bases
export function suggestPurchaseRetentions(
  supplier: SupplierTax,
  company: CompanyTax,
  bases: PurchaseCalc["bases"],
  vat: number,
  uvt: number,
  icaRate = 0,
): PurchaseRetChoice {
  if (!supplier || !company.withholdingAgent) return { ...NO_PURCHASE_RET, icaRate };
  // Autorretenedor (O-15) o régimen simple (O-47): no se le practica retención en la fuente
  const exempt = supplier.responsibilities.some((r) => r === "O-15" || r === "O-47");
  const t = purchaseThresholds(uvt);
  return {
    goods: !exempt && bases.goods > 0 && bases.goods >= t.goods,
    services: !exempt && bases.services > 0 && bases.services >= t.services,
    fees: !exempt && bases.fees > 0,
    rent: !exempt && bases.rent > 0 && bases.rent >= t.rent,
    vat: company.largeTaxpayer && vat > 0 && !supplier.responsibilities.includes("O-13"),
    ica: false,
    icaRate,
  };
}

// El asiento que crea la base de datos al contabilizar (misma lógica que post_purchase_invoice)
export function purchaseEntry(calc: PurchaseCalc, supplierName: string): EntryRow[] {
  const payable = calc.stock > 0 ? { code: "220505", name: "Proveedores nacionales" } : { code: "233595", name: "Costos y gastos por pagar" };
  const rows: EntryRow[] = [
    { code: "1435", name: "Mercancías (inventario)", debit: calc.stock, credit: 0 },
    ...calc.expenses.map((e) => ({ code: e.account, name: e.name, debit: e.amount, credit: 0 })),
    { code: "2408", name: "IVA descontable", debit: calc.vatDeductible ? calc.vat : 0, credit: 0 },
    { code: "236540", name: "Retención en la fuente por pagar · compras", debit: 0, credit: calc.ret.goods },
    { code: "236525", name: "Retención en la fuente por pagar · servicios", debit: 0, credit: calc.ret.services },
    { code: "236515", name: "Retención en la fuente por pagar · honorarios", debit: 0, credit: calc.ret.fees },
    { code: "236530", name: "Retención en la fuente por pagar · arrendamientos", debit: 0, credit: calc.ret.rent },
    { code: "2367", name: "ReteIVA por pagar", debit: 0, credit: calc.ret.vat },
    { code: "2368", name: "ReteICA por pagar", debit: 0, credit: calc.ret.ica },
    { code: payable.code, name: `${payable.name} · ${supplierName}`, debit: 0, credit: calc.net },
  ];
  return rows.filter((r) => r.debit > 0 || r.credit > 0);
}

export const purchaseLabel = (n: number) => `FC-${String(n).padStart(4, "0")}`;
export const paymentLabel = (n: number) => `CE-${String(n).padStart(4, "0")}`;
export const vatPct = (c: VatCode) => vatRate(c);

// Estado de una factura de proveedor
export type PurchaseState = "draft" | "void" | "paid" | "due" | "partial" | "open";
export function purchaseState(p: { status: string; net_total: number; paid: number; due_date: string }, today: string): PurchaseState {
  if (p.status === "draft") return "draft";
  if (p.status === "voided") return "void";
  if (Number(p.net_total) - Number(p.paid) <= 0) return "paid";
  if (p.due_date < today) return "due";
  if (Number(p.paid) > 0) return "partial";
  return "open";
}
export const PURCHASE_STATE: Record<PurchaseState, { label: string; tag: string }> = {
  draft: { label: "Borrador", tag: "draft" },
  void: { label: "Anulada", tag: "reversed" },
  paid: { label: "Pagada", tag: "paid" },
  due: { label: "Vencida", tag: "due" },
  partial: { label: "Abono", tag: "partial" },
  open: { label: "Por pagar", tag: "open" },
};

// Periodos de impuestos
export function vatPeriods(year: number, kind: "bimestral" | "cuatrimestral") {
  const months = kind === "bimestral" ? 2 : 4;
  const out: { from: string; to: string; label: string }[] = [];
  const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  for (let m = 1; m <= 12; m += months) {
    const end = m + months - 1;
    const last = new Date(Date.UTC(year, end, 0)).getUTCDate();
    out.push({
      from: `${year}-${String(m).padStart(2, "0")}-01`,
      to: `${year}-${String(end).padStart(2, "0")}-${String(last).padStart(2, "0")}`,
      label: `${MONTHS[m - 1]} a ${MONTHS[end - 1]} ${year}`,
    });
  }
  return out;
}
export function monthPeriod(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return { from: `${y}-${String(m).padStart(2, "0")}-01`, to: `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`, label: `${MONTHS[m - 1]} ${y}` };
}
