// Parámetros legales de nómina en Colombia, versionados en el código.
// Cada valor indica su fuente. Antes de un año nuevo hay que agregar sus valores aquí.

export type YearParams = {
  year: number;
  smmlv: number; // salario mínimo mensual
  auxTransporte: number; // auxilio de transporte mensual
  uvt: number; // unidad de valor tributario
};

export const YEAR_PARAMS: Record<number, YearParams> = {
  // Valores 2025; UVT por Resolución DIAN 000193 de 2024
  2025: { year: 2025, smmlv: 1_423_500, auxTransporte: 200_000, uvt: 49_799 },
  // Decretos 1469 y 1470 de 2025 (mínimo ratificado con el Decreto 0159 de 2026);
  // UVT por Resolución DIAN 000238 de 2025
  2026: { year: 2026, smmlv: 1_750_905, auxTransporte: 249_095, uvt: 52_374 },
};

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

export type EffectiveParams = YearParams & {
  monthlyHours: number;
  sundaySurcharge: number;
  // true si el año no está cargado y se usan los valores del último año conocido
  estimated: boolean;
};

// Parámetros vigentes en una fecha (AAAA-MM-DD)
export function paramsFor(date: string): EffectiveParams {
  const year = Number(date.slice(0, 4));
  const known = Object.keys(YEAR_PARAMS).map(Number).sort((a, b) => a - b);
  const exact = YEAR_PARAMS[year];
  const fallbackYear = known.filter((y) => y <= year).pop() ?? known[0];
  const yp = exact ?? YEAR_PARAMS[fallbackYear];
  const rule =
    [...HOUR_RULES].reverse().find((r) => r.from <= date) ?? HOUR_RULES[0];
  return {
    ...yp,
    year,
    monthlyHours: rule.monthlyHours,
    sundaySurcharge: rule.sundaySurcharge,
    estimated: !exact,
  };
}
