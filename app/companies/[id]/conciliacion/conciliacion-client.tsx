"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import EmptyState from "@/components/empty-state";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { shortDate } from "@/lib/ventas/calc";

type Treasury = {
  id: string;
  name: string;
  account_id: string;
  banks: { name: string } | null;
};
type Pending = {
  id: string;
  debit: number;
  credit: number;
  journal_entries: { entry_date: string; description: string } | null;
};

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export default function ConciliacionClient({ companyId }: { companyId: string }) {
  const [accounts, setAccounts] = useState<Treasury[]>([]);
  const [treasuryId, setTreasuryId] = useState("");
  // Fecha del extracto: casi siempre el último día del mes; también hoy u otra fecha
  const todayIso = today();
  const { selection, range, setSelection } = useDateFilter({ screen: "conciliacion", companyId, today: todayIso, mode: "corte", defaultValue: { kind: "preset", key: "fin-mes-anterior" } });
  const date = range.to ?? todayIso;
  const [statementBalance, setStatementBalance] = useState("");
  const [bookBalance, setBookBalance] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const selectedAccount = accounts.find((a) => a.id === treasuryId) ?? null;

  // Carga las cuentas de tesorería (solo lectura inicial)
  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    supabase
      .from("treasury_accounts")
      .select("id, name, account_id, banks(name)")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("name")
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          setError(err.message);
          return;
        }
        setAccounts((data as unknown as Treasury[]) ?? []);
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  // Movimientos por conciliar y saldo en libros hasta la fecha del extracto
  async function loadPending(accountId: string, untilDate: string) {
    const supabase = createSupabaseBrowserClient();
    const [linesRes, tbRes] = await Promise.all([
      supabase
        .from("journal_lines")
        .select("id, debit, credit, journal_entries!inner(entry_date, description, status)")
        .eq("company_id", companyId)
        .eq("account_id", accountId)
        .is("reconciled_on", null)
        .eq("journal_entries.status", "posted")
        .lte("journal_entries.entry_date", untilDate)
        .order("id"),
      supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: untilDate }),
    ]);

    if (linesRes.error || tbRes.error) {
      setError((linesRes.error ?? tbRes.error)?.message ?? "No se pudo cargar la conciliación");
      return;
    }
    setError(null);
    setPending((linesRes.data as unknown as Pending[]) ?? []);
    const row = (tbRes.data as { account_id: string; balance: number }[] | null)?.find(
      (r) => r.account_id === accountId,
    );
    setBookBalance(Number(row?.balance ?? 0));
    setSelected(new Set());
  }

  // Ejecuta la carga al cambiar la cuenta o la fecha, sin llamar setState síncronamente
  useEffect(() => {
    if (!treasuryId || !selectedAccount) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase
        .from("journal_lines")
        .select("id, debit, credit, journal_entries!inner(entry_date, description, status)")
        .eq("company_id", companyId)
        .eq("account_id", selectedAccount.account_id)
        .is("reconciled_on", null)
        .eq("journal_entries.status", "posted")
        .lte("journal_entries.entry_date", date)
        .order("id"),
      supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: date }),
    ]).then(([linesRes, tbRes]) => {
      if (!active) return;
      if (linesRes.error || tbRes.error) {
        setError((linesRes.error ?? tbRes.error)?.message ?? "No se pudo cargar la conciliación");
        return;
      }
      setError(null);
      setPending((linesRes.data as unknown as Pending[]) ?? []);
      const row = (tbRes.data as { account_id: string; balance: number }[] | null)?.find(
        (r) => r.account_id === selectedAccount.account_id,
      );
      setBookBalance(Number(row?.balance ?? 0));
      setSelected(new Set());
    });
    return () => {
      active = false;
    };
  }, [companyId, treasuryId, date, selectedAccount]);

  const pendingNet = useMemo(
    () =>
      pending
        .filter((p) => !selected.has(p.id))
        .reduce((t, p) => t + Number(p.debit) - Number(p.credit), 0),
    [pending, selected],
  );

  const extracto = Number(statementBalance || 0);
  const diferencia = bookBalance === null || statementBalance === "" ? null : extracto - bookBalance;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function markSelected() {
    if (selected.size === 0 || !selectedAccount) return;
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { data, error: rpcError } = await supabase.rpc("mark_reconciled", {
      p_company_id: companyId,
      p_line_ids: Array.from(selected),
      p_date: date,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus(`${data} movimiento(s) marcados como conciliados al ${shortDate(date)}.`);
    await loadPending(selectedAccount.account_id, date);
  }

  return (
    <main className="sc-page gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Conciliación bancaria</h1>
        <p className="text-sm text-gray-600">
          Compara el saldo del extracto con el saldo en libros y marca los movimientos que ya aparecen en el banco.
        </p>
      </header>

      {accounts.length === 0 ? (
        <EmptyState title="Aún no hay cuentas para conciliar">Créalas en la configuración inicial o en Tesorería.</EmptyState>
      ) : (
        <>
        <DateFilter
          value={selection}
          onChange={setSelection}
          today={todayIso}
          mode="corte"
          periodTypes={["mes", "trimestre", "semestre", "anio"]}
          label="Fecha del extracto"
        />
        <section className="sc-card grid gap-4 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Cuenta
            <select value={treasuryId} onChange={(e) => setTreasuryId(e.target.value)} className="sc-input">
              <option value="">Selecciona una cuenta...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.banks ? ` · ${a.banks.name}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Saldo según el extracto al {shortDate(date)} (COP)
            <input
              type="number"
              step="0.01"
              min="0"
              value={statementBalance}
              onChange={(e) => setStatementBalance(e.target.value)}
              className="sc-input"
            />
          </label>
        </section>
        </>
      )}

      {error && <p className="text-red-700">{error}</p>}
      {status && <p className="text-green-700">{status}</p>}

      {selectedAccount && bookBalance !== null && (
        <>
          <section className="grid gap-4 md:grid-cols-3">
            <div className="sc-card">
              <p className="text-sm text-gray-600">Saldo en libros al {shortDate(date)}</p>
              <p className="text-xl font-semibold">{money.format(bookBalance)}</p>
            </div>
            <div className="sc-card">
              <p className="text-sm text-gray-600">Saldo según extracto</p>
              <p className="text-xl font-semibold">{statementBalance ? money.format(extracto) : "—"}</p>
            </div>
            <div className="sc-card">
              <p className="text-sm text-gray-600">Diferencia</p>
              <p
                className={`text-xl font-semibold ${
                  diferencia === null ? "" : Math.abs(diferencia) < 0.005 ? "text-green-700" : "text-red-700"
                }`}
              >
                {diferencia === null ? "—" : money.format(diferencia)}
              </p>
              <p className="text-xs text-gray-600">
                {diferencia === null
                  ? "Ingresa el saldo del extracto"
                  : Math.abs(diferencia) < 0.005
                    ? "Cuadra con el extracto"
                    : "Revisa los movimientos sin conciliar"}
              </p>
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl">Movimientos sin conciliar</h2>
              <button type="button" onClick={markSelected} disabled={selected.size === 0} className="sc-btn-primary">
                Marcar {selected.size} como conciliados
              </button>
            </div>
            {pending.length === 0 ? (
              <p className="text-gray-600">No hay movimientos pendientes hasta esa fecha.</p>
            ) : (
              <>
                <div className="sc-card sc-table-box p-0">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="text-center">
                        <span className="sr-only">Marcar</span>
                      </th>
                      <th className="text-center">Fecha</th>
                      <th className="text-left">Descripción</th>
                      <th className="text-right">Entrada</th>
                      <th className="text-right">Salida</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((p) => (
                      <tr key={p.id}>
                        <td className="text-center">
                          <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Marcar ${p.journal_entries?.description ?? "movimiento"} como conciliado`} />
                        </td>
                        <td className="text-center">{p.journal_entries?.entry_date ? shortDate(p.journal_entries.entry_date) : ""}</td>
                        <td>{p.journal_entries?.description}</td>
                        <td className="text-right">{Number(p.debit) > 0 ? money.format(Number(p.debit)) : ""}</td>
                        <td className="text-right">{Number(p.credit) > 0 ? money.format(Number(p.credit)) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <p className="text-sm text-gray-600">
                  Pendientes sin marcar: {money.format(pendingNet)} (neto de entradas menos salidas)
                </p>
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
