"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { OVERTIME_TYPES } from "@/lib/payroll/calc";
import { formatDate, formatPeriod } from "@/lib/payroll/dates";
import { itemToBreakdown } from "@/components/payroll-ui";
import { docText } from "@/components/ventas-ui";
import { PrintButton } from "@/components/descargas";

type Item = Record<string, unknown> & { id: string; employee_name: string; doc_type: string; doc_number: string };
type Run = { period_start: string; period_end: string; payment_date: string; status: string };

export default function DesprendiblesClient({ companyId, runId }: { companyId: string; runId: string }) {
  const [run, setRun] = useState<Run | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [company, setCompany] = useState<{ name: string; nit: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase.from("payroll_runs").select("period_start, period_end, payment_date, status").eq("id", runId).maybeSingle(),
      supabase.from("payroll_items").select("*").eq("run_id", runId).order("employee_name"),
      supabase.from("companies").select("name, nit").eq("id", companyId).single(),
    ]).then(([r, it, c]) => {
      if (!active) return;
      if (!r.data) {
        setError(r.error?.message ?? "No se encontró la liquidación.");
        return;
      }
      setRun(r.data as Run);
      setItems((it.data ?? []) as Item[]);
      setCompany(c.data as { name: string; nit: string });
    });
    return () => {
      active = false;
    };
  }, [companyId, runId]);

  return (
    <main className="sc-page gap-6">
      <div className="sc-noprint flex flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl">Desprendibles de pago</h1>
            <p className="text-sm text-gray-600">
              Uno por empleado. Imprímelos o guárdalos como PDF desde la ventana de impresión.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href={`/companies/${companyId}/nomina/${runId}`} className="sc-btn">
              Volver a la liquidación
            </Link>
            <PrintButton
              companyId={companyId}
              module="nomina"
              title={run ? `Desprendibles de nómina · ${formatPeriod(run.period_start, run.period_end)}` : "Desprendibles de nómina"}
              detail={`${items.length} ${items.length === 1 ? "empleado" : "empleados"}`}
              className="sc-btn-primary"
              disabled={!run}
            >
              Imprimir o guardar PDF
            </PrintButton>
          </div>
        </header>
        {error && <p className="text-red-700">{error}</p>}
      </div>

      {run &&
        company &&
        items.map((it) => {
          const r = itemToBreakdown(it);
          const earned: [string, number][] = [
            [`Salario (${r.days} días)`, r.basicPay],
            ["Auxilio de transporte", r.transportAid],
            ...OVERTIME_TYPES.filter((o) => r.overtimeDetail[o.type]).map(
              (o) => [o.label, r.overtimeDetail[o.type] ?? 0] as [string, number],
            ),
            ["Comisiones", r.commissions],
            ["Bonificación salarial", r.salaryBonus],
            ["Pagos no salariales", r.nonSalaryPay],
          ];
          const deductions: [string, number][] = [
            ["Salud (4 %)", r.healthEmployee],
            ["Pensión (4 %)", r.pensionEmployee],
            ["Fondo de solidaridad pensional", r.fsp],
            ["Retención en la fuente", r.withholding],
            ["Otros descuentos", r.otherDeductions],
          ];
          return (
            <article key={it.id} className="sc-payslip">
              <header>
                <div>
                  <strong>{company.name}</strong>
                  <span>NIT {company.nit}</span>
                </div>
                <div className="text-right">
                  <strong>Comprobante de pago de nómina</strong>
                  <span>Periodo del {formatPeriod(run.period_start, run.period_end)}</span>
                  <span>Fecha de pago: {formatDate(run.payment_date)}</span>
                </div>
              </header>
              <p className="sc-payslip-emp">
                <strong>{it.employee_name}</strong> · {docText({ doc_type: it.doc_type, doc_number: it.doc_number, check_digit: null })} · {r.days} días liquidados
              </p>
              <div className="sc-payslip-cols">
                <table>
                  <thead>
                    <tr>
                      <th className="text-left">Devengados</th>
                      <th className="text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earned
                      .filter(([, v]) => v !== 0)
                      .map(([l, v]) => (
                        <tr key={l}>
                          <td>{l}</td>
                          <td className="text-right">{money(v)}</td>
                        </tr>
                      ))}
                    <tr className="sc-total-row">
                      <td>Total devengado</td>
                      <td className="text-right">{money(r.totalEarned)}</td>
                    </tr>
                  </tbody>
                </table>
                <table>
                  <thead>
                    <tr>
                      <th className="text-left">Deducciones</th>
                      <th className="text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deductions
                      .filter(([, v]) => v !== 0)
                      .map(([l, v]) => (
                        <tr key={l}>
                          <td>{l}</td>
                          <td className="text-right">{money(v)}</td>
                        </tr>
                      ))}
                    <tr className="sc-total-row">
                      <td>Total deducciones</td>
                      <td className="text-right">{money(r.totalDeductions)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="sc-payslip-net">
                Neto a pagar <strong>{money(r.netPay)}</strong>
              </p>
              <footer>
                <span>Recibí conforme: ______________________________</span>
                <span>C. C. ____________________</span>
              </footer>
            </article>
          );
        })}
    </main>
  );
}
