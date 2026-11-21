"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import EmptyState from "@/components/empty-state";

type Kind = "caja" | "banco" | "ahorros" | "billetera";
type Direction = "entrada" | "salida";

type Bank = { id: string; name: string; kind: "banco" | "sedpe" | "billetera" };
type Treasury = {
  id: string;
  kind: Kind;
  name: string;
  last4: string | null;
  account_id: string;
  banks: { name: string } | null;
};
type Concept = { id: string; code: string; name: string; direction: Direction };
type TrialRow = { account_id: string; balance: number };

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const KIND_LABEL: Record<Kind, string> = {
  caja: "Caja (efectivo)",
  banco: "Cuenta corriente",
  ahorros: "Cuenta de ahorros",
  billetera: "Billetera digital",
};

export default function TreasuryClient({ companyId }: { companyId: string }) {
  const router = useRouter();

  const [banks, setBanks] = useState<Bank[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Formulario: nueva cuenta
  const [kind, setKind] = useState<Kind>("banco");
  const [bankId, setBankId] = useState("");
  const [accountName, setAccountName] = useState("");
  const [last4, setLast4] = useState("");

  // Formulario: entrada o salida
  const [direction, setDirection] = useState<Direction>("entrada");
  const [treasuryId, setTreasuryId] = useState("");
  const [conceptId, setConceptId] = useState("");
  const [moveDate, setMoveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState("");
  const [moveDescription, setMoveDescription] = useState("");

  // Bancos que corresponden al tipo de cuenta elegido
  const banksForKind = useMemo(() => {
    if (kind === "caja") return [];
    const wanted = kind === "billetera" ? "billetera" : "banco";
    return banks.filter((b) => b.kind === wanted);
  }, [banks, kind]);

  const conceptsForDirection = useMemo(
    () => concepts.filter((c) => c.direction === direction),
    [concepts, direction],
  );

  async function loadAll() {
    const supabase = createSupabaseBrowserClient();
    const [banksRes, treasuryRes, conceptsRes, trialRes] = await Promise.all([
      supabase.from("banks").select("id, name, kind").order("name"),
      supabase
        .from("treasury_accounts")
        .select("id, kind, name, last4, account_id, banks(name)")
        .eq("company_id", companyId)
        .order("created_at"),
      supabase.from("movement_concepts").select("id, code, name, direction").order("name"),
      supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: null }),
    ]);

    if (banksRes.error || treasuryRes.error || conceptsRes.error || trialRes.error) {
      setError(
        banksRes.error?.message ??
          treasuryRes.error?.message ??
          conceptsRes.error?.message ??
          trialRes.error?.message ??
          "Error al cargar la tesorería",
      );
      return;
    }

    setBanks((banksRes.data as Bank[]) ?? []);
    setTreasury((treasuryRes.data as unknown as Treasury[]) ?? []);
    setConcepts((conceptsRes.data as Concept[]) ?? []);

    const map: Record<string, number> = {};
    for (const row of (trialRes.data as TrialRow[]) ?? []) {
      map[row.account_id] = Number(row.balance);
    }
    setBalances(map);

    // Alerta: si la configuración ya está lista y hoy no hay movimientos registrados
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    const { data: company } = await supabase
      .from("companies")
      .select("setup_completed")
      .eq("id", companyId)
      .single();
    if (company?.setup_completed) {
      const { data: todays } = await supabase
        .from("journal_entries")
        .select("id")
        .eq("company_id", companyId)
        .eq("entry_date", today)
        .eq("status", "posted")
        .limit(1);
      setAlert(
        (todays?.length ?? 0) === 0
          ? `Pendiente: registra los movimientos del día de hoy (${today}). Los saldos mostrados no incluyen lo que pase hoy.`
          : null,
      );
    }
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

  async function handleCreateAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("create_treasury_account", {
      p_company_id: companyId,
      p_kind: kind,
      p_bank_id: kind === "caja" ? null : bankId || null,
      p_name: accountName,
      p_last4: kind === "caja" ? null : last4 || null,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus("Cuenta de tesorería creada.");
    setAccountName("");
    setLast4("");
    setBankId("");
    loadAll();
  }

  async function handleMovement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("register_cash_movement", {
      p_company_id: companyId,
      p_treasury_id: treasuryId,
      p_concept_id: conceptId,
      p_date: moveDate,
      p_amount: Number(amount),
      p_description: moveDescription,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus(direction === "entrada" ? "Entrada registrada." : "Salida registrada.");
    setAmount("");
    setMoveDescription("");
    loadAll();
  }

  const selectedTreasury = treasury.find((t) => t.id === treasuryId);

  return (
    <main className="sc-page gap-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Tesorería</h1>
        <div className="flex gap-2">
          <Link href={`/companies/${companyId}/entries`} className="sc-btn">
            Asientos
          </Link>
          <Link href="/dashboard" className="sc-btn">
            Volver
          </Link>
        </div>
      </header>

      {alert && (
        <p className="sc-alert">{alert}</p>
      )}

      {/* Saldos de cuentas */}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Cuentas y saldos</h2>
        {treasury.length === 0 ? (
          <EmptyState title="Aún no tienes cuentas de tesorería">Crea una caja, una cuenta bancaria o una billetera para registrar entradas y salidas.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {treasury.map((t) => (
              <li key={t.id} className="sc-card flex items-center justify-between">
                <div>
                  <span className="font-medium">{t.name}</span>
                  <span className="ml-2 text-sm text-gray-600">
                    {KIND_LABEL[t.kind]}
                    {t.banks?.name ? ` · ${t.banks.name}` : ""}
                    {t.last4 ? ` · ****${t.last4}` : ""}
                  </span>
                </div>
                <span className="font-medium">{money.format(balances[t.account_id] ?? 0)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Entrada o salida de dinero */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Entrada o salida de dinero</h2>
        <form onSubmit={handleMovement} className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            Tipo de movimiento
            <select
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value as Direction);
                setConceptId("");
              }}
              className="sc-input"
            >
              <option value="entrada">Entrada de dinero</option>
              <option value="salida">Salida de dinero</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Concepto
            <select
              required
              value={conceptId}
              onChange={(e) => setConceptId(e.target.value)}
              className="sc-input"
            >
              <option value="">Selecciona...</option>
              {conceptsForDirection.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {concepts.find((c) => c.id === conceptId)?.code === "ING_CLI" && (
              <small className="text-gray-600">
                Si el pago corresponde a facturas, regístralo en{" "}
                <Link href={`/companies/${companyId}/ventas/cobros/nuevo`} className="underline">
                  Ventas › Cobros
                </Link>{" "}
                para que la cartera baje sola.
              </small>
            )}
          </label>
          <label className="flex flex-col gap-1">
            {direction === "entrada" ? "Donde entró el dinero" : "De donde salió el dinero"}
            <select
              required
              value={treasuryId}
              onChange={(e) => setTreasuryId(e.target.value)}
              className="sc-input"
            >
              <option value="">Selecciona una cuenta...</option>
              {treasury.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Fecha
            <input
              type="date"
              required
              value={moveDate}
              onChange={(e) => setMoveDate(e.target.value)}
              className="sc-input"
            />
          </label>
          <label className="flex flex-col gap-1">
            Monto (COP)
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="sc-input"
            />
          </label>
          <label className="flex flex-col gap-1">
            Detalle (opcional)
            <input
              value={moveDescription}
              onChange={(e) => setMoveDescription(e.target.value)}
              className="sc-input"
            />
          </label>
          <button
            type="submit"
            disabled={saving || !selectedTreasury}
            className="sc-btn-primary sm:col-span-2"
          >
            {saving ? "Registrando..." : direction === "entrada" ? "Registrar entrada" : "Registrar salida"}
          </button>
        </form>
      </section>

      {/* Crear cuenta de tesorería */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Nueva cuenta de tesorería</h2>
        <form onSubmit={handleCreateAccount} className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            Tipo
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Kind);
                setBankId("");
              }}
              className="sc-input"
            >
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          {kind !== "caja" && (
            <label className="flex flex-col gap-1">
              {kind === "billetera" ? "Billetera" : "Banco"}
              <select
                required
                value={bankId}
                onChange={(e) => setBankId(e.target.value)}
                className="sc-input"
              >
                <option value="">Selecciona...</option>
                {banksForKind.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            Nombre de la cuenta
            <input
              required
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder={kind === "caja" ? "Caja principal" : "Cuenta principal"}
              className="sc-input"
            />
          </label>
          {kind !== "caja" && (
            <label className="flex flex-col gap-1">
              Últimos 4 dígitos (opcional)
              <input
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                value={last4}
                onChange={(e) => setLast4(e.target.value)}
                className="sc-input"
              />
            </label>
          )}
          <button
            type="submit"
            disabled={saving}
            className="sc-input sm:col-span-2"
          >
            Crear cuenta
          </button>
        </form>
      </section>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}
    </main>
  );
}
