// Motor de cálculo de nómina (Colombia). Funciones puras: misma entrada, mismo resultado.
// Lo usa la pantalla para el cálculo en vivo y el servidor para guardar la liquidación.
import { ARL_RATES, RATES, payrollBlock, type EffectiveParams } from "./params";

export type OvertimeType = "HED" | "HEN" | "RN" | "RDF" | "HEDDF" | "HENDF" | "RNDF";

export const OVERTIME_TYPES: { type: OvertimeType; label: string; help: string }[] = [
  { type: "HED", label: "Hora extra diurna", help: "Hora después de la jornada, entre 6 a. m. y 7 p. m. Se paga la hora más 25 %." },
  { type: "HEN", label: "Hora extra nocturna", help: "Hora después de la jornada, entre 7 p. m. y 6 a. m. Se paga la hora más 75 %." },
  { type: "RN", label: "Recargo nocturno", help: "Hora dentro de la jornada, pero de noche (7 p. m. a 6 a. m.). Se paga un 35 % adicional." },
  { type: "RDF", label: "Recargo dominical o festivo", help: "Hora dentro de la jornada en domingo o festivo. Se paga el recargo dominical vigente (80 % hasta junio de 2026, 90 % desde julio)." },
  { type: "HEDDF", label: "Extra diurna dominical o festiva", help: "Hora extra de día en domingo o festivo: la hora más 25 % más el recargo dominical." },
  { type: "HENDF", label: "Extra nocturna dominical o festiva", help: "Hora extra de noche en domingo o festivo: la hora más 75 % más el recargo dominical." },
  { type: "RNDF", label: "Recargo nocturno dominical o festivo", help: "Hora dentro de la jornada, de noche, en domingo o festivo: 35 % más el recargo dominical." },
];

// Factor sobre el valor de la hora ordinaria
export function overtimeFactor(type: OvertimeType, sundaySurcharge: number): number {
  switch (type) {
    case "HED":
      return 1.25;
    case "HEN":
      return 1.75;
    case "RN":
      return 0.35;
    case "RDF":
      return sundaySurcharge;
    case "HEDDF":
      return 1.25 + sundaySurcharge;
    case "HENDF":
      return 1.75 + sundaySurcharge;
    case "RNDF":
      return 0.35 + sundaySurcharge;
  }
}

export type EmployeeForCalc = {
  salary: number; // salario mensual pactado
  integral: boolean; // salario integral (incluye prestaciones)
  transportAid: boolean; // tiene derecho al auxilio si gana hasta 2 salarios mínimos
  arlClass: number; // clase de riesgo 1 a 5
};

export type Novelties = {
  days: number; // días a pagar en el periodo (mes comercial de 30 días)
  hours: Partial<Record<OvertimeType, number>>;
  commissions: number;
  salaryBonus: number; // bonificación salarial
  nonSalaryPay: number; // pagos no salariales (auxilios, bonos no constitutivos de salario)
  otherDeductions: number; // préstamos, libranzas y otros descuentos autorizados
  withholdingOverride: number | null; // retención en la fuente digitada a mano
};

export const emptyNovelties = (days: number): Novelties => ({
  days,
  hours: {},
  commissions: 0,
  salaryBonus: 0,
  nonSalaryPay: 0,
  otherDeductions: 0,
  withholdingOverride: null,
});

export type PayrollResult = {
  days: number;
  basicPay: number;
  transportAid: number;
  overtimePay: number;
  overtimeDetail: Partial<Record<OvertimeType, number>>;
  commissions: number;
  salaryBonus: number;
  nonSalaryPay: number;
  totalEarned: number; // total devengado
  ibc: number; // ingreso base de cotización
  healthEmployee: number;
  pensionEmployee: number;
  fsp: number; // fondo de solidaridad pensional
  withholding: number; // retención en la fuente
  withholdingCalculated: number; // la calculada (aunque se haya digitado otra)
  otherDeductions: number;
  totalDeductions: number;
  netPay: number; // neto a pagar
  healthEmployer: number;
  pensionEmployer: number;
  arl: number;
  ccf: number;
  icbf: number;
  sena: number;
  employerTotal: number;
  severance: number; // cesantías
  severanceInterest: number; // intereses sobre cesantías
  serviceBonus: number; // prima de servicios
  vacation: number; // vacaciones
  provisionsTotal: number;
  totalCost: number; // costo total para la empresa
  exonerated: boolean; // empleado exonerado de salud empleador, ICBF y SENA
  warnings: string[];
  // Si faltan valores del año (salario mínimo, auxilio o UVT), el motivo; todo lo demás queda en cero
  blocked: string | null;
};

const r = (x: number) => Math.round(x); // al peso
const ceilPeso = (x: number) => Math.ceil(x - 1e-6);
const nonNeg = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);

// Tabla de retención en la fuente para pagos laborales (art. 383 del Estatuto Tributario), en UVT
export function withholdingTableUvt(baseUvt: number): number {
  if (baseUvt <= 95) return 0;
  if (baseUvt <= 150) return (baseUvt - 95) * 0.19;
  if (baseUvt <= 360) return (baseUvt - 150) * 0.28 + 10;
  if (baseUvt <= 640) return (baseUvt - 360) * 0.33 + 69;
  if (baseUvt <= 945) return (baseUvt - 640) * 0.35 + 162;
  if (baseUvt <= 2300) return (baseUvt - 945) * 0.37 + 268;
  return (baseUvt - 2300) * 0.39 + 770;
}

// Fondo de solidaridad pensional según el IBC mensual en salarios mínimos (Ley 797 de 2003)
export function fspRate(ibcMonthly: number, smmlv: number): number {
  const n = ibcMonthly / smmlv;
  if (n < 4) return 0;
  if (n < 16) return 0.01;
  if (n < 17) return 0.012;
  if (n < 18) return 0.014;
  if (n < 19) return 0.016;
  if (n <= 20) return 0.018;
  return 0.02;
}

export function calculatePayroll(
  emp: EmployeeForCalc,
  nov: Novelties,
  periodEnd: string,
  settings: { exonerated: boolean },
  params: EffectiveParams,
): PayrollResult {
  const p = params;
  const warnings: string[] = [];
  const days = Math.min(30, Math.max(0, Math.round(nonNeg(nov.days) * 100) / 100));
  const factor = days > 0 ? 30 / days : 0; // para llevar valores del periodo a su equivalente mensual
  const salary = nonNeg(emp.salary);

  // Sin los valores del año no se calcula nada: un mínimo o un auxilio viejos liquidan mal
  const blocked = payrollBlock(p);
  if (blocked) return blockedResult(days, blocked);
  if (emp.integral && salary < 13 * p.smmlv) {
    warnings.push(`El salario integral mínimo es 13 salarios mínimos (${r(13 * p.smmlv).toLocaleString("es-CO")}).`);
  }
  if (!emp.integral && salary < p.smmlv) {
    warnings.push("El salario es menor al mínimo legal para jornada completa.");
  }

  // Devengados
  const basicPay = r((salary * days) / 30);
  const hourValue = salary / p.monthlyHours;
  const overtimeDetail: Partial<Record<OvertimeType, number>> = {};
  let overtimePay = 0;
  for (const { type } of OVERTIME_TYPES) {
    const hours = nonNeg(nov.hours[type] ?? 0);
    if (hours > 0) {
      const value = r(hourValue * overtimeFactor(type, p.sundaySurcharge) * hours);
      overtimeDetail[type] = value;
      overtimePay += value;
    }
  }
  const commissions = r(nonNeg(nov.commissions));
  const salaryBonus = r(nonNeg(nov.salaryBonus));
  const nonSalaryPay = r(nonNeg(nov.nonSalaryPay));
  const eligibleAid = emp.transportAid && !emp.integral && salary <= 2 * p.smmlv;
  const transportAid = eligibleAid ? r((p.auxTransporte * days) / 30) : 0;

  const salarial = basicPay + overtimePay + commissions + salaryBonus;
  const totalEarned = salarial + transportAid + nonSalaryPay;

  // Ingreso base de cotización (IBC)
  let ibcBase = emp.integral ? salarial * RATES.integralFactor : salarial;
  const totalRemuneration = salarial + nonSalaryPay;
  const nonSalaryExcess = nonSalaryPay - RATES.nonSalaryCap * totalRemuneration;
  if (nonSalaryExcess > 0) ibcBase += nonSalaryExcess; // Ley 1393 de 2010
  const ibcMin = (p.smmlv * days) / 30;
  const ibcMax = (25 * p.smmlv * days) / 30;
  const ibc = days > 0 ? ceilPeso(Math.min(Math.max(ibcBase, ibcMin), ibcMax)) : 0;

  // Deducciones del trabajador
  const healthEmployee = r(ibc * RATES.healthEmployee);
  const pensionEmployee = r(ibc * RATES.pensionEmployee);
  const fsp = r(ibc * fspRate(ibc * factor, p.smmlv));

  // Retención en la fuente, procedimiento 1 básico (sin deducciones voluntarias), sobre el equivalente mensual
  let withholdingCalculated = 0;
  if (days > 0) {
    const monthlyIncome = totalEarned * factor;
    const monthlyNotIncome = (healthEmployee + pensionEmployee + fsp) * factor;
    const net = Math.max(0, monthlyIncome - monthlyNotIncome);
    const exempt = Math.min(net * 0.25, (790 / 12) * p.uvt); // renta exenta 25 %, tope anual 790 UVT
    const baseUvt = (net - exempt) / p.uvt;
    const monthly = withholdingTableUvt(baseUvt) * p.uvt;
    withholdingCalculated = Math.round(monthly / factor / 1000) * 1000; // al múltiplo de mil
  }
  const withholding =
    nov.withholdingOverride !== null && nov.withholdingOverride !== undefined
      ? r(nonNeg(nov.withholdingOverride))
      : withholdingCalculated;
  const otherDeductions = r(nonNeg(nov.otherDeductions));
  const totalDeductions = healthEmployee + pensionEmployee + fsp + withholding + otherDeductions;
  const netPay = totalEarned - totalDeductions;
  if (netPay < 0) warnings.push("Los descuentos superan lo devengado: el neto queda negativo.");

  // Aportes del empleador. Exoneración (art. 114-1 E.T.): salud, ICBF y SENA para quien gana menos de 10 mínimos
  const exonerated = settings.exonerated && !emp.integral && salarial * factor < 10 * p.smmlv;
  const healthEmployer = exonerated ? 0 : r(ibc * RATES.healthEmployer);
  const pensionEmployer = r(ibc * RATES.pensionEmployer);
  const arl = r(ibc * (ARL_RATES[emp.arlClass] ?? ARL_RATES[1]));
  const ccf = r(ibc * RATES.ccf);
  const icbf = exonerated ? 0 : r(ibc * RATES.icbf);
  const sena = exonerated ? 0 : r(ibc * RATES.sena);
  const employerTotal = healthEmployer + pensionEmployer + arl + ccf + icbf + sena;

  // Provisiones de prestaciones sociales. El salario integral solo causa vacaciones.
  const prestBase = salarial + transportAid;
  const severance = emp.integral ? 0 : r(prestBase / 12);
  const severanceInterest = emp.integral ? 0 : r(prestBase * 0.01);
  const serviceBonus = emp.integral ? 0 : r(prestBase / 12);
  const vacation = r(basicPay / 24);
  const provisionsTotal = severance + severanceInterest + serviceBonus + vacation;

  return {
    days,
    basicPay,
    transportAid,
    overtimePay,
    overtimeDetail,
    commissions,
    salaryBonus,
    nonSalaryPay,
    totalEarned,
    ibc,
    healthEmployee,
    pensionEmployee,
    fsp,
    withholding,
    withholdingCalculated,
    otherDeductions,
    totalDeductions,
    netPay,
    healthEmployer,
    pensionEmployer,
    arl,
    ccf,
    icbf,
    sena,
    employerTotal,
    severance,
    severanceInterest,
    serviceBonus,
    vacation,
    provisionsTotal,
    totalCost: totalEarned + employerTotal + provisionsTotal,
    exonerated,
    warnings,
    blocked: null,
  };
}

function blockedResult(days: number, blocked: string): PayrollResult {
  return {
    days,
    basicPay: 0,
    transportAid: 0,
    overtimePay: 0,
    overtimeDetail: {},
    commissions: 0,
    salaryBonus: 0,
    nonSalaryPay: 0,
    totalEarned: 0,
    ibc: 0,
    healthEmployee: 0,
    pensionEmployee: 0,
    fsp: 0,
    withholding: 0,
    withholdingCalculated: 0,
    otherDeductions: 0,
    totalDeductions: 0,
    netPay: 0,
    healthEmployer: 0,
    pensionEmployer: 0,
    arl: 0,
    ccf: 0,
    icbf: 0,
    sena: 0,
    employerTotal: 0,
    severance: 0,
    severanceInterest: 0,
    serviceBonus: 0,
    vacation: 0,
    provisionsTotal: 0,
    totalCost: 0,
    exonerated: false,
    warnings: [],
    blocked,
  };
}

// Días a pagar en un periodo según la fecha de ingreso y de retiro del empleado
export function daysInPeriod(
  periodStart: string,
  periodEnd: string,
  hireDate: string,
  terminationDate: string | null,
  days360: (a: string, b: string) => number,
): number {
  const start = hireDate > periodStart ? hireDate : periodStart;
  const end = terminationDate && terminationDate < periodEnd ? terminationDate : periodEnd;
  if (end < start) return 0;
  const full = days360(periodStart, periodEnd);
  return Math.min(full, days360(start, end));
}
