"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import InfoTip from "@/components/info-tip";
import { PayrollNav } from "@/components/payroll-ui";

type Treasury = { id: string; name: string; kind: string };

export default function ConfiguracionClient({ companyId }: { companyId: string }) {
  const [periodicity, setPeriodicity] = useState<"mensual" | "quincenal">("mensual");
  const [exonerated, setExonerated] = useState(true);
  const [payerTreasury, setPayerTreasury] = useState("");
  const [payerAccount, setPayerAccount] = useState("");
  const [payerType, setPayerType] = useState<"ahorros" | "corriente">("corriente");
  const [withDv, setWithDv] = useState(false);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: u } = await supabase.auth.getUser();
      const [setRes, trRes, memRes] = await Promise.all([
        supabase.from("payroll_settings").select("*").eq("company_id", companyId).maybeSingle(),
        supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", u.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      const s = setRes.data;
      if (s) {
        setPeriodicity(s.periodicity);
        setExonerated(s.exonerated);
        setPayerTreasury(s.payer_treasury_id ?? "");
        setPayerAccount(s.payer_account_number ?? "");
        setPayerType(s.payer_account_type ?? "corriente");
        setWithDv(s.nit_with_check_digit);
      }
      setTreasury(((trRes.data ?? []) as Treasury[]).filter((t) => t.kind !== "caja"));
      setCanWrite(memRes.data?.role === "owner" || memRes.data?.role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const account = payerAccount.replace(/\D/g, "");
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: upError } = await supabase.from("payroll_settings").upsert({
      company_id: companyId,
      periodicity,
      exonerated,
      payer_treasury_id: payerTreasury || null,
      payer_account_number: account || null,
      payer_account_type: account ? payerType : null,
      nit_with_check_digit: withDv,
      updated_at: new Date().toISOString(),
    });
    setSaving(false);
    if (upError) {
      setError(upError.message);
      return;
    }
    setStatus("Configuración guardada.");
  }

  return (
    <main className="sc-page gap-6">
      <PayrollNav companyId={companyId} />
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Configuración de nómina</h1>
        <p className="text-sm text-gray-600">Se aplica a las liquidaciones nuevas de esta empresa.</p>
      </header>

      {loaded && (
        <form onSubmit={handleSave} className="sc-card flex flex-col gap-5">
          <fieldset className="sc-fieldset" disabled={!canWrite}>
            <legend>Liquidación</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sc-field-label">
                <span className="flex items-center">
                  Periodicidad de pago
                  <InfoTip>Cada cuánto se le paga a los empleados. Define los periodos que se sugieren al liquidar.</InfoTip>
                </span>
                <select value={periodicity} onChange={(e) => setPeriodicity(e.target.value as "mensual" | "quincenal")} className="sc-input">
                  <option value="mensual">Mensual</option>
                  <option value="quincenal">Quincenal</option>
                </select>
              </div>
              <div className="flex items-end">
                <span className="flex items-center text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={exonerated} onChange={(e) => setExonerated(e.target.checked)} />
                    Exonerada de aportes (art. 114-1 E.T.)
                  </label>
                  <InfoTip>
                    Las sociedades declarantes de renta no pagan salud de la empresa (8,5 %), ICBF ni SENA por quienes ganan
                    menos de 10 salarios mínimos. Si tu empresa no cumple esa condición, desmárcalo. Ante la duda, consúltalo
                    con tu contador.
                  </InfoTip>
                </span>
              </div>
            </div>
          </fieldset>

          <fieldset className="sc-fieldset" disabled={!canWrite}>
            <legend>Pago por banco</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sc-field-label">
                <span className="flex items-center">
                  Cuenta de Tesorería que paga la nómina
                  <InfoTip>Se propone al registrar el pago de cada liquidación.</InfoTip>
                </span>
                <select value={payerTreasury} onChange={(e) => setPayerTreasury(e.target.value)} className="sc-input">
                  <option value="">Sin definir</option>
                  {treasury.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sc-field-label">
                <span className="flex items-center">
                  Número completo de esa cuenta
                  <InfoTip>Lo pide el archivo plano del banco (en Bancolombia, hasta 11 dígitos). En Tesorería solo guardamos los últimos 4.</InfoTip>
                </span>
                <input inputMode="numeric" value={payerAccount} onChange={(e) => setPayerAccount(e.target.value)} className="sc-input" />
              </div>
              <label className="sc-field-label">
                Tipo de cuenta
                <select value={payerType} onChange={(e) => setPayerType(e.target.value as "ahorros" | "corriente")} className="sc-input">
                  <option value="corriente">Corriente</option>
                  <option value="ahorros">Ahorros</option>
                </select>
              </label>
              <div className="flex items-end">
                <span className="flex items-center text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={withDv} onChange={(e) => setWithDv(e.target.checked)} />
                    Incluir el dígito de verificación en el NIT
                  </label>
                  <InfoTip>Depende del convenio con tu banco. Si el banco rechaza el archivo por el NIT, cambia esta opción.</InfoTip>
                </span>
              </div>
            </div>
          </fieldset>

          {canWrite ? (
            <button type="submit" disabled={saving} className="sc-btn-primary w-fit">
              {saving ? "Guardando..." : "Guardar configuración"}
            </button>
          ) : (
            <p className="text-sm text-gray-600">Solo el dueño o el contador pueden cambiar esta configuración.</p>
          )}
          {status && <p className="text-green-700">{status}</p>}
          {error && <p className="text-red-700">{error}</p>}
        </form>
      )}
    </main>
  );
}
