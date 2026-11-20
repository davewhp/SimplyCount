"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Account = { id: string; code: string; name: string; nature: "debit" | "credit" };
type Company = { setup_completed: boolean; other_balances_done: boolean; cutoff_date: string | null };

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });

export default function SaldosClient({ companyId }: { companyId: string }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase
        .from("companies")
        .select("setup_completed, other_balances_done, cutoff_date")
        .eq("id", companyId)
        .single(),
      supabase.from("accounts").select("id, code, name, nature").eq("company_id", companyId).order("code"),
      supabase.from("treasury_accounts").select("account_id").eq("company_id", companyId),
    ]).then(([c, a, t]) => {
      if (!active) return;
      const err = c.error ?? a.error ?? t.error;
      if (err) {
        setError(err.message);
        return;
      }
      setCompany(c.data as Company);
      const treasuryIds = new Set((t.data ?? []).map((r) => r.account_id as string));
      // Solo cuentas de balance imputables, sin tesorería ni capital (3105, que recibe la diferencia)
      const list = ((a.data ?? []) as Account[]).filter(
        (acc) =>
          acc.code.length >= 4 &&
          ["1", "2", "3"].includes(acc.code.charAt(0)) &&
          acc.code !== "3105" &&
          !treasuryIds.has(acc.id),
      );
      setAccounts(list);
    });
    return () => {
      active = false;
    };
  }, [companyId]);

  const visible = useMemo(
    () =>
      accounts.filter(
        (a) => a.code.includes(filter.trim()) || a.name.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
    [accounts, filter],
  );

  const total = useMemo(
    () => accounts.reduce((t, a) => t + (Number(amounts[a.id]) || 0), 0),
    [accounts, amounts],
  );

  async function handleSave() {
    setError(null);
    setStatus(null);
    const lines = accounts
      .filter((a) => Number(amounts[a.id]) > 0)
      .map((a) => ({ account_id: a.id, amount: Number(amounts[a.id]) }));
    if (lines.length === 0) {
      setError("Ingresa al menos un saldo mayor a cero.");
      return;
    }
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("register_other_opening_balances", {
      p_company_id: companyId,
      p_lines: lines,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus("Saldos iniciales registrados en un solo asiento a la fecha de corte.");
    setCompany((prev) => (prev ? { ...prev, other_balances_done: true } : prev));
  }

  if (error && !company) {
    return (
      <main className="sc-page gap-6">
        <p className="text-red-700">{error}</p>
      </main>
    );
  }

  if (company && !company.setup_completed) {
    return (
      <main className="sc-page gap-6">
        <h1 className="text-3xl">Saldos iniciales</h1>
        <p className="sc-alert">
          Primero completa la <Link href={`/companies/${companyId}/setup`} className="underline">configuración inicial</Link>.
        </p>
      </main>
    );
  }

  if (company?.other_balances_done) {
    return (
      <main className="sc-page gap-6">
        <h1 className="text-3xl">Saldos iniciales</h1>
        <p className="sc-card">
          Los saldos de otras cuentas ya fueron registrados a la fecha de corte {company.cutoff_date}. Los movimientos
          posteriores se registran en Asientos o en Tesorería.
        </p>
      </main>
    );
  }

  return (
    <main className="sc-page gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Saldos iniciales de otras cuentas</h1>
        <p className="text-sm text-gray-600">
          Cartera, inventarios, proveedores, activos fijos, capital y demás cuentas de balance a la fecha de corte{" "}
          {company?.cutoff_date}. Las cuentas de tesorería se registran en la configuración inicial. La diferencia
          se contabiliza en capital (3105). Solo se puede registrar una vez.
        </p>
      </header>

      <section className="sc-card flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1 text-sm">
          Buscar cuenta
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Código o nombre"
            className="sc-input"
          />
        </label>
        <p className="text-sm text-gray-600">Total ingresado: {money.format(total)}</p>
      </section>

      <section className="sc-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left">Código</th>
              <th className="text-left">Cuenta</th>
              <th className="text-left">Naturaleza</th>
              <th className="text-right">Saldo (COP)</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.id}>
                <td>{a.code}</td>
                <td>{a.name}</td>
                <td>{a.nature === "debit" ? "Débito" : "Crédito"}</td>
                <td className="text-right">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amounts[a.id] ?? ""}
                    onChange={(e) => setAmounts((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    className="sc-input w-40 text-right"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="flex flex-col gap-3">
        <button type="button" onClick={handleSave} disabled={saving} className="sc-btn-primary w-fit">
          {saving ? "Registrando..." : "Registrar saldos iniciales"}
        </button>
        {status && <p className="text-green-700">{status}</p>}
        {error && <p className="text-red-700">{error}</p>}
      </div>
    </main>
  );
}
