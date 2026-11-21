"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import EmptyState from "@/components/empty-state";

type Account = { id: string; code: string; name: string };
type Line = { accountId: string; debit: string; credit: string };
type EntryRow = {
  id: string;
  entry_date: string;
  description: string;
  status: "draft" | "posted" | "voided";
  is_opening: boolean;
  reversal_of: string | null;
  reversed_by: string | null;
  journal_lines: {
    debit: number;
    credit: number;
    accounts: { code: string; name: string } | null;
  }[];
};

const emptyLine = (): Line => ({ accountId: "", debit: "", credit: "" });
const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
// Trabajamos en centavos enteros para evitar errores de punto flotante
const toCents = (value: string) => Math.round((Number(value) || 0) * 100);

export default function EntriesClient({ companyId }: { companyId: string }) {
  const router = useRouter();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine(), emptyLine()]);
  const [postNow, setPostNow] = useState(true);
  const [isOpening, setIsOpening] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const totals = useMemo(() => {
    const debit = lines.reduce((sum, l) => sum + toCents(l.debit), 0);
    const credit = lines.reduce((sum, l) => sum + toCents(l.credit), 0);
    return { debit, credit, balanced: debit > 0 && debit === credit };
  }, [lines]);

  async function loadAll() {
    const supabase = createSupabaseBrowserClient();
    const [accRes, entRes] = await Promise.all([
      supabase.from("accounts").select("id, code, name").eq("company_id", companyId).order("code"),
      supabase
        .from("journal_entries")
        .select(
          "id, entry_date, description, status, is_opening, reversal_of, reversed_by, journal_lines(debit, credit, accounts(code, name))",
        )
        .eq("company_id", companyId)
        .order("entry_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

    if (accRes.error) {
      setError(`No se pudieron cargar las cuentas: ${accRes.error.message}`);
      return;
    }
    if (entRes.error) {
      setError(`No se pudieron cargar los asientos: ${entRes.error.message}`);
      return;
    }
    // Solo cuentas imputables (código de 4 dígitos o más)
    setAccounts((accRes.data ?? []).filter((a) => a.code.length >= 4));
    setEntries((entRes.data as unknown as EntryRow[]) ?? []);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      loadAll();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, router]);

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);

    // Cada línea con importe debe tener cuenta, y solo débito o solo crédito
    for (const l of lines) {
      const hasAmount = toCents(l.debit) > 0 || toCents(l.credit) > 0;
      if (!hasAmount && !l.accountId) continue;
      if (!l.accountId) {
        setError("Cada línea con importe necesita una cuenta.");
        return;
      }
      if ((toCents(l.debit) > 0) === (toCents(l.credit) > 0)) {
        setError("Cada línea debe tener débito o crédito, no ambos ni ninguno.");
        return;
      }
    }

    if (!totals.balanced) {
      setError("Débitos y créditos deben ser iguales y mayores a cero.");
      return;
    }

    const payloadLines = lines
      .filter((l) => l.accountId)
      .map((l) => ({
        account_id: l.accountId,
        debit: toCents(l.debit) / 100,
        credit: toCents(l.credit) / 100,
      }));

    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("create_journal_entry", {
      p_company_id: companyId,
      p_entry_date: entryDate,
      p_description: description,
      p_lines: payloadLines,
      p_post: isOpening ? true : postNow,
      p_is_opening: isOpening,
    });
    setSaving(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus(
      isOpening
        ? "Asiento de apertura contabilizado."
        : postNow
          ? "Asiento contabilizado."
          : "Borrador guardado.",
    );
    setIsOpening(false);
    setDescription("");
    setLines([emptyLine(), emptyLine()]);
    loadAll();
  }

  // Anula un asiento creando su inverso; el original queda en el libro, marcado como anulado
  async function handleReverse(en: EntryRow) {
    const ok = window.confirm(
      `¿Anular el asiento "${en.description}"? Se creará un asiento inverso con fecha de hoy. El original queda en el libro.`,
    );
    if (!ok) return;

    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    const { error: revError } = await supabase.rpc("reverse_journal_entry", {
      p_entry_id: en.id,
      p_date: today,
      p_reason: null,
    });
    if (revError) {
      setError(revError.message);
      return;
    }
    setStatus("Asiento anulado con su asiento inverso.");
    loadAll();
  }

  return (
    <main className="sc-page gap-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Asientos contables</h1>
        <div className="flex gap-2">
          <Link href={`/companies/${companyId}/reports`} className="sc-btn">
            Balance y mayor
          </Link>
          <Link href="/dashboard" className="sc-btn">
            Volver
          </Link>
        </div>
      </header>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Nuevo asiento</h2>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              Fecha
              <input
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="sc-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              Descripción
              <input
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="sc-input"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2">
            {lines.map((line, i) => (
              <div key={i} className="grid grid-cols-12 items-center gap-2">
                <select
                  value={line.accountId}
                  onChange={(e) => updateLine(i, { accountId: e.target.value })}
                  className="sc-input col-span-6"
                >
                  <option value="">Cuenta...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Débito"
                  value={line.debit}
                  onChange={(e) => updateLine(i, { debit: e.target.value, credit: "" })}
                  className="sc-input col-span-2"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Crédito"
                  value={line.credit}
                  onChange={(e) => updateLine(i, { credit: e.target.value, debit: "" })}
                  className="sc-input col-span-2"
                />
                <button
                  type="button"
                  onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                  disabled={lines.length <= 2}
                  className="sc-btn col-span-2"
                >
                  Quitar
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, emptyLine()])}
              className="sc-input"
            >
              Agregar línea
            </button>
            <div className={`text-sm ${totals.balanced ? "text-green-700" : "text-red-700"}`}>
              Débitos {money.format(totals.debit / 100)} · Créditos {money.format(totals.credit / 100)}
              {totals.balanced ? " · cuadrado" : " · no cuadra"}
            </div>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isOpening}
              onChange={(e) => setIsOpening(e.target.checked)}
            />
            Es el asiento de apertura (saldos iniciales, solo cuentas de balance, se contabiliza de inmediato)
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isOpening ? true : postNow}
              disabled={isOpening}
              onChange={(e) => setPostNow(e.target.checked)}
            />
            Contabilizar ahora (si lo desmarcas, queda como borrador)
          </label>

          <button
            type="submit"
            disabled={saving}
            className="sc-btn-primary"
          >
            {saving ? "Guardando..." : postNow ? "Contabilizar asiento" : "Guardar borrador"}
          </button>
        </form>
        {status && <p className="text-green-700">{status}</p>}
        {error && <p className="text-red-700">{error}</p>}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Asientos registrados</h2>
        {entries.length === 0 ? (
          <EmptyState title="Aún no hay asientos">Registra el primero con el formulario de arriba.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {entries.map((en) => (
              <li key={en.id} className="sc-card">
                <div className="flex justify-between">
                  <span className="font-medium">
                    {en.entry_date} · {en.description}
                    {en.is_opening && (
                      <span className="sc-tag ml-2">Apertura</span>
                    )}
                    {en.reversed_by && <span className="sc-tag ml-2">Anulado</span>}
                    {en.reversal_of && <span className="sc-tag ml-2">Anulación</span>}
                  </span>
                  <span className="flex items-center gap-3 text-sm text-gray-600">
                    {en.status}
                    {en.status === "posted" && !en.is_opening && !en.reversed_by && !en.reversal_of && (
                      <button type="button" onClick={() => handleReverse(en)} className="sc-btn text-sm">
                        Anular
                      </button>
                    )}
                  </span>
                </div>
                <table className="mt-2 w-full text-sm">
                  <tbody>
                    {en.journal_lines.map((jl, idx) => (
                      <tr key={idx}>
                        <td>
                          {jl.accounts?.code} {jl.accounts?.name}
                        </td>
                        <td className="text-right">{jl.debit > 0 ? money.format(jl.debit) : ""}</td>
                        <td className="text-right">{jl.credit > 0 ? money.format(jl.credit) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
