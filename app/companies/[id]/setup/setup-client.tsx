"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Kind = "caja" | "banco" | "ahorros" | "billetera";
type Bank = { id: string; name: string; kind: "banco" | "sedpe" | "billetera" };
type AccountDraft = {
  key: number;
  kind: Kind;
  bankId: string;
  name: string;
  last4: string;
  balance: string;
};

const KIND_LABEL: Record<Kind, string> = {
  caja: "Caja (efectivo)",
  banco: "Cuenta corriente",
  ahorros: "Cuenta de ahorros",
  billetera: "Billetera digital",
};

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" });
const toCents = (v: string) => Math.round((Number(v) || 0) * 100);

// Día anterior a hoy en zona Bogotá, formato YYYY-MM-DD
function yesterdayBogota(): string {
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const d = new Date(`${todayStr}T12:00:00-05:00`);
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
}

export default function SetupClient({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [cutoff, setCutoff] = useState(() => yesterdayBogota());
  const [accounts, setAccounts] = useState<AccountDraft[]>([
    { key: 1, kind: "caja", bankId: "", name: "Caja principal", last4: "", balance: "" },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const total = useMemo(
    () => accounts.reduce((sum, a) => sum + toCents(a.balance), 0),
    [accounts],
  );

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      const { data: company } = await supabase
        .from("companies")
        .select("setup_completed")
        .eq("id", companyId)
        .single();
      if (company?.setup_completed) {
        router.replace(`/companies/${companyId}/treasury`);
        return;
      }
      const { data: bankRows } = await supabase.from("banks").select("id, name, kind").order("name");
      setBanks((bankRows as Bank[]) ?? []);
    });
  }, [companyId, router]);

  function banksFor(kind: Kind) {
    if (kind === "caja") return [];
    const wanted = kind === "billetera" ? "billetera" : "banco";
    return banks.filter((b) => b.kind === wanted);
  }

  function updateAccount(key: number, patch: Partial<AccountDraft>) {
    setAccounts((prev) => prev.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  }

  function addAccount() {
    setAccounts((prev) => [
      ...prev,
      { key: nextKey, kind: "banco", bankId: "", name: "", last4: "", balance: "" },
    ]);
    setNextKey((k) => k + 1);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    for (const a of accounts) {
      if (!a.name.trim()) {
        setError("Cada cuenta necesita un nombre.");
        return;
      }
      if (a.kind !== "caja" && !a.bankId) {
        setError(`Selecciona el banco o billetera de "${a.name}".`);
        return;
      }
      if (toCents(a.balance) < 0) {
        setError(`El saldo de "${a.name}" no puede ser negativo.`);
        return;
      }
    }

    const payload = accounts.map((a) => ({
      kind: a.kind,
      bank_id: a.kind === "caja" ? null : a.bankId,
      name: a.name.trim(),
      last4: a.kind === "caja" ? null : a.last4 || null,
      balance: toCents(a.balance) / 100,
    }));

    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("complete_company_setup", {
      p_company_id: companyId,
      p_cutoff_date: cutoff,
      p_accounts: payload,
    });
    setSaving(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    router.push(`/companies/${companyId}/treasury`);
  }

  return (
    <main className="sc-page gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Configuración inicial</h1>
        <p className="text-gray-600">
          Registra tus cuentas y su saldo a la fecha de corte. Los movimientos de hoy los registras después.
        </p>
        <p className="text-sm text-gray-600">
          Paso 4 de 4 · Cuentas y saldos.{" "}
          <Link className="sc-cell-link" href={`/companies/${companyId}/perfil-tributario`}>
            Ver el perfil tributario (pasos 1 a 3)
          </Link>
        </p>
      </header>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <label className="flex flex-col gap-1">
          Fecha de corte de los saldos
          <input
            type="date"
            required
            value={cutoff}
            onChange={(e) => setCutoff(e.target.value)}
            className="sc-input"
          />
          <span className="text-sm text-gray-600">Debe ser anterior a hoy.</span>
        </label>

        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-medium">Cuentas de tesorería</h2>
          {accounts.map((a, index) => (
            <div key={a.key} className="sc-card grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                Tipo
                <select
                  value={a.kind}
                  onChange={(e) => updateAccount(a.key, { kind: e.target.value as Kind, bankId: "" })}
                  className="sc-input"
                >
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              {a.kind !== "caja" && (
                <label className="flex flex-col gap-1">
                  {a.kind === "billetera" ? "Billetera" : "Banco"}
                  <select
                    value={a.bankId}
                    onChange={(e) => updateAccount(a.key, { bankId: e.target.value })}
                    className="sc-input"
                  >
                    <option value="">Selecciona...</option>
                    {banksFor(a.kind).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1">
                Nombre
                <input
                  value={a.name}
                  onChange={(e) => updateAccount(a.key, { name: e.target.value })}
                  placeholder={index === 0 ? "Caja principal" : "Nombre de la cuenta"}
                  className="sc-input"
                />
              </label>
              {a.kind !== "caja" && (
                <label className="flex flex-col gap-1">
                  Últimos 4 dígitos (opcional)
                  <input
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    value={a.last4}
                    onChange={(e) => updateAccount(a.key, { last4: e.target.value })}
                    className="sc-input"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1 sm:col-span-2">
                Saldo a la fecha de corte (COP)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={a.balance}
                  onChange={(e) => updateAccount(a.key, { balance: e.target.value })}
                  className="sc-input"
                />
              </label>
              {accounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setAccounts((prev) => prev.filter((x) => x.key !== a.key))}
                  className="sc-input sm:col-span-2"
                >
                  Quitar cuenta
                </button>
              )}
            </div>
          ))}

          <button type="button" onClick={addAccount} className="sc-input">
            Agregar otra cuenta
          </button>
          <p className="text-sm text-gray-600">Total de saldos: {money.format(total / 100)}</p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="sc-btn-primary"
        >
          {saving ? "Guardando..." : "Completar configuración"}
        </button>
      </form>

      {error && <p className="text-red-700">{error}</p>}
    </main>
  );
}
