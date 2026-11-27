"use client";

// Estado de cuenta de un cliente: facturas pendientes, cobros recientes y saldo a favor.
// Desde aquí también se castigan varias facturas vencidas del cliente a la vez.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { AGING_BUCKETS, agingBucket, daysBetween, receiptLabel, shortDate } from "@/lib/ventas/calc";
import { METHOD_LABEL, docText, formatNit } from "@/components/ventas-ui";
import { Icon } from "@/components/icons";
import { PrintButton } from "@/components/descargas";
import CastigoDialog from "../../castigo-dialog";
import type { Tercero } from "../../../terceros/terceros-client";

type Inv = { id: string; number: string; issue_date: string; due_date: string; net_total: number; paid: number; impairment: number };
type Rec = { id: string; number: number; receipt_date: string; amount: number; applied: number; method: string; advance_created: number; advance_used: number };

export default function EstadoCuentaClient({ companyId, terceroId }: { companyId: string; terceroId: string }) {
  const today = todayBogota();
  const [company, setCompany] = useState<{ name: string; nit: string } | null>(null);
  const [tercero, setTercero] = useState<Tercero | null>(null);
  const [invoices, setInvoices] = useState<Inv[]>([]);
  const [receipts, setReceipts] = useState<Rec[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [castigoOpen, setCastigoOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [comp, ter, inv, rec, mem] = await Promise.all([
        supabase.from("companies").select("name, nit").eq("id", companyId).single(),
        supabase.from("terceros").select("*").eq("id", terceroId).maybeSingle(),
        supabase.from("sales_invoices").select("id, number, issue_date, due_date, net_total, paid, impairment").eq("company_id", companyId).eq("tercero_id", terceroId).eq("status", "posted").order("due_date"),
        supabase.from("receipts").select("id, number, receipt_date, amount, applied, method, advance_created, advance_used").eq("company_id", companyId).eq("tercero_id", terceroId).eq("status", "posted").order("receipt_date", { ascending: false }),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      if (ter.error || !ter.data) {
        setError("No encontramos este cliente");
        return;
      }
      setCompany(comp.data as { name: string; nit: string });
      setTercero(ter.data as Tercero);
      setInvoices(
        ((inv.data as Record<string, unknown>[]) ?? []).map((i) => ({
          ...(i as unknown as Inv),
          net_total: Number(i.net_total),
          paid: Number(i.paid),
          impairment: Number(i.impairment ?? 0),
        })),
      );
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setReceipts(
        ((rec.data as Record<string, unknown>[]) ?? []).map((r) => ({
          ...(r as unknown as Rec),
          amount: Number(r.amount),
          applied: Number(r.applied),
          advance_created: Number(r.advance_created),
          advance_used: Number(r.advance_used),
        })),
      );
    })();
    return () => {
      active = false;
    };
  }, [companyId, terceroId, reload]);

  const open = invoices.filter((i) => i.net_total - i.paid > 0);
  const total = open.reduce((s, i) => s + i.net_total - i.paid, 0);
  const overdue = open.filter((i) => i.due_date < today).reduce((s, i) => s + i.net_total - i.paid, 0);
  const advance = receipts.reduce((s, r) => s + r.advance_created - r.advance_used, 0);
  const castigables = open
    .filter((i) => i.due_date < today)
    .map((i) => ({ id: i.id, number: i.number, due_date: i.due_date, balance: i.net_total - i.paid, impairment: i.impairment }));
  const buckets = [0, 0, 0, 0, 0];
  for (const i of open) buckets[agingBucket(daysBetween(i.due_date, today))] += i.net_total - i.paid;

  if (error) {
    return (
      <main className="sc-page">
        <p className="text-red-700">{error}</p>
      </main>
    );
  }
  if (!tercero || !company) {
    return (
      <main className="sc-page">
        <p className="text-gray-600">Cargando…</p>
      </main>
    );
  }

  return (
    <main className="sc-page">
      <div className="sc-noprint flex flex-wrap items-center gap-2">
        <Link href={`/companies/${companyId}/ventas/cartera`} className="sc-crumb">
          ‹ Cartera
        </Link>
        <span className="ml-auto flex flex-wrap gap-2">
          {canWrite && castigables.length > 0 && (
            <button type="button" className="sc-btn-warn" onClick={() => setCastigoOpen(true)}>
              <Icon name="flag" size={18} />
              Castigar facturas
            </button>
          )}
          <Link href={`/companies/${companyId}/ventas/cobros/nuevo?cliente=${terceroId}`} className="sc-btn">
            Registrar cobro
          </Link>
          <PrintButton
            companyId={companyId}
            module="ventas"
            title={`Estado de cuenta de ${tercero?.name ?? "cliente"}`}
            detail={`al ${shortDate(today)}`}
            className="sc-btn-primary"
            disabled={!tercero}
          >
            Imprimir o guardar PDF
          </PrintButton>
        </span>
      </div>
      {status && <p className="sc-alert sc-noprint">{status}</p>}

      <article className="sc-invoice" aria-label={`Estado de cuenta de ${tercero.name}`}>
        <header className="sc-invoice-head">
          <div className="sc-kv">
            <strong className="text-base text-[var(--navy)]">{company.name}</strong>
            <span>NIT {formatNit(company.nit)}</span>
          </div>
          <div className="sc-docbox">
            <span className="text-xs text-gray-600">Estado de cuenta</span>
            <strong>{shortDate(today)}</strong>
          </div>
        </header>
        <div className="sc-invoice-meta">
          <div className="sc-kv">
            <small>Cliente</small>
            <strong>{tercero.name}</strong>
            <span>{docText(tercero)}</span>
          </div>
          <div className="sc-kv">
            <small>Resumen</small>
            <strong>Saldo por pagar: {money(total)}</strong>
            <span>
              Vencido: {money(overdue)}
              {advance > 0 ? ` · saldo a favor: ${money(advance)}` : ""}
            </span>
          </div>
        </div>

        <div className="sc-table-box">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Factura</th>
                <th className="text-left">Fecha</th>
                <th className="text-left">Vence</th>
                <th className="text-right">Días vencida</th>
                <th className="text-right">Valor</th>
                <th className="text-right">Abonos</th>
                <th className="text-right">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {open.map((i) => {
                const d = daysBetween(i.due_date, today);
                return (
                  <tr key={i.id}>
                    <td>{i.number}</td>
                    <td>{shortDate(i.issue_date)}</td>
                    <td>{shortDate(i.due_date)}</td>
                    <td className={`text-right${d > 90 ? " is-warn" : ""}`}>{d > 0 ? d : "—"}</td>
                    <td className="text-right">{money(i.net_total)}</td>
                    <td className="text-right">{i.paid ? money(i.paid) : "—"}</td>
                    <td className="text-right">
                      <strong>{money(i.net_total - i.paid)}</strong>
                    </td>
                  </tr>
                );
              })}
              {open.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-gray-600">
                    No hay facturas pendientes.
                  </td>
                </tr>
              )}
              <tr className="is-total">
                <td colSpan={6}>Total por pagar</td>
                <td className="text-right">{money(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {AGING_BUCKETS.map((b, k) => (
            <span key={b}>
              {b}: <strong>{money(buckets[k])}</strong>
            </span>
          ))}
        </div>

        {receipts.length > 0 && (
          <div className="sc-table-box">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Últimos pagos</th>
                  <th className="text-left">Fecha</th>
                  <th className="text-left">Medio</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {receipts.slice(0, 8).map((r) => (
                  <tr key={r.id}>
                    <td>{receiptLabel(r.number)}</td>
                    <td>{shortDate(r.receipt_date)}</td>
                    <td>{METHOD_LABEL[r.method] ?? r.method}</td>
                    <td className="text-right">{money(r.amount || r.applied)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sc-note border-t border-[var(--line)] pt-3">
          Si ya realizaste algún pago que no aparece aquí, por favor envíanos el comprobante.
        </p>
      </article>
      {castigoOpen && (
        <CastigoDialog
          open
          onClose={() => setCastigoOpen(false)}
          onDone={(message) => {
            setCastigoOpen(false);
            setStatus(`${message} Ya no aparecen en el estado de cuenta; las ves en Cartera › Castigada.`);
            setReload((n) => n + 1);
          }}
          customerName={tercero.name}
          invoices={castigables}
          initial={castigables.filter((i) => daysBetween(i.due_date, today) > 90).map((i) => i.id)}
        />
      )}
    </main>
  );
}
