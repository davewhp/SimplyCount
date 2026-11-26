"use server";

// Guarda una liquidación: el servidor recalcula cada línea con el motor de nómina
// a partir de los datos del empleado en la base (no confía en cifras enviadas por el navegador).
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { OVERTIME_TYPES, calculatePayroll, type Novelties, type OvertimeType } from "@/lib/payroll/calc";
import { paramsFor, payrollBlock } from "@/lib/payroll/params";
import { loadTaxTable } from "@/lib/tax/load";

type LineInput = { employeeId: string; novelties: Novelties };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const amount = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function sanitize(nov: Novelties): Novelties {
  const hours: Partial<Record<OvertimeType, number>> = {};
  for (const { type } of OVERTIME_TYPES) {
    const h = amount(nov.hours?.[type]);
    if (h > 0) hours[type] = h;
  }
  const override = nov.withholdingOverride;
  return {
    days: Math.min(30, amount(nov.days)),
    hours,
    commissions: amount(nov.commissions),
    salaryBonus: amount(nov.salaryBonus),
    nonSalaryPay: amount(nov.nonSalaryPay),
    otherDeductions: amount(nov.otherDeductions),
    withholdingOverride: override === null || override === undefined ? null : amount(override),
  };
}

export async function savePayrollRun(input: {
  companyId: string;
  runId: string | null;
  periodStart: string;
  periodEnd: string;
  paymentDate: string;
  lines: LineInput[];
}): Promise<{ runId?: string; error?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { error: "Debes iniciar sesión" };
  if (![input.periodStart, input.periodEnd, input.paymentDate].every((d) => ISO.test(d))) {
    return { error: "Revisa las fechas del periodo y del pago" };
  }
  if (input.periodEnd < input.periodStart) return { error: "El periodo termina antes de empezar" };
  if (input.lines.length === 0) return { error: "Incluye al menos un empleado" };

  // Salario mínimo, auxilio y UVT vigentes al cierre del periodo; si falta alguno, no se liquida
  const { table, error: taxError } = await loadTaxTable(supabase);
  if (!table) return { error: taxError ?? "No se pudieron leer los parámetros tributarios" };
  const params = paramsFor(input.periodEnd, table);
  const blocked = payrollBlock(params);
  if (blocked) return { error: blocked };

  const ids = input.lines.map((l) => l.employeeId);
  const [settingsRes, employeesRes] = await Promise.all([
    supabase
      .from("payroll_settings")
      .select("periodicity, exonerated")
      .eq("company_id", input.companyId)
      .maybeSingle(),
    supabase
      .from("employees")
      .select("id, salary, integral_salary, transport_aid, arl_class")
      .eq("company_id", input.companyId)
      .in("id", ids),
  ]);
  if (employeesRes.error) return { error: employeesRes.error.message };

  const exonerated = settingsRes.data?.exonerated ?? true;
  const periodicity = settingsRes.data?.periodicity ?? "mensual";
  const byId = new Map((employeesRes.data ?? []).map((e) => [e.id as string, e]));

  const items = [];
  for (const line of input.lines) {
    const emp = byId.get(line.employeeId);
    if (!emp) return { error: "Hay un empleado que no pertenece a esta empresa" };
    const nov = sanitize(line.novelties);
    const r = calculatePayroll(
      {
        salary: Number(emp.salary),
        integral: emp.integral_salary,
        transportAid: emp.transport_aid,
        arlClass: emp.arl_class,
      },
      nov,
      input.periodEnd,
      { exonerated },
      params,
    );
    items.push({
      employee_id: emp.id,
      days: r.days,
      hours: nov.hours,
      commissions: nov.commissions,
      salary_bonus: nov.salaryBonus,
      non_salary_pay: nov.nonSalaryPay,
      other_deductions: nov.otherDeductions,
      withholding_override: nov.withholdingOverride,
      basic_pay: r.basicPay,
      transport_aid: r.transportAid,
      overtime_pay: r.overtimePay,
      overtime_detail: r.overtimeDetail,
      total_earned: r.totalEarned,
      ibc: r.ibc,
      health_employee: r.healthEmployee,
      pension_employee: r.pensionEmployee,
      fsp: r.fsp,
      withholding: r.withholding,
      total_deductions: r.totalDeductions,
      net_pay: r.netPay,
      health_employer: r.healthEmployer,
      pension_employer: r.pensionEmployer,
      arl: r.arl,
      ccf: r.ccf,
      icbf: r.icbf,
      sena: r.sena,
      employer_total: r.employerTotal,
      severance: r.severance,
      severance_interest: r.severanceInterest,
      service_bonus: r.serviceBonus,
      vacation: r.vacation,
      provisions_total: r.provisionsTotal,
      total_cost: r.totalCost,
      warnings: r.warnings,
    });
  }

  const { data, error } = await supabase.rpc("save_payroll_run", {
    p_company_id: input.companyId,
    p_run_id: input.runId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_payment_date: input.paymentDate,
    p_periodicity: periodicity,
    p_exonerated: exonerated,
    p_items: items,
  });
  if (error) {
    if (error.code === "23505") return { error: "Ya existe una liquidación para ese periodo" };
    return { error: error.message };
  }
  return { runId: data as string };
}
