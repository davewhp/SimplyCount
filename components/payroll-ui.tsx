"use client";

// Piezas compartidas de las pantallas de nómina: menú de la sección, estado y desglose de una línea.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { OVERTIME_TYPES, type OvertimeType } from "@/lib/payroll/calc";
import { money } from "@/lib/format";
import InfoTip from "@/components/info-tip";

export function PayrollNav({ companyId }: { companyId: string }) {
  const pathname = usePathname();
  const base = `/companies/${companyId}/nomina`;
  const items = [
    { label: "Inicio", href: base, exact: true },
    { label: "Empleados", href: `${base}/empleados` },
    { label: "Liquidar", href: `${base}/liquidar` },
    { label: "Configuración", href: `${base}/configuracion` },
  ];
  return (
    <nav className="sc-subnav" aria-label="Nómina">
      {items.map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined}>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const RUN_STATUS: Record<string, { label: string; key: string }> = {
  draft: { label: "Borrador", key: "draft" },
  posted: { label: "Contabilizada", key: "posted" },
  paid: { label: "Pagada", key: "posted" },
  voided: { label: "Anulada", key: "reversed" },
};

export type BreakdownData = {
  days: number;
  basicPay: number;
  transportAid: number;
  overtimePay: number;
  overtimeDetail: Partial<Record<OvertimeType, number>>;
  commissions: number;
  salaryBonus: number;
  nonSalaryPay: number;
  totalEarned: number;
  ibc: number;
  healthEmployee: number;
  pensionEmployee: number;
  fsp: number;
  withholding: number;
  otherDeductions: number;
  totalDeductions: number;
  netPay: number;
  healthEmployer: number;
  pensionEmployer: number;
  arl: number;
  ccf: number;
  icbf: number;
  sena: number;
  employerTotal: number;
  severance: number;
  severanceInterest: number;
  serviceBonus: number;
  vacation: number;
  provisionsTotal: number;
  totalCost: number;
  exonerated?: boolean;
  warnings: string[];
};

// Convierte una línea guardada (columnas de la base) al formato del desglose
export function itemToBreakdown(it: Record<string, unknown>): BreakdownData {
  const n = (k: string) => Number(it[k] ?? 0);
  return {
    days: n("days"),
    basicPay: n("basic_pay"),
    transportAid: n("transport_aid"),
    overtimePay: n("overtime_pay"),
    overtimeDetail: (it.overtime_detail as Partial<Record<OvertimeType, number>>) ?? {},
    commissions: n("commissions"),
    salaryBonus: n("salary_bonus"),
    nonSalaryPay: n("non_salary_pay"),
    totalEarned: n("total_earned"),
    ibc: n("ibc"),
    healthEmployee: n("health_employee"),
    pensionEmployee: n("pension_employee"),
    fsp: n("fsp"),
    withholding: n("withholding"),
    otherDeductions: n("other_deductions"),
    totalDeductions: n("total_deductions"),
    netPay: n("net_pay"),
    healthEmployer: n("health_employer"),
    pensionEmployer: n("pension_employer"),
    arl: n("arl"),
    ccf: n("ccf"),
    icbf: n("icbf"),
    sena: n("sena"),
    employerTotal: n("employer_total"),
    severance: n("severance"),
    severanceInterest: n("severance_interest"),
    serviceBonus: n("service_bonus"),
    vacation: n("vacation"),
    provisionsTotal: n("provisions_total"),
    totalCost: n("total_cost"),
    warnings: (it.warnings as string[]) ?? [],
  };
}

function Rows({ rows }: { rows: [string, number][] }) {
  return (
    <>
      {rows
        .filter(([, v]) => v !== 0)
        .map(([label, v]) => (
          <tr key={label}>
            <td>{label}</td>
            <td className="text-right">{money(v)}</td>
          </tr>
        ))}
    </>
  );
}

// Desglose completo de lo que gana, le descuentan, recibe y le cuesta a la empresa un empleado
export function Breakdown({ r }: { r: BreakdownData }) {
  const overtime = OVERTIME_TYPES.filter((o) => r.overtimeDetail[o.type]).map(
    (o) => [o.label, r.overtimeDetail[o.type] ?? 0] as [string, number],
  );
  return (
    <div className="sc-breakdown">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left">
              Devengado
              <InfoTip>Todo lo que gana el empleado en el periodo: salario, auxilio de transporte, extras y otros pagos.</InfoTip>
            </th>
            <th className="text-right" />
          </tr>
        </thead>
        <tbody>
          <Rows
            rows={[
              [`Salario (${r.days} días)`, r.basicPay],
              ["Auxilio de transporte", r.transportAid],
              ...overtime,
              ["Comisiones", r.commissions],
              ["Bonificación salarial", r.salaryBonus],
              ["Pagos no salariales", r.nonSalaryPay],
            ]}
          />
          <tr className="sc-total-row">
            <td>Total devengado</td>
            <td className="text-right">{money(r.totalEarned)}</td>
          </tr>
        </tbody>
      </table>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left">
              Deducciones
              <InfoTip>Lo que se le descuenta al empleado: su parte de salud (4 %) y pensión (4 %), el fondo de solidaridad si gana 4 mínimos o más, la retención en la fuente y otros descuentos.</InfoTip>
            </th>
            <th className="text-right" />
          </tr>
        </thead>
        <tbody>
          <Rows
            rows={[
              ["Salud (4 %)", r.healthEmployee],
              ["Pensión (4 %)", r.pensionEmployee],
              ["Fondo de solidaridad pensional", r.fsp],
              ["Retención en la fuente", r.withholding],
              ["Otros descuentos", r.otherDeductions],
            ]}
          />
          <tr className="sc-total-row">
            <td>Total deducciones</td>
            <td className="text-right">{money(r.totalDeductions)}</td>
          </tr>
          <tr className="sc-total-row">
            <td>Neto a pagar</td>
            <td className="text-right">{money(r.netPay)}</td>
          </tr>
        </tbody>
      </table>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left">
              Costo para la empresa
              <InfoTip>Además de lo devengado, la empresa paga aportes (pensión 12 %, ARL, caja 4 % y, si no está exonerada, salud 8,5 %, ICBF y SENA) y provisiona las prestaciones del empleado.</InfoTip>
            </th>
            <th className="text-right" />
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Base de cotización (IBC)</td>
            <td className="text-right">{money(r.ibc)}</td>
          </tr>
          <Rows
            rows={[
              ["Salud empresa (8,5 %)", r.healthEmployer],
              ["Pensión empresa (12 %)", r.pensionEmployer],
              ["Riesgos laborales (ARL)", r.arl],
              ["Caja de compensación (4 %)", r.ccf],
              ["ICBF (3 %)", r.icbf],
              ["SENA (2 %)", r.sena],
              ["Cesantías", r.severance],
              ["Intereses sobre cesantías", r.severanceInterest],
              ["Prima de servicios", r.serviceBonus],
              ["Vacaciones", r.vacation],
            ]}
          />
          <tr className="sc-total-row">
            <td>Costo total</td>
            <td className="text-right">{money(r.totalCost)}</td>
          </tr>
        </tbody>
      </table>
      {r.warnings.length > 0 && (
        <ul className="sc-warnings">
          {r.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
