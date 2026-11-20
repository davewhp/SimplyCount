"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Row = { section: string; code: string; name: string; amount: number };

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const yearStart = () => `${today().slice(0, 4)}-01-01`;

export default function EstadosClient({ companyId }: { companyId: string }) {
  const [balanceDate, setBalanceDate] = useState(today);
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const [balance, setBalance] = useState<Row[]>([]);
  const [income, setIncome] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Solo actualiza estado después de la consulta (no de forma síncrona)
  async function load() {
    const supabase = createSupabaseBrowserClient();
    const [bs, is] = await Promise.all([
      supabase.rpc("balance_sheet", { p_company_id: companyId, p_date: balanceDate }),
      supabase.rpc("income_statement", { p_company_id: companyId, p_from: from, p_to: to }),
    ]);
    if (bs.error || is.error) {
      setError((bs.error ?? is.error)?.message ?? "No se pudieron cargar los estados");
    } else {
      setError(null);
      setBalance((bs.data as Row[]) ?? []);
      setIncome((is.data as Row[]) ?? []);
    }
    setLoading(false);
  }

  async function handleRefresh() {
    setLoading(true);
    await load();
  }

  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase.rpc("balance_sheet", { p_company_id: companyId, p_date: today() }),
      supabase.rpc("income_statement", { p_company_id: companyId, p_from: yearStart(), p_to: today() }),
    ]).then(([bs, is]) => {
      if (!active) return;
      if (bs.error || is.error) {
        setError((bs.error ?? is.error)?.message ?? "No se pudieron cargar los estados");
        return;
      }
      setBalance((bs.data as Row[]) ?? []);
      setIncome((is.data as Row[]) ?? []);
    });
    return () => {
      active = false;
    };
  }, [companyId]);

  const bal = useMemo(() => {
    const sum = (s: string) =>
      balance.filter((r) => r.section === s).reduce((t, r) => t + Number(r.amount), 0);
    const activo = sum("activo");
    const pasivo = sum("pasivo");
    const patrimonio = sum("patrimonio");
    return { activo, pasivo, patrimonio, cuadra: Math.abs(activo - (pasivo + patrimonio)) < 0.005 };
  }, [balance]);

  const res = useMemo(() => {
    const sum = (s: string) =>
      income.filter((r) => r.section === s).reduce((t, r) => t + Number(r.amount), 0);
    const ingresos = sum("ingresos");
    const costos = sum("costos");
    const gastos = sum("gastos");
    return { ingresos, costos, gastos, utilidad: ingresos - costos - gastos };
  }, [income]);

  const sectionRows = (section: string) => balance.filter((r) => r.section === section);

  return (
    <main className="sc-page gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Estados financieros</h1>
        <p className="text-sm text-gray-600">Solo cuentan los asientos contabilizados.</p>
      </header>

      <section className="sc-card flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm">
          Balance general al
          <input type="date" value={balanceDate} onChange={(e) => setBalanceDate(e.target.value)} className="sc-input" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Resultados desde
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="sc-input" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          hasta
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="sc-input" />
        </label>
        <button type="button" onClick={handleRefresh} disabled={loading} className="sc-btn-primary">
          {loading ? "Calculando..." : "Actualizar"}
        </button>
      </section>

      {error && <p className="text-red-700">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Balance general</h2>
        <div className="grid gap-6 md:grid-cols-2">
          {(["activo", "pasivo", "patrimonio"] as const).map((s) => (
            <div key={s} className="sc-card">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-600">
                {s === "activo" ? "Activos" : s === "pasivo" ? "Pasivos" : "Patrimonio"}
              </h3>
              <table className="w-full text-sm">
                <tbody>
                  {sectionRows(s).map((r) => (
                    <tr key={`${r.code}-${r.name}`}>
                      <td>
                        {r.code} {r.name}
                      </td>
                      <td className="text-right">{money.format(Number(r.amount))}</td>
                    </tr>
                  ))}
                  {sectionRows(s).length === 0 && (
                    <tr>
                      <td className="text-gray-600">Sin saldos</td>
                    </tr>
                  )}
                  <tr className="font-semibold">
                    <td>Total {s}</td>
                    <td className="text-right">{money.format(s === "activo" ? bal.activo : s === "pasivo" ? bal.pasivo : bal.patrimonio)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
        </div>
        <p className={bal.cuadra ? "text-green-700" : "text-red-700"}>
          Activo {money.format(bal.activo)} = Pasivo más patrimonio {money.format(bal.pasivo + bal.patrimonio)}
          {bal.cuadra ? " · cuadra" : " · no cuadra: revisa los asientos"}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Estado de resultados</h2>
        <div className="sc-card">
          <table className="w-full text-sm">
            <tbody>
              {income.filter((r) => r.section === "ingresos").map((r) => (
                <tr key={`i-${r.code}`}>
                  <td>{r.code} {r.name}</td>
                  <td className="text-right">{money.format(Number(r.amount))}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Total ingresos</td>
                <td className="text-right">{money.format(res.ingresos)}</td>
              </tr>
              {income.filter((r) => r.section === "costos").map((r) => (
                <tr key={`c-${r.code}`}>
                  <td>{r.code} {r.name}</td>
                  <td className="text-right">{money.format(Number(r.amount))}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Total costos</td>
                <td className="text-right">{money.format(res.costos)}</td>
              </tr>
              {income.filter((r) => r.section === "gastos").map((r) => (
                <tr key={`g-${r.code}`}>
                  <td>{r.code} {r.name}</td>
                  <td className="text-right">{money.format(Number(r.amount))}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Total gastos</td>
                <td className="text-right">{money.format(res.gastos)}</td>
              </tr>
              <tr className="text-base font-semibold">
                <td>Utilidad (pérdida) del periodo</td>
                <td className={`text-right ${res.utilidad >= 0 ? "text-green-700" : "text-red-700"}`}>
                  {money.format(res.utilidad)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
