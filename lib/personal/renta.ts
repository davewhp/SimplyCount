// ¿Debe declarar renta la persona natural? Compara lo que registró con los cinco topes del año que
// declara (artículos 592 a 594-3 del Estatuto Tributario), calculados con la UVT de ESE año, y mira
// si es responsable de IVA. Basta con superar un tope. Es una orientación, no una asesoría.
import { money } from "@/lib/format";
import { MONTH_NAMES } from "@/lib/tax/calendar";
import { valueOn, type TaxKey, type TaxTable } from "@/lib/tax/params";

export type TopeKey = "ingresos" | "consignaciones" | "patrimonio" | "compras" | "tarjeta";
export type TopeStatus = "supera" | "cerca" | "debajo" | "falta";
export type TopeRow = {
  key: TopeKey;
  label: string;
  source: string;
  value: number | null;
  topeUvt: number;
  tope: number;
  status: TopeStatus;
  fill: number; // 0 a 1, para la barra
};

export type RentaInput = {
  year: number;
  ingresos: number;
  compras: number;
  patrimonio: number | null;
  consignaciones: number | null;
  tarjeta: number | null;
  ivaResponsible: boolean | null;
};

export type RentaResult =
  | { ok: false; year: number; missing: TaxKey[] }
  | { ok: true; year: number; uvt: number; rows: TopeRow[]; must: boolean; reasons: string[]; pending: TopeKey[] };

type TopeDef = { key: TopeKey; param: TaxKey; label: string; source: string; subject: string; plural: boolean; inclusive: boolean };

// Ingresos: obliga si son iguales o superiores al tope. Los demás: si lo superan.
const TOPES: TopeDef[] = [
  { key: "ingresos", param: "renta_tope_ingresos_uvt", label: "Ingresos brutos del año", source: "de tus registros", subject: "Tus ingresos del año", plural: true, inclusive: true },
  {
    key: "consignaciones",
    param: "renta_tope_consignaciones_uvt",
    label: "Consignaciones, depósitos e inversiones",
    source: "lo indicaste tú",
    subject: "Tus consignaciones, depósitos e inversiones",
    plural: true,
    inclusive: false,
  },
  { key: "patrimonio", param: "renta_tope_patrimonio_uvt", label: "Patrimonio bruto al 31 de diciembre", source: "lo indicaste tú", subject: "Tu patrimonio bruto", plural: false, inclusive: false },
  { key: "compras", param: "renta_tope_compras_uvt", label: "Compras y consumos", source: "de tus facturas", subject: "Tus compras y consumos", plural: true, inclusive: false },
  { key: "tarjeta", param: "renta_tope_tarjeta_uvt", label: "Consumos con tarjeta de crédito", source: "lo indicaste tú", subject: "Tus consumos con tarjeta de crédito", plural: true, inclusive: false },
];

// «Cerca del tope» desde el 80 %; en la barra, el tope queda al 80 % del ancho
export const NEAR = 0.8;
export const MARK = 0.8;

export const TOPE_LABELS: Record<TopeKey, string> = Object.fromEntries(TOPES.map((t) => [t.key, t.label])) as Record<TopeKey, string>;

function valueFor(key: TopeKey, input: RentaInput): number | null {
  switch (key) {
    case "ingresos":
      return input.ingresos;
    case "compras":
      return input.compras;
    case "patrimonio":
      return input.patrimonio;
    case "consignaciones":
      return input.consignaciones;
    case "tarjeta":
      return input.tarjeta;
  }
}

const uvtText = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });

export function rentaCheck(input: RentaInput, table: TaxTable): RentaResult {
  // Los topes del año gravable se calculan con la UVT de ese año
  const date = `${input.year}-12-31`;
  const uvt = valueOn(table, "uvt", date);
  const missing: TaxKey[] = [];
  if (uvt === null) missing.push("uvt");
  const counts = TOPES.map((t) => {
    const c = valueOn(table, t.param, date);
    if (c === null) missing.push(t.param);
    return c;
  });
  if (uvt === null || missing.length > 0) return { ok: false, year: input.year, missing };

  const rows: TopeRow[] = [];
  const reasons: string[] = [];
  TOPES.forEach((t, i) => {
    const topeUvt = counts[i] as number;
    const tope = Math.round(topeUvt * uvt);
    const value = valueFor(t.key, input);
    let status: TopeStatus;
    if (value === null) status = "falta";
    else if (t.inclusive ? value >= tope : value > tope) status = "supera";
    else if (value >= NEAR * tope) status = "cerca";
    else status = "debajo";
    rows.push({ key: t.key, label: t.label, source: t.source, value, topeUvt, tope, status, fill: value === null ? 0 : Math.min(1, Math.max(0, value / (tope / MARK))) });
    if (status === "supera" && value !== null) {
      const verb = value === tope ? (t.plural ? "llegan al" : "llega al") : t.plural ? "superan el" : "supera el";
      reasons.push(`${t.subject}, ${money(value)}, ${verb} tope de ${uvtText(topeUvt)} UVT (${money(tope)}).`);
    }
  });
  if (input.ivaResponsible === true) reasons.push("Eres responsable de IVA: debes declarar renta aunque no llegues a los topes.");
  const pending = rows.filter((r) => r.status === "falta").map((r) => r.key);
  return { ok: true, year: input.year, uvt, rows, must: reasons.length > 0, reasons, pending };
}

// Año que toca revisar: hasta octubre, el anterior (se declara entre agosto y octubre); después, el que corre
export function rentaYear(today: string): number {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return m <= 10 ? y - 1 : y;
}

// Plazos ya publicados para personas naturales: año gravable → primer y último día
export const RENTA_PLAZOS: Record<number, [string, string]> = {
  2025: ["2026-08-12", "2026-10-26"],
};

const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} de ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]}`;

export function whenToFile(year: number, today: string): string {
  const known = RENTA_PLAZOS[year];
  if (known) {
    const [from, to] = known;
    if (today > to) {
      return `Los plazos fueron del ${dayMonth(from)} al ${dayMonth(to)} de ${to.slice(0, 4)}. Si debías declarar y no lo hiciste, habla con tu contador: presentarla tarde tiene sanción.`;
    }
    return `Entre el ${dayMonth(from)} y el ${dayMonth(to)} de ${from.slice(0, 4)}, el día que corresponde a los dos últimos dígitos de tu NIT.`;
  }
  const prev = Object.keys(RENTA_PLAZOS)
    .map(Number)
    .filter((y) => y < year)
    .sort((a, b) => b - a)[0];
  const ref = prev ? ` En ${prev + 1} los plazos fueron del ${dayMonth(RENTA_PLAZOS[prev][0])} al ${dayMonth(RENTA_PLAZOS[prev][1])}.` : "";
  return `En ${year + 1}, el día que corresponde a los dos últimos dígitos de tu NIT.${ref}`;
}

// Totales del año ------------------------------------------------------------------------------------

export type IncomeLike = { year: number; amount: number | string };
export type InvoiceLike = { kind: string; doc_type: string; issue_date: string; subtotal: number | string; total: number | string };

// Lo que cuenta de cada factura: el ingreso sin IVA; la compra con todo lo pagado. Las notas crédito restan.
export function invoiceAmount(inv: InvoiceLike): number {
  const sign = inv.doc_type === "nota_credito" ? -1 : 1;
  return sign * Number(inv.kind === "ingreso" ? inv.subtotal : inv.total);
}

export function yearTotals(incomes: readonly IncomeLike[], invoices: readonly InvoiceLike[], year: number) {
  const y = String(year);
  const sinFactura = incomes.filter((i) => i.year === year).reduce((s, i) => s + Number(i.amount), 0);
  const ofYear = invoices.filter((i) => i.issue_date.slice(0, 4) === y);
  const facturado = Math.max(0, ofYear.filter((i) => i.kind === "ingreso").reduce((s, i) => s + invoiceAmount(i), 0));
  const compras = Math.max(0, ofYear.filter((i) => i.kind === "compra").reduce((s, i) => s + invoiceAmount(i), 0));
  return {
    sinFactura,
    facturado,
    ingresos: sinFactura + facturado,
    compras,
    facturas: ofYear.filter((i) => i.kind !== "descartada").length,
    porRevisar: ofYear.filter((i) => i.kind === "revisar").length,
  };
}
