// Parámetros legales de nómina en Colombia.
// Los valores que cambian cada año (salario mínimo, auxilio de transporte y UVT) vienen de los
// parámetros tributarios de la base (lib/tax/params). Aquí quedan las reglas fijadas por ley con
// fechas conocidas (jornada, recargo dominical) y las tarifas de aportes.
import { YEARLY_KEYS, missingMessage, missingOn, valueOn, type TaxKey, type TaxTable } from "../tax/params";

// Jornada máxima (horas al mes para el valor de la hora) y recargo dominical/festivo, por fecha.
// Ley 2101 de 2021 (reducción de jornada) y Ley 2466 de 2025 (recargo dominical progresivo).
export type HourRule = { from: string; monthlyHours: number; sundaySurcharge: number };

export const HOUR_RULES: HourRule[] = [
  { from: "2024-07-15", monthlyHours: 230, sundaySurcharge: 0.75 }, // 46 h semanales
  { from: "2025-07-01", monthlyHours: 230, sundaySurcharge: 0.8 }, // recargo dominical 80 %
  { from: "2025-07-15", monthlyHours: 220, sundaySurcharge: 0.8 }, // 44 h semanales
  { from: "2026-07-01", monthlyHours: 220, sundaySurcharge: 0.9 }, // recargo dominical 90 %
  { from: "2026-07-15", monthlyHours: 210, sundaySurcharge: 0.9 }, // 42 h semanales
  { from: "2027-07-01", monthlyHours: 210, sundaySurcharge: 1.0 }, // recargo dominical 100 %
];

// Tarifas de riesgos laborales (ARL) por clase de riesgo, Decreto 1772 de 1994
export const ARL_RATES: Record<number, number> = {
  1: 0.00522,
  2: 0.01044,
  3: 0.02436,
  4: 0.0435,
  5: 0.0696,
};

export const RATES = {
  healthEmployee: 0.04,
  healthEmployer: 0.085,
  pensionEmployee: 0.04,
  pensionEmployer: 0.12,
  ccf: 0.04, // caja de compensación familiar
  icbf: 0.03,
  sena: 0.02,
  integralFactor: 0.7, // el salario integral cotiza sobre el 70 %
  nonSalaryCap: 0.4, // Ley 1393 de 2010: lo no salarial que pase del 40 % cotiza
};

export type EffectiveParams = {
  year: number;
  smmlv: number; // salario mínimo mensual
  auxTransporte: number; // auxilio de transporte mensual
  uvt: number; // unidad de valor tributario
  monthlyHours: number;
  sundaySurcharge: number;
  // Valores del año que faltan en la base. Con alguno, la nómina no se liquida.
  missing: TaxKey[];
};

// Parámetros vigentes en una fecha (AAAA-MM-DD). Nunca toma los de otro año: lo que falta queda en
// cero y aparece en `missing`.
export function paramsFor(date: string, table: TaxTable): EffectiveParams {
  const rule = [...HOUR_RULES].reverse().find((r) => r.from <= date) ?? HOUR_RULES[0];
  return {
    year: Number(date.slice(0, 4)),
    smmlv: valueOn(table, "smmlv", date) ?? 0,
    auxTransporte: valueOn(table, "aux_transporte", date) ?? 0,
    uvt: valueOn(table, "uvt", date) ?? 0,
    monthlyHours: rule.monthlyHours,
    sundaySurcharge: rule.sundaySurcharge,
    missing: missingOn(table, YEARLY_KEYS, date),
  };
}

// Mensaje que detiene la liquidación, o null si están todos los valores del año
export function payrollBlock(p: EffectiveParams): string | null {
  return p.missing.length > 0 ? missingMessage(p.missing, p.year) : null;
}
