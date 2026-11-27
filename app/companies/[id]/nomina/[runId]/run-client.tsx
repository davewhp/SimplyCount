"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { formatDate, formatPeriod, todayBogota } from "@/lib/payroll/dates";
import {
  generateGenericCsv,
  generatePab,
  nitCheckDigit,
  pabFileName,
  type DocType,
  type ExcludedLine,
  type PaymentLine,
} from "@/lib/payroll/bank-files";
import InfoTip from "@/components/info-tip";
import { SummaryStrip } from "@/components/panel";
import { downloadPlainFile } from "@/lib/descargas";
import { Breakdown, RUN_STATUS, itemToBreakdown } from "@/components/payroll-ui";

type Run = {
  id: string;
  period_start: string;
  period_end: string;
  payment_date: string;
  periodicity: string;
  status: "draft" | "posted" | "paid" | "voided";
  employees_count: number;
  total_earned: number;
  total_deductions: number;
  total_net: number;
  total_employer: number;
  total_provisions: number;
  total_cost: number;
};
type Item = Record<string, unknown> & {
  id: string;
  employee_name: string;
  doc_type: DocType;
  doc_number: string;
  email: string | null;
  bank_id: string | null;
  account_type: "ahorros" | "corriente" | null;
  account_number: string | null;
  net_pay: number;
  total_earned: number;
  total_deductions: number;
  total_cost: number;
  days: number;
};
type Treasury = { id: string; name: string; kind: string };
type Settings = {
  payer_treasury_id: string | null;
  payer_account_number: string | null;
  payer_account_type: "ahorros" | "corriente" | null;
  nit_with_check_digit: boolean;
};

const MONTHS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

export default function RunClient({ companyId, runId }: { companyId: string; runId: string }) {
  const router = useRouter();
  const [run, setRun] = useState<Run | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [banks, setBanks] = useState<Record<string, { name: string; ach_code: string | null }>>({});
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [company, setCompany] = useState<{ name: string; nit: string } | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Pago
  const [payTreasury, setPayTreasury] = useState("");
  const [payDate, setPayDate] = useState(todayBogota);

  // Archivo para el banco
  const [format, setFormat] = useState<"pab" | "csv">("pab");
  const [payerAccount, setPayerAccount] = useState("");
  const [payerType, setPayerType] = useState<"ahorros" | "corriente">("corriente");
  const [sequence, setSequence] = useState("A1");
  const [application, setApplication] = useState<"I" | "M" | "N" | "">("I");
  const [applyDate, setApplyDate] = useState("");
  const [fileResult, setFileResult] = useState<{ count: number; total: number; excluded: ExcludedLine[] } | null>(null);

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: u } = await supabase.auth.getUser();
    return Promise.all([
      supabase.from("payroll_runs").select("*").eq("id", runId).maybeSingle(),
      supabase.from("payroll_items").select("*").eq("run_id", runId).order("employee_name"),
      supabase.from("banks").select("id, name, ach_code"),
      supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
      supabase
        .from("payroll_settings")
        .select("payer_treasury_id, payer_account_number, payer_account_type, nit_with_check_digit")
        .eq("company_id", companyId)
        .maybeSingle(),
      supabase.from("companies").select("name, nit").eq("id", companyId).single(),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", u.user?.id ?? "").maybeSingle(),
    ]);
  }

  function apply([runRes, itemsRes, banksRes, trRes, setRes, compRes, memRes]: Awaited<ReturnType<typeof fetchAll>>) {
    if (runRes.error || !runRes.data) {
      setError(runRes.error?.message ?? "No se encontró la liquidación.");
      return;
    }
    const r = runRes.data as Run;
    setRun(r);
    setItems((itemsRes.data ?? []) as Item[]);
    setBanks(Object.fromEntries((banksRes.data ?? []).map((b) => [b.id, { name: b.name, ach_code: b.ach_code }])));
    const trs = (trRes.data ?? []) as Treasury[];
    setTreasury(trs);
    const st = setRes.data as Settings | null;
    setSettings(st);
    setCompany(compRes.data as { name: string; nit: string });
    setCanWrite(memRes.data?.role === "owner" || memRes.data?.role === "accountant");
    setPayTreasury((prev) => prev || st?.payer_treasury_id || trs.find((t) => t.kind !== "caja")?.id || "");
    setPayerAccount((prev) => prev || st?.payer_account_number || "");
    setPayerType(st?.payer_account_type ?? "corriente");
    setApplyDate((prev) => prev || (r.payment_date < todayBogota() ? todayBogota() : r.payment_date));
  }

  useEffect(() => {
    let active = true;
    fetchAll().then((res) => {
      if (active) apply(res);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, runId]);

  async function rpc(name: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc(name, args);
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return false;
    }
    setStatus(ok);
    apply(await fetchAll());
    return true;
  }

  function paymentLines(): PaymentLine[] {
    if (!run) return [];
    const [, m] = run.period_end.split("-").map(Number);
    const reference = `NOMINA ${MONTHS[m - 1]} ${run.period_end.slice(0, 4)}`;
    return items.map((it) => ({
      docType: it.doc_type,
      docNumber: it.doc_number,
      name: it.employee_name,
      bankCode: it.bank_id ? banks[it.bank_id]?.ach_code ?? null : null,
      bankName: it.bank_id ? banks[it.bank_id]?.name ?? null : null,
      accountType: it.account_type,
      accountNumber: it.account_number,
      amount: Number(it.net_pay),
      email: it.email,
      reference,
    }));
  }

  function payerNit() {
    const raw = company?.nit ?? "";
    const [base, dv] = raw.split("-");
    const digits = (base ?? "").replace(/\D/g, "");
    if (!settings?.nit_with_check_digit) return digits;
    return digits + (dv?.replace(/\D/g, "") || String(nitCheckDigit(digits)));
  }

  async function handleFile() {
    setError(null);
    setFileResult(null);
    try {
      if (format === "pab") {
        if (!payerAccount.replace(/\D/g, "")) throw new Error("Escribe el número de la cuenta Bancolombia que se debita.");
        if (!applyDate || applyDate < todayBogota()) throw new Error("La fecha de aplicación debe ser hoy o una fecha futura.");
        const res = generatePab(
          {
            payerNit: payerNit(),
            payerAccount,
            payerAccountType: payerType,
            purpose: "NOMINA",
            sequence,
            application,
            transmissionDate: todayBogota(),
            applicationDate: applyDate,
          },
          paymentLines(),
        );
        // El banco exige el formato exacto: sin leyenda adentro, pero queda en la bitácora con su código
        const saved = await downloadPlainFile(
          companyId,
          {
            module: "nomina",
            title: "Archivo plano de nómina para Bancolombia (PAB)",
            detail: `${run ? formatPeriod(run.period_start, run.period_end) : "Nómina"} · ${res.included.length} ${res.included.length === 1 ? "pago" : "pagos"} · ${money(res.total)}`,
            meta: { nomina: runId, aplicacion: applyDate },
          },
          { name: pabFileName(payerNit(), new Date()), content: res.content, type: "text/plain" },
        );
        if (saved.error) throw new Error(saved.error);
        setFileResult({ count: res.included.length, total: res.total, excluded: res.excluded });
        const account = payerAccount.replace(/\D/g, "");
        if (canWrite && (account !== settings?.payer_account_number || payerType !== settings?.payer_account_type)) {
          const supabase = createSupabaseBrowserClient();
          supabase
            .from("payroll_settings")
            .upsert({ company_id: companyId, payer_account_number: account, payer_account_type: payerType })
            .then(({ error: upError }) => {
              if (!upError) setSettings((prev) => ({ ...(prev ?? { payer_treasury_id: null, nit_with_check_digit: false }), payer_account_number: account, payer_account_type: payerType }));
            });
        }
      } else {
        const res = generateGenericCsv(paymentLines());
        if (res.included.length === 0) throw new Error("No hay pagos válidos para el archivo");
        const saved = await downloadPlainFile(
          companyId,
          {
            module: "nomina",
            title: "Archivo de pagos de nómina (CSV)",
            detail: `${run ? formatPeriod(run.period_start, run.period_end) : "Nómina"} · ${res.included.length} ${res.included.length === 1 ? "pago" : "pagos"} · ${money(res.total)}`,
            meta: { nomina: runId },
          },
          { name: `pagos-nomina-${run?.period_end}-descargado-${todayBogota()}.csv`, content: res.content, type: "text/csv;charset=utf-8" },
        );
        if (saved.error) throw new Error(saved.error);
        setFileResult({ count: res.included.length, total: res.total, excluded: res.excluded });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el archivo.");
    }
  }

  if (!run) {
    return (
      <main className="sc-page gap-6">
        {error ? <p className="text-red-700">{error}</p> : <p className="text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const st = RUN_STATUS[run.status];
  const cashAccounts = treasury.filter((t) => t.kind !== "caja");

  return (
    <main className="sc-page gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Nómina del {formatPeriod(run.period_start, run.period_end)}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
            <span className="sc-tag" data-status={st.key}>
              {st.label}
            </span>
            Pago el {formatDate(run.payment_date)} · {run.employees_count} empleado(s) · nómina {run.periodicity}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {run.status !== "voided" && (
            <Link href={`/companies/${companyId}/nomina/${run.id}/desprendibles`} className="sc-btn">
              Desprendibles de pago
            </Link>
          )}
          {canWrite && run.status === "draft" && (
            <>
              <Link href={`/companies/${companyId}/nomina/${run.id}/editar`} className="sc-btn">
                Editar
              </Link>
              <button
                type="button"
                disabled={busy}
                className="sc-btn"
                onClick={async () => {
                  if (!window.confirm("¿Eliminar este borrador de liquidación?")) return;
                  const ok = await rpc("delete_payroll_run", { p_run_id: run.id }, "Borrador eliminado.");
                  if (ok) router.push(`/companies/${companyId}/nomina`);
                }}
              >
                Eliminar
              </button>
              <button
                type="button"
                disabled={busy}
                className="sc-btn-primary"
                onClick={() =>
                  rpc(
                    "post_payroll_run",
                    { p_run_id: run.id },
                    "Liquidación contabilizada: el asiento de nómina quedó en Asientos.",
                  )
                }
              >
                Contabilizar
              </button>
            </>
          )}
          {canWrite && (run.status === "posted" || run.status === "paid") && (
            <button
              type="button"
              disabled={busy}
              className="sc-btn"
              onClick={() => {
                if (
                  !window.confirm(
                    "¿Anular esta liquidación? Se crean asientos inversos de la nómina y de su pago, y el periodo queda libre para liquidarlo de nuevo.",
                  )
                )
                  return;
                rpc("void_payroll_run", { p_run_id: run.id, p_date: todayBogota() }, "Liquidación anulada con sus asientos inversos.");
              }}
            >
              Anular
            </button>
          )}
        </div>
      </header>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      <SummaryStrip
        items={[
          { label: "Devengado", value: money(Number(run.total_earned)), icon: "money" },
          { label: "Deducciones", value: money(Number(run.total_deductions)), icon: "down" },
          { label: "Neto a pagar", value: money(Number(run.total_net)), icon: "people" },
          {
            label: "Costo total",
            value: money(Number(run.total_cost)),
            icon: "cost",
            hint: `Aportes ${money(Number(run.total_employer))} · provisiones ${money(Number(run.total_provisions))}`,
          },
        ]}
      />

      {canWrite && run.status === "posted" && (
        <section className="sc-card flex flex-col gap-3">
          <h2 className="flex items-center text-xl">
            Registrar el pago
            <InfoTip>
              Crea el asiento que salda «Salarios por pagar» contra la cuenta de donde salió el dinero. No registres
              además una salida de «Pago de nómina» en Tesorería: sería un pago doble.
            </InfoTip>
          </h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="sc-field-label">
              Cuenta de donde sale el dinero
              <select value={payTreasury} onChange={(e) => setPayTreasury(e.target.value)} className="sc-input">
                <option value="">Elige una cuenta…</option>
                {treasury.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field-label">
              Fecha del pago
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="sc-input" />
            </label>
            <button
              type="button"
              disabled={busy || !payTreasury}
              className="sc-btn-primary"
              onClick={() =>
                rpc(
                  "pay_payroll_run",
                  { p_run_id: run.id, p_treasury_id: payTreasury, p_date: payDate },
                  "Pago registrado: el saldo de la cuenta en Tesorería ya lo refleja.",
                )
              }
            >
              Registrar pago de {money(Number(run.total_net))}
            </button>
          </div>
        </section>
      )}

      {(run.status === "posted" || run.status === "paid") && (
        <section className="sc-card flex flex-col gap-3">
          <h2 className="flex items-center text-xl">
            Archivo para el banco
            <InfoTip>
              Bancolombia (PAB): súbelo en la Sucursal Virtual Empresas, en Pagos con archivo plano, tipo «Formato 2003 –
              Pago de nómina». El banco lo valida antes de pagar. El archivo genérico (CSV) sirve como base para otros
              bancos.
            </InfoTip>
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="sc-field-label">
              Formato
              <select value={format} onChange={(e) => setFormat(e.target.value as "pab" | "csv")} className="sc-input">
                <option value="pab">Bancolombia (PAB)</option>
                <option value="csv">Genérico (CSV para Excel)</option>
              </select>
            </label>
            {format === "pab" && (
              <>
                <div className="sc-field-label">
                  <span className="flex items-center">
                    Cuenta Bancolombia a debitar
                    <InfoTip>Número completo, hasta 11 dígitos. Se guarda en la configuración de nómina para la próxima vez.</InfoTip>
                  </span>
                  <input inputMode="numeric" value={payerAccount} onChange={(e) => setPayerAccount(e.target.value)} className="sc-input" />
                </div>
                <label className="sc-field-label">
                  Tipo de cuenta a debitar
                  <select value={payerType} onChange={(e) => setPayerType(e.target.value as "ahorros" | "corriente")} className="sc-input">
                    <option value="corriente">Corriente</option>
                    <option value="ahorros">Ahorros</option>
                  </select>
                </label>
                <div className="sc-field-label">
                  <span className="flex items-center">
                    Secuencia del envío
                    <InfoTip>Dos letras o números que identifican el archivo del día. Si mandas otro el mismo día, usa otra (A2, A3…).</InfoTip>
                  </span>
                  <input maxLength={2} value={sequence} onChange={(e) => setSequence(e.target.value.toUpperCase())} className="sc-input" />
                </div>
                <label className="sc-field-label">
                  Momento del pago
                  <select value={application} onChange={(e) => setApplication(e.target.value as "I" | "M" | "N" | "")} className="sc-input">
                    <option value="I">Inmediato</option>
                    <option value="M">Medio día</option>
                    <option value="N">Noche</option>
                    <option value="">Según la configuración del banco</option>
                  </select>
                </label>
                <label className="sc-field-label">
                  Fecha de aplicación
                  <input type="date" value={applyDate} onChange={(e) => setApplyDate(e.target.value)} className="sc-input" />
                </label>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={handleFile} className="sc-btn-primary">
              Descargar archivo
            </button>
            <span className="text-xs text-gray-600">
              NIT del pagador en el archivo: {payerNit() || "—"}
              {settings?.nit_with_check_digit ? " (con dígito de verificación)" : " (sin dígito de verificación)"}
            </span>
          </div>
          {fileResult && (
            <div className="text-sm">
              <p className="text-green-700">
                Archivo generado: {fileResult.count} pago(s) por {money(fileResult.total)}.
              </p>
              {fileResult.excluded.length > 0 && (
                <div className="sc-alert mt-2">
                  <p>Quedaron por fuera del archivo (págales por otro medio):</p>
                  <ul className="ml-4 list-disc">
                    {fileResult.excluded.map((x) => (
                      <li key={x.line.docNumber}>
                        {x.line.name}: {x.reason} ({money(x.line.amount)})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {run.status === "draft" && (
        <p className="sc-alert">
          Revisa el detalle y pulsa <strong>Contabilizar</strong>: así se crea el asiento de nómina y se habilitan el
          registro del pago y el archivo para el banco.
        </p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Detalle por empleado</h2>
        <div className="sc-card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Empleado</th>
                <th className="text-right">Días</th>
                <th className="text-right">Devengado</th>
                <th className="text-right">Deducciones</th>
                <th className="text-right">Neto</th>
                <th className="text-right">Costo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <Fragment key={it.id}>
                  <tr>
                    <td>
                      {it.employee_name}
                      <span className="sc-effect">
                        {it.account_number
                          ? `${it.bank_id ? banks[it.bank_id]?.name ?? "" : ""} ····${it.account_number.slice(-4)}`
                          : "Pago en efectivo"}
                      </span>
                    </td>
                    <td className="text-right">{Number(it.days)}</td>
                    <td className="text-right">{money(Number(it.total_earned))}</td>
                    <td className="text-right">{money(Number(it.total_deductions))}</td>
                    <td className="text-right">
                      <strong>{money(Number(it.net_pay))}</strong>
                    </td>
                    <td className="text-right">{money(Number(it.total_cost))}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="sc-link-btn"
                        aria-expanded={openId === it.id}
                        onClick={() => setOpenId(openId === it.id ? null : it.id)}
                      >
                        {openId === it.id ? "Ocultar" : "Detalle"}
                      </button>
                    </td>
                  </tr>
                  {openId === it.id && (
                    <tr className="sc-detail-row">
                      <td colSpan={7}>
                        <Breakdown r={itemToBreakdown(it)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {(run.status === "posted" || run.status === "paid") && (
          <p className="text-sm text-gray-600">
            El asiento de nómina está en{" "}
            <Link href={`/companies/${companyId}/entries`} className="underline">
              Asientos
            </Link>
            .{cashAccounts.length === 0 ? " Para registrar el pago, crea primero una cuenta bancaria en Tesorería." : ""}
          </p>
        )}
      </section>
    </main>
  );
}
