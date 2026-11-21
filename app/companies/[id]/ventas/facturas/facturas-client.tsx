"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { invoiceState, shortDate, type InvoiceState } from "@/lib/ventas/calc";
import EmptyState from "@/components/empty-state";
import { InvoiceTag, VentasNav } from "@/components/ventas-ui";
import { INVOICE_COLUMNS, toInvoice, type InvoiceRow } from "../ventas-client";

const FILTERS: { key: "todas" | InvoiceState | "abiertas"; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "abiertas", label: "Por cobrar" },
  { key: "due", label: "Vencidas" },
  { key: "paid", label: "Pagadas" },
  { key: "draft", label: "Borradores" },
  { key: "void", label: "Anuladas" },
];

export default function FacturasClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("todas");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, mem] = await Promise.all([
        supabase.from("sales_invoices").select(INVOICE_COLUMNS).eq("company_id", companyId).order("issue_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      setInvoices(((inv.data as Record<string, unknown>[]) ?? []).map(toInvoice));
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((i) => {
      const s = invoiceState(i, today);
      const okFilter = filter === "todas" ? s !== "void" : filter === "abiertas" ? s === "open" || s === "partial" || s === "due" : s === filter;
      const okQuery = !q || i.number.toLowerCase().includes(q) || (names[i.tercero_id] ?? "").toLowerCase().includes(q);
      return okFilter && okQuery;
    });
  }, [invoices, filter, query, names, today]);

  const totals = visible.reduce(
    (acc, i) => ({ total: acc.total + i.total, saldo: acc.saldo + (i.status === "posted" ? i.net_total - i.paid : 0) }),
    { total: 0, saldo: 0 },
  );
  const base = `/companies/${companyId}/ventas`;

  return (
    <main className="sc-page sc-page-wide">
      <VentasNav companyId={companyId} />
      <header className="sc-head-row">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Facturas de venta</h1>
          <p className="text-sm text-gray-600">Todas tus facturas, con lo que falta por cobrar de cada una.</p>
        </div>
        {canWrite && (
          <Link href={`${base}/facturas/nueva`} className="sc-btn-primary">
            Nueva factura
          </Link>
        )}
      </header>
      {error && <p className="text-red-700">{error}</p>}

      {loaded && invoices.length === 0 ? (
        <EmptyState title="Aún no tienes facturas">Cuando registres la primera, aparecerá aquí.</EmptyState>
      ) : (
        <>
          <div className="sc-toolbar">
            <div className="sc-seg sc-seg-wrap" role="group" aria-label="Filtrar facturas">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}
                </button>
              ))}
            </div>
            <span className="sc-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input className="sc-input" placeholder="Buscar por número o cliente" aria-label="Buscar por número o cliente" value={query} onChange={(e) => setQuery(e.target.value)} />
            </span>
          </div>
          <div className="sc-card sc-table-box p-0">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Número</th>
                  <th className="text-left">Cliente</th>
                  <th className="text-left">Fecha</th>
                  <th className="text-left">Vence</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Por cobrar</th>
                  <th className="text-left">Estado</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link href={`${base}/facturas/${i.id}`} className="sc-cell-link">
                        {i.number}
                      </Link>
                      {i.is_opening && <span className="sc-cell-sub">Saldo inicial</span>}
                    </td>
                    <td>{names[i.tercero_id]}</td>
                    <td>{shortDate(i.issue_date)}</td>
                    <td>{i.payment_form === "contado" ? "Contado" : shortDate(i.due_date)}</td>
                    <td className="text-right">{money(i.total)}</td>
                    <td className="text-right">{i.status === "posted" ? money(i.net_total - i.paid) : "—"}</td>
                    <td>
                      <InvoiceTag state={invoiceState(i, today)} />
                    </td>
                  </tr>
                ))}
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-gray-600">
                      No hay facturas con ese filtro.
                    </td>
                  </tr>
                ) : (
                  <tr className="is-total">
                    <td colSpan={4}>{visible.length} factura(s)</td>
                    <td className="text-right">{money(totals.total)}</td>
                    <td className="text-right">{money(totals.saldo)}</td>
                    <td />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
