"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type TrialRow = {
  account_id: string;
  code: string;
  name: string;
  nature: "debit" | "credit";
  total_debit: number;
  total_credit: number;
  balance: number;
};

type LedgerRow = {
  entry_id: string;
  entry_date: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
};

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const toCents = (n: number) => Math.round(Number(n) * 100);

export default function ReportsPage() {
  const router = useRouter();
  const { id: companyId } = useParams<{ id: string }>();

  const [dateTo, setDateTo] = useState("");
  const [trial, setTrial] = useState<TrialRow[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<TrialRow | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Solo cuentas con movimiento o saldo, para que el balance sea legible
  const visibleRows = useMemo(
    () => trial.filter((r) => toCents(r.total_debit) !== 0 || toCents(r.total_credit) !== 0),
    [trial],
  );

  const totals = useMemo(() => {
    const debit = trial.reduce((s, r) => s + toCents(r.total_debit), 0);
    const credit = trial.reduce((s, r) => s + toCents(r.total_credit), 0);
    return { debit, credit, balanced: debit === credit };
  }, [trial]);

  async function loadTrialBalance(until: string) {
    setLoading(true);
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { data, error: rpcError } = await supabase.rpc("trial_balance", {
      p_company_id: companyId,
      p_date_to: until || null,
    });
    setLoading(false);
    if (rpcError) {
      setError(`No se pudo calcular el balance: ${rpcError.message}`);
      return;
    }
    setTrial((data as TrialRow[]) ?? []);
  }

  async function openLedger(row: TrialRow) {
    setSelectedAccount(row);
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { data, error: rpcError } = await supabase.rpc("account_ledger", {
      p_company_id: companyId,
      p_account_id: row.account_id,
    });
    if (rpcError) {
      setError(`No se pudo cargar el mayor: ${rpcError.message}`);
      return;
    }
    setLedger((data as LedgerRow[]) ?? []);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      loadTrialBalance("");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, router]);

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Balance de prueba</h1>
        <Link href={`/companies/${companyId}/entries`} className="rounded border px-3 py-1">
          Asientos
        </Link>
      </header>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            Saldos hasta (opcional)
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded border px-3 py-2"
            />
          </label>
          <button
            type="button"
            onClick={() => loadTrialBalance(dateTo)}
            disabled={loading}
            className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
          >
            {loading ? "Calculando..." : "Calcular"}
          </button>
        </div>

        {visibleRows.length === 0 && !loading ? (
          <p className="text-gray-600">Aún no hay asientos contabilizados.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2">Cuenta</th>
                <th className="py-2 text-right">Débitos</th>
                <th className="py-2 text-right">Créditos</th>
                <th className="py-2 text-right">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => (
                <tr
                  key={r.account_id}
                  onClick={() => openLedger(r)}
                  className="cursor-pointer border-b hover:bg-gray-100 hover:text-black"
                >
                  <td className="py-2">
                    {r.code} {r.name}
                  </td>
                  <td className="py-2 text-right">{money.format(r.total_debit)}</td>
                  <td className="py-2 text-right">{money.format(r.total_credit)}</td>
                  <td className="py-2 text-right">{money.format(r.balance)}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className="py-2">Totales</td>
                <td className="py-2 text-right">{money.format(totals.debit / 100)}</td>
                <td className="py-2 text-right">{money.format(totals.credit / 100)}</td>
                <td className={`py-2 text-right ${totals.balanced ? "text-green-700" : "text-red-700"}`}>
                  {totals.balanced ? "Cuadra" : "No cuadra"}
                </td>
              </tr>
            </tbody>
          </table>
        )}
        {error && <p className="text-red-700">{error}</p>}
      </section>

      {selectedAccount && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">
            Libro mayor: {selectedAccount.code} {selectedAccount.name}
          </h2>
          {ledger.length === 0 ? (
            <p className="text-gray-600">Sin movimientos contabilizados.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-2">Fecha</th>
                  <th className="py-2">Descripción</th>
                  <th className="py-2 text-right">Débito</th>
                  <th className="py-2 text-right">Crédito</th>
                  <th className="py-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((l, i) => (
                  <tr key={`${l.entry_id}-${i}`} className="border-b">
                    <td className="py-2">{l.entry_date}</td>
                    <td className="py-2">{l.description}</td>
                    <td className="py-2 text-right">{l.debit > 0 ? money.format(l.debit) : ""}</td>
                    <td className="py-2 text-right">{l.credit > 0 ? money.format(l.credit) : ""}</td>
                    <td className="py-2 text-right">{money.format(l.running_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
