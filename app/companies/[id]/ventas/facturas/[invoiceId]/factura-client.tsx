"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { daysBetween, invoiceState, receiptLabel, shortDate, type EntryRow, type VatCode } from "@/lib/ventas/calc";
import { SummaryStrip } from "@/components/panel";
import { EntryTable, InvoiceTag, METHOD_LABEL, StatusTag } from "@/components/ventas-ui";
import InvoiceDocument, { type InvoiceDoc } from "./invoice-document";
import { emailInvoice } from "../../actions";

type Application = { amount: number; receipts: { id: string; number: number; receipt_date: string; method: string; status: string } | null };
type Treasury = { id: string; name: string };

export default function FacturaClient({ companyId, invoiceId, notice }: { companyId: string; invoiceId: string; notice: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [doc, setDoc] = useState<InvoiceDoc | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [entry, setEntry] = useState<EntryRow[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [treasuryId, setTreasuryId] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);
  const [status, setStatus] = useState<string | null>(null);

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [inv, lines, app, comp, tr, mem] = await Promise.all([
      supabase.from("sales_invoices").select("*, terceros(*)").eq("id", invoiceId).maybeSingle(),
      supabase.from("sales_invoice_lines").select("*").eq("invoice_id", invoiceId).order("position"),
      supabase.from("receipt_applications").select("amount, receipts(id, number, receipt_date, method, status)").eq("invoice_id", invoiceId),
      supabase.from("companies").select("name, nit").eq("id", companyId).single(),
      supabase.from("treasury_accounts").select("id, name").eq("company_id", companyId).eq("is_active", true).order("name"),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
    ]);
    let jl: { debit: number; credit: number; accounts: { code: string; name: string } | null }[] = [];
    const entryId = (inv.data as { journal_entry_id?: string } | null)?.journal_entry_id;
    if (entryId) {
      const res = await supabase.from("journal_lines").select("debit, credit, accounts(code, name)").eq("entry_id", entryId);
      jl = (res.data as unknown as typeof jl) ?? [];
    }
    return { inv, lines, app, comp, tr, jl, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    if (res.inv.error || !res.inv.data) {
      setError(res.inv.error?.message ?? "No encontramos esta factura");
      return;
    }
    const i = res.inv.data as Record<string, unknown> & { terceros: InvoiceDoc["customer"] };
    setDoc({
      id: String(i.id),
      number: String(i.number),
      status: i.status as InvoiceDoc["status"],
      issue_date: String(i.issue_date),
      due_date: String(i.due_date),
      payment_form: i.payment_form as "credito" | "contado",
      term_days: Number(i.term_days),
      is_opening: Boolean(i.is_opening),
      notes: (i.notes as string | null) ?? null,
      subtotal: Number(i.subtotal),
      discount: Number(i.discount),
      vat: Number(i.vat),
      total: Number(i.total),
      ret_goods: Number(i.ret_goods),
      ret_services: Number(i.ret_services),
      ret_fees: Number(i.ret_fees),
      ret_vat: Number(i.ret_vat),
      ret_ica: Number(i.ret_ica),
      net_total: Number(i.net_total),
      paid: Number(i.paid),
      created_at: String(i.created_at),
      posted_at: (i.posted_at as string | null) ?? null,
      voided_at: (i.voided_at as string | null) ?? null,
      customer: i.terceros,
      company: (res.comp.data as InvoiceDoc["company"]) ?? { name: "", nit: "" },
      lines: ((res.lines.data as Record<string, unknown>[]) ?? []).map((l) => ({
        description: String(l.description),
        code: null,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price),
        discount_pct: Number(l.discount_pct),
        vat: l.vat as VatCode,
        total: Number(l.total),
      })),
    });
    setApps(((res.app.data as unknown as Application[]) ?? []).filter((a) => a.receipts));
    setEntry(
      res.jl
        .map((l) => ({ code: l.accounts?.code ?? "", name: l.accounts?.name ?? "", debit: Number(l.debit), credit: Number(l.credit) }))
        // Primero los débitos; en los créditos, los ingresos antes que el IVA
        .sort((a, b) => {
          const rank = (r: EntryRow) => (r.debit > 0 ? 0 : r.code.startsWith("4") ? 1 : 2);
          return rank(a) - rank(b) || a.code.localeCompare(b.code);
        }),
    );
    const tr = (res.tr.data as Treasury[]) ?? [];
    setTreasury(tr);
    setTreasuryId((prev) => prev || tr[0]?.id || "");
    setCanWrite(res.role === "owner" || res.role === "accountant");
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
  }, [companyId, invoiceId]);

  async function rpc(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) return e.message;
    setStatus(ok);
    apply(await fetchAll());
    return null;
  }

  async function handleVoid() {
    if (!doc) return;
    if (!window.confirm(`¿Anular la factura ${doc.number}? Se crea el asiento inverso y sale de la cartera.`)) return;
    let msg = await rpc("void_sales_invoice", { p_invoice_id: doc.id, p_date: today }, "Factura anulada con su asiento inverso.");
    if (msg?.startsWith("TIENE_COBROS")) {
      if (!window.confirm(`Esta factura tiene cobros por ${money(doc.paid)}. ¿Anularlos también?`)) return;
      msg = await rpc("void_sales_invoice", { p_invoice_id: doc.id, p_date: today, p_with_receipts: true }, "Factura y cobros anulados.");
    }
    if (msg) setError(msg);
  }

  async function handleEmail() {
    if (!doc) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    const res = await emailInvoice({ companyId, invoiceId: doc.id });
    setBusy(false);
    if (res.error) setError(res.error);
    else setStatus(`Resumen enviado a ${doc.customer?.email}.`);
  }

  if (!doc) {
    return (
      <main className="sc-page sc-page-wide">
        {error ? <p className="text-red-700">{error}</p> : <p className="text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const state = invoiceState(doc, today);
  const balance = doc.net_total - doc.paid;
  const rets = doc.ret_goods + doc.ret_services + doc.ret_fees + doc.ret_vat + doc.ret_ica;
  const dueIn = daysBetween(today, doc.due_date);
  const cobrar = `/companies/${companyId}/ventas/cobros/nuevo?cliente=${doc.customer?.id ?? ""}&factura=${doc.id}`;

  return (
    <main className="sc-page sc-page-wide">
      <header className="sc-head-row">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl">Factura {doc.number}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
            {doc.status === "posted" && <StatusTag status="posted">Contabilizada</StatusTag>}
            <InvoiceTag state={state} />
            {doc.is_opening && <span className="sc-tag">Saldo inicial</span>}
            <span>
              {doc.customer?.name} · emitida el {shortDate(doc.issue_date)} ·{" "}
              {doc.payment_form === "contado" ? "de contado" : `vence el ${shortDate(doc.due_date)}`}
            </span>
          </p>
        </div>
        {canWrite && (
          <div className="sc-head-actions">
            {doc.status === "draft" && (
              <>
                <Link href={`/companies/${companyId}/ventas/facturas/${doc.id}/editar`} className="sc-btn">
                  Editar
                </Link>
                <button
                  type="button"
                  className="sc-btn"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm("¿Borrar este borrador?")) return;
                    const msg = await rpc("delete_sales_invoice", { p_invoice_id: doc.id }, "Borrador eliminado.");
                    if (msg) setError(msg);
                    else router.push(`/companies/${companyId}/ventas/facturas`);
                  }}
                >
                  Borrar
                </button>
              </>
            )}
            {doc.status === "posted" && balance > 0 && (
              <Link href={cobrar} className="sc-btn-primary">
                Registrar cobro
              </Link>
            )}
            {doc.status !== "draft" && (
              <Link href={`/companies/${companyId}/ventas/facturas/${doc.id}/imprimir`} className="sc-btn">
                Descargar PDF
              </Link>
            )}
            {doc.status === "posted" && (
              <>
                <button type="button" className="sc-btn" disabled={busy || !doc.customer?.email} title={doc.customer?.email ? undefined : "El cliente no tiene correo"} onClick={handleEmail}>
                  Enviar por correo
                </button>
                <button type="button" className="sc-btn-warn" disabled={busy} onClick={handleVoid}>
                  Anular
                </button>
              </>
            )}
          </div>
        )}
      </header>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      {doc.status === "draft" && canWrite && (
        <section className="sc-card flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h2 className="sc-h2">Borrador</h2>
            <p className="text-sm text-gray-600">
              Aún no cuenta en la contabilidad ni en la cartera. Al contabilizarla se crea el asiento
              {doc.payment_form === "contado" ? " y el cobro de contado." : "."}
            </p>
          </div>
          {doc.payment_form === "contado" && !doc.is_opening && (
            <label className="sc-form-field">
              Cuenta donde entró el dinero
              <select className="sc-input" value={treasuryId} onChange={(e) => setTreasuryId(e.target.value)}>
                {treasury.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="sc-btn-primary"
            disabled={busy}
            onClick={async () => {
              const msg = await rpc(
                "post_sales_invoice",
                { p_invoice_id: doc.id, p_treasury_id: doc.payment_form === "contado" && !doc.is_opening ? treasuryId || null : null, p_method: "efectivo" },
                "Factura contabilizada.",
              );
              if (msg) setError(msg);
            }}
          >
            Contabilizar
          </button>
        </section>
      )}

      <SummaryStrip
        items={[
          { label: "Total de la factura", value: money(doc.total), icon: "file", tone: "indigo", hint: "Con IVA" },
          { label: "Retenciones", value: money(rets), icon: "down", tone: "lav", hint: rets ? "Las paga el cliente a la DIAN" : "Sin retenciones" },
          { label: "Cobrado", value: money(doc.paid), icon: "check-circle", tone: "mint", hint: apps.length ? `${apps.length} cobro(s)` : "Sin cobros todavía" },
          {
            label: "Por cobrar",
            value: money(doc.status === "voided" ? 0 : balance),
            icon: "clock",
            tone: doc.status === "posted" && balance > 0 && dueIn < 0 ? "coral" : "indigo",
            trend: doc.status === "posted" && balance > 0 && dueIn < 0 ? "bad" : undefined,
            hint:
              doc.status !== "posted" || balance <= 0
                ? undefined
                : dueIn >= 0
                  ? `Vence en ${dueIn} día(s)`
                  : `Vencida hace ${-dueIn} día(s)`,
          },
        ]}
      />

      <div className="sc-doc-cols">
        <InvoiceDocument doc={doc} />
        <div className="sc-panel-col">
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Cobros</h3>
              </div>
            </header>
            {apps.length === 0 ? (
              <>
                <p className="mb-3 text-sm text-gray-600">
                  {doc.status === "posted" ? "Aún no hay cobros. Cuando el cliente te pague, regístralo y el saldo baja solo." : "Sin cobros."}
                </p>
                {doc.status === "posted" && balance > 0 && canWrite && (
                  <Link href={cobrar} className="sc-btn text-sm">
                    Registrar cobro
                  </Link>
                )}
              </>
            ) : (
              <ul className="sc-tl">
                {apps.map((a) => (
                  <li key={a.receipts!.id}>
                    <span>
                      {receiptLabel(a.receipts!.number)} · {money(a.amount)}
                      {a.receipts!.status === "voided" && " (anulado)"}
                      <small>
                        {shortDate(a.receipts!.receipt_date)} · {METHOD_LABEL[a.receipts!.method] ?? a.receipts!.method}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Asiento contable</h3>
                <p>{doc.is_opening ? "Sin asiento: ya está en los saldos iniciales" : doc.status === "draft" ? "Se crea al contabilizar" : "Creado al contabilizar"}</p>
              </div>
            </header>
            {entry.length > 0 ? (
              <>
                <EntryTable rows={entry} compact />
                <p className="sc-note mt-2">
                  <Link href={`/companies/${companyId}/entries`} className="underline">
                    Ver en Asientos
                  </Link>
                </p>
              </>
            ) : (
              <p className="text-sm text-gray-600">—</p>
            )}
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Historial</h3>
              </div>
            </header>
            <ul className="sc-tl">
              {doc.voided_at && (
                <li>
                  <span>
                    Anulada<small>{new Date(doc.voided_at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}</small>
                  </span>
                </li>
              )}
              {doc.posted_at && (
                <li>
                  <span>
                    Contabilizada<small>{new Date(doc.posted_at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}</small>
                  </span>
                </li>
              )}
              <li>
                <span>
                  Registrada<small>{new Date(doc.created_at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}</small>
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}

