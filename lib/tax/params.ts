// Parámetros tributarios con fechas de vigencia (UVT, salario mínimo, auxilio de transporte,
// bases y tarifas de retención, topes de renta). Los valores viven en la base (tabla
// tax_parameters, migración 0027) y los aprueba un administrador de SimplyCount; este módulo solo
// los interpreta.
//
// Regla de oro: ningún cálculo usa el valor de otro año. Si falta un valor en la fecha del
// documento, se informa qué falta (missingMessage) y el cálculo se detiene.

export type TaxKey =
  | "uvt"
  | "smmlv"
  | "aux_transporte"
  | "ret_compras_base_uvt"
  | "ret_compras_tarifa"
  | "ret_servicios_base_uvt"
  | "ret_servicios_tarifa"
  | "ret_honorarios_base_uvt"
  | "ret_honorarios_tarifa"
  | "ret_arrendamientos_base_uvt"
  | "ret_arrendamientos_tarifa"
  | "renta_tope_ingresos_uvt"
  | "renta_tope_patrimonio_uvt"
  | "renta_tope_tarjeta_uvt"
  | "renta_tope_compras_uvt"
  | "renta_tope_consignaciones_uvt";

export type TaxUnit = "pesos" | "uvt" | "pct";
export type TaxGroup = "Valores del año" | "Retención en la fuente" | "Renta de personas naturales";

export const TAX_PARAMS: Record<TaxKey, { name: string; article: string; unit: TaxUnit; yearly: boolean; group: TaxGroup }> = {
  uvt: { name: "UVT", article: "la UVT", unit: "pesos", yearly: true, group: "Valores del año" },
  smmlv: { name: "Salario mínimo", article: "el salario mínimo", unit: "pesos", yearly: true, group: "Valores del año" },
  aux_transporte: { name: "Auxilio de transporte", article: "el auxilio de transporte", unit: "pesos", yearly: true, group: "Valores del año" },
  ret_compras_base_uvt: { name: "Retención por compras · base", article: "la base de retención por compras", unit: "uvt", yearly: false, group: "Retención en la fuente" },
  ret_compras_tarifa: { name: "Retención por compras · tarifa", article: "la tarifa de retención por compras", unit: "pct", yearly: false, group: "Retención en la fuente" },
  ret_servicios_base_uvt: { name: "Retención por servicios · base", article: "la base de retención por servicios", unit: "uvt", yearly: false, group: "Retención en la fuente" },
  ret_servicios_tarifa: { name: "Retención por servicios · tarifa", article: "la tarifa de retención por servicios", unit: "pct", yearly: false, group: "Retención en la fuente" },
  ret_honorarios_base_uvt: { name: "Retención por honorarios · base", article: "la base de retención por honorarios", unit: "uvt", yearly: false, group: "Retención en la fuente" },
  ret_honorarios_tarifa: { name: "Retención por honorarios · tarifa", article: "la tarifa de retención por honorarios", unit: "pct", yearly: false, group: "Retención en la fuente" },
  ret_arrendamientos_base_uvt: { name: "Retención por arrendamientos · base", article: "la base de retención por arrendamientos", unit: "uvt", yearly: false, group: "Retención en la fuente" },
  ret_arrendamientos_tarifa: { name: "Retención por arrendamientos · tarifa", article: "la tarifa de retención por arrendamientos", unit: "pct", yearly: false, group: "Retención en la fuente" },
  renta_tope_ingresos_uvt: { name: "Tope de ingresos para declarar renta", article: "el tope de ingresos para declarar renta", unit: "uvt", yearly: false, group: "Renta de personas naturales" },
  renta_tope_patrimonio_uvt: { name: "Tope de patrimonio para declarar renta", article: "el tope de patrimonio para declarar renta", unit: "uvt", yearly: false, group: "Renta de personas naturales" },
  renta_tope_tarjeta_uvt: {
    name: "Tope de consumos con tarjeta de crédito",
    article: "el tope de consumos con tarjeta de crédito para declarar renta",
    unit: "uvt",
    yearly: false,
    group: "Renta de personas naturales",
  },
  renta_tope_compras_uvt: {
    name: "Tope de compras y consumos",
    article: "el tope de compras y consumos para declarar renta",
    unit: "uvt",
    yearly: false,
    group: "Renta de personas naturales",
  },
  renta_tope_consignaciones_uvt: {
    name: "Tope de consignaciones e inversiones",
    article: "el tope de consignaciones e inversiones para declarar renta",
    unit: "uvt",
    yearly: false,
    group: "Renta de personas naturales",
  },
};

export const TAX_KEYS = Object.keys(TAX_PARAMS) as TaxKey[];
// Los que se fijan cada año: si falta el del año, no se liquida la nómina ni se calcula retención
export const YEARLY_KEYS: TaxKey[] = ["uvt", "smmlv", "aux_transporte"];

export type TaxRow = { key: TaxKey; validFrom: string; validTo: string | null; value: number };
export type TaxTable = readonly TaxRow[];

// Filas tal como llegan de la base. Solo las vigentes entran en los cálculos.
export type TaxRowInput = { key: string; valid_from: string; valid_to: string | null; value: number | string; status?: string };

export function toTaxTable(rows: readonly TaxRowInput[]): TaxTable {
  return rows
    .filter((r) => (r.status ?? "vigente") === "vigente" && r.key in TAX_PARAMS)
    .map((r) => ({ key: r.key as TaxKey, validFrom: r.valid_from, validTo: r.valid_to, value: Number(r.value) }))
    .filter((r) => Number.isFinite(r.value))
    .sort((a, b) => (a.key === b.key ? a.validFrom.localeCompare(b.validFrom) : a.key.localeCompare(b.key)));
}

// Fila vigente en una fecha (AAAA-MM-DD). La fecha final es exclusiva.
export function rowOn(table: TaxTable, key: TaxKey, date: string): TaxRow | null {
  let found: TaxRow | null = null;
  for (const r of table) {
    if (r.key === key && r.validFrom <= date && (r.validTo === null || date < r.validTo)) {
      if (!found || r.validFrom > found.validFrom) found = r;
    }
  }
  return found;
}

export function valueOn(table: TaxTable, key: TaxKey, date: string): number | null {
  return rowOn(table, key, date)?.value ?? null;
}

export function missingOn(table: TaxTable, keys: readonly TaxKey[], date: string): TaxKey[] {
  return keys.filter((k) => valueOn(table, k, date) === null);
}

// «a», «a y b», «a, b y c»
export function joinEs(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

// Mismo texto que la base (tax_require), para que la app y la base digan lo mismo
export function missingMessage(keys: readonly TaxKey[], year: number): string {
  const labels = keys.map((k) => TAX_PARAMS[k].article);
  return `${keys.length === 1 ? "Falta" : "Faltan"} ${joinEs(labels)} de ${year} en SimplyCount. No calculamos con valores de otro año; te avisamos cuando quede cargado.`;
}

// Retención en la fuente ---------------------------------------------------------------------------

export type WithholdingConcept = "compras" | "servicios" | "honorarios" | "arrendamientos";
export type WithholdingRule = { rateMil: number; baseUvt: number };
export type WithholdingRules = Record<WithholdingConcept, WithholdingRule>;
// Lo que necesitan las facturas para calcular retenciones: la UVT y la regla de cada concepto
export type RetentionParams = { uvt: number; rules: WithholdingRules };

const CONCEPTS: WithholdingConcept[] = ["compras", "servicios", "honorarios", "arrendamientos"];
export const RETENTION_KEYS: TaxKey[] = [
  "uvt",
  ...CONCEPTS.flatMap((c) => [`ret_${c}_base_uvt` as TaxKey, `ret_${c}_tarifa` as TaxKey]),
];

// Mientras cargan los parámetros: todo en cero (no se guarda nada con estos valores)
export const NO_TAX: RetentionParams = {
  uvt: 0,
  rules: {
    compras: { rateMil: 0, baseUvt: 0 },
    servicios: { rateMil: 0, baseUvt: 0 },
    honorarios: { rateMil: 0, baseUvt: 0 },
    arrendamientos: { rateMil: 0, baseUvt: 0 },
  },
};

// Reglas vigentes en la fecha de la factura. Si falta alguna, `missing` lo dice y los valores que
// faltan quedan en cero: sirven para mostrar la factura, nunca para guardarla con retención.
export function retentionOn(table: TaxTable, date: string): { tax: RetentionParams; missing: TaxKey[]; year: number } {
  const v = (k: TaxKey) => valueOn(table, k, date) ?? 0;
  const rule = (c: WithholdingConcept): WithholdingRule => ({
    rateMil: Math.round(v(`ret_${c}_tarifa` as TaxKey) * 10),
    baseUvt: v(`ret_${c}_base_uvt` as TaxKey),
  });
  return {
    tax: { uvt: v("uvt"), rules: { compras: rule("compras"), servicios: rule("servicios"), honorarios: rule("honorarios"), arrendamientos: rule("arrendamientos") } },
    missing: missingOn(table, RETENTION_KEYS, date),
    year: Number(date.slice(0, 4)),
  };
}

// «2,5 %»
export function ratePct(rule: WithholdingRule): string {
  return `${(rule.rateMil / 10).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
}

// Presentación ---------------------------------------------------------------------------------------

const pesos = (n: number) => `$ ${Math.round(n).toLocaleString("es-CO")}`;

export function formatTaxValue(key: TaxKey, value: number): string {
  const unit = TAX_PARAMS[key].unit;
  if (unit === "pesos") return pesos(value);
  if (unit === "pct") return `${value.toLocaleString("es-CO", { maximumFractionDigits: 3 })} %`;
  return `${value.toLocaleString("es-CO", { maximumFractionDigits: 2 })} UVT`;
}

// Valores del año que cambiaron hace poco (para el aviso del inicio): el vigente empezó dentro de
// los últimos `days` días y hay un valor anterior con el que compararlo.
export function recentChanges(table: TaxTable, today: string, days = 31): { key: TaxKey; value: number; previous: number; since: string }[] {
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() - days);
  const from = limit.toISOString().slice(0, 10);
  const out: { key: TaxKey; value: number; previous: number; since: string }[] = [];
  for (const key of YEARLY_KEYS) {
    const cur = rowOn(table, key, today);
    if (!cur || cur.validFrom < from) continue;
    const prevDay = new Date(`${cur.validFrom}T00:00:00Z`);
    prevDay.setUTCDate(prevDay.getUTCDate() - 1);
    const prev = rowOn(table, key, prevDay.toISOString().slice(0, 10));
    if (prev) out.push({ key, value: cur.value, previous: prev.value, since: cur.validFrom });
  }
  return out;
}
