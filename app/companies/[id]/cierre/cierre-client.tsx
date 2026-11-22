"use client";

// Cierre de mes: revisa lo que suele quedar pendiente y bloquea el periodo para que nadie registre,
// cambie ni anule nada con esa fecha o antes. Solo el dueño puede reabrir.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { addDays, shortDate } from "@/lib/ventas/calc";
import { PanelHead } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";

type Check = { key: string; ok: boolean; blocking?: boolean; title: string; detail: string; href?: string; action?: string };
type Closing = { id: string; action: "close" | "reopen"; closed_through: string | null; previous: string | null; note: string | null; created_by: string; created_at: string };

const lastDayBefore = (iso: string) => addDays(`${iso.slice(0, 7)}-01`, -1);

export default function CierreClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [closed, setClosed] = useState<string | null>(null);
  const [cutoff, setCutoff] = useState<string | null>(null);
  const [date, setDate] = useState(lastDayBefore(today));
  const [note, setNote] = useState("");
  const [checks, setChecks] = useState<Check[]>([]);
  const [history, setHistory] = useState<Closing[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [role, setRole] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Empresa, historial y permisos
  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [comp, hist, mem, members] = await Promise.all([
        supabase.from("companies").select("closed_through, cutoff_date").eq("id", companyId).maybeSingle(),
        supabase.from("period_closings").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(12),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.rpc("list_company_members", { p_company_id: companyId }),
      ]);
      if (!active) return;
      const c = (comp.data?.closed_through as string | null) ?? null;
      setClosed(c);
      setCutoff((comp.data?.cutoff_date as string | null) ?? null);
      setHistory((hist.data as Closing[]) ?? []);
      setEmails(Object.fromEntries(((members.data as { user_id: string; email: string }[] | null) ?? []).map((m) => [m.user_id, m.email])));
      setRole((mem.data?.role as string | undefined) ?? null);
      if (c && lastDayBefore(today) <= c) setDate(today);
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, reload, today]);

  // Lista de chequeo hasta la fecha elegida
  useEffect(() => {
    if (!loaded || !date) return;
    let active = true;
    (async () => {
      setChecking(true);
      const supabase = createSupabaseBrowserClient();
      const base = `/companies/${companyId}`;
      const from = closed ? addDays(closed, 1) : cutoff ?? "1900-01-01";
      const [drafts, sDrafts, pDrafts, banks, payroll, runs, over90, rec] = await Promise.all([
        supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft").lte("entry_date", date),
        supabase.from("sales_invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft").lte("issue_date", date),
        supabase.from("purchase_invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft").lte("issue_date", date),
        supabase.from("treasury_accounts").select("account_id, name").eq("company_id", companyId).in("kind", ["banco", "ahorros"]),
        supabase.from("payroll_runs").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft").lte("period_end", date),
        supabase.from("impairment_runs").select("run_date").eq("company_id", companyId).order("run_date", { ascending: false }).limit(1),
        supabase.from("sales_invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "posted").lt("due_date", addDays(date, -90)),
        supabase.rpc("inventory_reconciliation", { p_company_id: companyId }),
      ]);
      const bankIds = ((banks.data as { account_id: string }[]) ?? []).map((b) => b.account_id);
      const unrec = bankIds.length
        ? await supabase
            .from("journal_lines")
            .select("id, journal_entries!inner(entry_date, status)", { count: "exact", head: true })
            .eq("company_id", companyId)
            .in("account_id", bankIds)
            .is("reconciled_on", null)
            .gte("journal_entries.entry_date", from)
            .lte("journal_entries.entry_date", date)
            .eq("journal_entries.status", "posted")
        : { count: 0 };
      if (!active) return;
      const n = (r: { count: number | null }) => r.count ?? 0;
      const lastRun = (runs.data?.[0]?.run_date as string | undefined) ?? null;
      const r = (rec.data as { kardex_value: number; ledger_value: number }[] | null)?.[0];
      const diff = r ? Math.round(Number(r.ledger_value) - Number(r.kardex_value)) : 0;
      setChecks([
        {
          key: "drafts",
          ok: n(drafts) === 0,
          blocking: true,
          title: "Asientos en borrador",
          detail: n(drafts) ? `${n(drafts)} asiento(s) en borrador con fecha hasta el ${shortDate(date)}: contabilízalos o bórralos (no se puede cerrar así)` : "No hay borradores en el periodo",
          href: `${base}/entries`,
          action: "Revisar",
        },
        {
          key: "bank",
          ok: n(unrec) === 0,
          title: "Conciliación bancaria",
          detail: bankIds.length ? (n(unrec) ? `${n(unrec)} movimiento(s) de bancos sin conciliar en el periodo` : "Bancos conciliados con el extracto") : "No tienes cuentas de banco",
          href: `${base}/conciliacion`,
          action: "Conciliar",
        },
        { key: "payroll", ok: n(payroll) === 0, title: "Nómina", detail: n(payroll) ? `${n(payroll)} nómina(s) sin contabilizar` : "Nóminas del periodo contabilizadas", href: `${base}/nomina`, action: "Revisar" },
        {
          key: "impairment",
          ok: n(over90) === 0 || (lastRun !== null && lastRun >= `${date.slice(0, 7)}-01`),
          title: "Deterioro de cartera",
          detail: n(over90) === 0 ? "No hay facturas vencidas a más de 90 días" : lastRun ? `Último cálculo: ${shortDate(lastRun)}` : "Tienes cartera vencida a más de 90 días sin deterioro calculado",
          href: `${base}/ventas/cartera/deterioro`,
          action: "Calcular",
        },
        {
          key: "docs",
          ok: n(sDrafts) + n(pDrafts) === 0,
          title: "Facturas en borrador",
          detail: n(sDrafts) + n(pDrafts) ? `${n(sDrafts)} de venta y ${n(pDrafts)} de proveedor sin contabilizar` : "Todas las facturas del periodo están contabilizadas",
          href: n(pDrafts) ? `${base}/compras/facturas` : `${base}/ventas/facturas`,
          action: "Revisar",
        },
        {
          key: "inventory",
          ok: Math.abs(diff) < 1,
          title: "Inventario",
          detail: Math.abs(diff) < 1 ? "El kardex cuadra con la cuenta 1435" : `El kardex y la cuenta 1435 tienen una diferencia de ${money(diff)}`,
          href: `${base}/inventario`,
          action: "Ver",
        },
      ]);
      setChecking(false);
    })();
    return () => {
      active = false;
    };
  }, [companyId, date, loaded, closed, cutoff]);

  async function close() {
    setError(null);
    setStatus(null);
    if (!window.confirm(`¿Cerrar hasta el ${shortDate(date)}? Nadie podrá registrar, cambiar ni anular nada con esa fecha o antes.`)) return;
    setBusy(true);
    const { error: e } = await createSupabaseBrowserClient().rpc("close_period", { p_company_id: companyId, p_date: date, p_note: note });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(`Periodo cerrado hasta el ${shortDate(date)}.`);
    setNote("");
    setReload((n) => n + 1);
  }
  async function reopen() {
    const last = history.find((h) => h.action === "close" && h.closed_through === closed);
    const back = last?.previous ?? null;
    if (!window.confirm(back ? `¿Reabrir? El cierre vuelve al ${shortDate(back)}.` : "¿Reabrir? La empresa queda sin periodos cerrados.")) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createSupabaseBrowserClient().rpc("reopen_period", { p_company_id: companyId, p_date: back, p_note: "Reabierto desde Cierre de mes" });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(back ? `Reabierto: ahora el cierre es hasta el ${shortDate(back)}.` : "Reabierto: no hay periodos cerrados.");
    setReload((n) => n + 1);
  }

  const canWrite = role === "owner" || role === "accountant";
  const blocked = checks.some((c) => c.blocking && !c.ok);
  const pendingCount = checks.filter((c) => !c.ok).length;
  const tooEarly = (closed !== null && date <= closed) || (cutoff !== null && date < cutoff) || date > today;

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead title="Cierre de mes" subtitle="Revisa que todo esté completo y bloquea el mes para que los informes que ya entregaste no cambien." />
      {status && <p className="sc-alert" data-tone="ok">{status}</p>}
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}

      <div className="sc-doc-cols">
        <section className="sc-card">
          <h2 className="sc-h2">
            Antes de cerrar
            <InfoTip>La app revisa lo que suele quedar pendiente. Solo los asientos en borrador impiden cerrar; lo demás son recomendaciones.</InfoTip>
          </h2>
          <ul className="sc-tl mt-3">
            {checks.map((c) => (
              <li key={c.key}>
                <span className="flex w-full items-start justify-between gap-3">
                  <span className="flex items-start gap-2">
                    <span className={c.ok ? "text-emerald-700" : c.blocking ? "text-red-700" : "text-amber-700"} aria-hidden="true">
                      <Icon name={c.ok ? "check-circle" : "warn"} size={18} />
                    </span>
                    <span>
                      <strong>{c.title}</strong>
                      <small>{c.detail}</small>
                    </span>
                  </span>
                  {!c.ok && c.href && (
                    <Link href={c.href} className="sc-btn sc-btn-sm shrink-0">
                      {c.action}
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {checking && <p className="mt-2 text-sm text-gray-600">Revisando…</p>}
          {!checking && pendingCount === 0 && <p className="sc-alert mt-3" data-tone="ok">Todo listo para cerrar.</p>}
        </section>

        <div className="sc-panel-col">
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Cerrar el periodo</h3>
                <p>{closed ? `Cerrado hasta el ${shortDate(closed)}` : "Todavía no has cerrado ningún periodo"}</p>
              </div>
            </header>
            <div className="flex flex-col gap-3">
              <label className="sc-form-field">
                Cerrar hasta
                <input className="sc-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label className="sc-form-field">
                Nota (opcional)
                <input className="sc-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: cierre de octubre entregado a la gerencia" maxLength={300} />
              </label>
              <p className="sc-note">Al cerrar, nadie puede registrar, editar ni anular nada con esa fecha o antes. Solo el dueño puede reabrirlo.</p>
              {canWrite && (
                <button type="button" className="sc-btn-primary sc-btn-block" disabled={busy || blocked || tooEarly || checking} onClick={close}>
                  <Icon name="check" size={18} stroke={2} />
                  Cerrar hasta el {shortDate(date)}
                </button>
              )}
              {tooEarly && <small className="text-gray-600">Elige una fecha posterior al último cierre{cutoff ? ` y a la fecha de corte (${shortDate(cutoff)})` : ""}, que no sea futura.</small>}
              {role === "owner" && closed && (
                <button type="button" className="sc-btn sc-btn-block" disabled={busy} onClick={reopen}>
                  Reabrir el último cierre
                </button>
              )}
            </div>
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Historial de cierres</h3>
              </div>
            </header>
            {history.length === 0 ? (
              <p className="text-sm text-gray-600">Sin cierres todavía.</p>
            ) : (
              <ul className="sc-tl">
                {history.map((h) => (
                  <li key={h.id}>
                    <span>
                      {h.action === "close" ? `Cerrado hasta el ${shortDate(h.closed_through ?? "")}` : h.closed_through ? `Reabierto: cierre al ${shortDate(h.closed_through)}` : "Reabierto por completo"}
                      <small>
                        {emails[h.created_by] ?? "Usuario"} · {new Date(h.created_at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}
                        {h.note ? ` · ${h.note}` : ""}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
