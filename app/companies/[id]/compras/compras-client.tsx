"use client";

// Compras y gastos · inicio: lo que compraste este mes, lo que debes por proveedor y qué pagar primero.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { AGING_BUCKETS, AGING_SHORT, agingBucket, daysBetween, shortDate } from "@/lib/ventas/calc";
import { AGING_RAMP, RankedBars } from "@/components/charts";
import { purchaseLabel, purchaseState } from "@/lib/compras/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import { DateChip, EventsCard, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import { PURCHASE_COLUMNS, PurchaseTag, toPurchase, type PurchaseRow } from "./shared";

export default function ComprasClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const month = today.slice(0, 7);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [paidMonth, setPaidMonth] = useState({ amount: 0, count: 0 });
  const [company, setCompany] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, pay, mem, comp] = await Promise.all([
        supabase.from("purchase_invoices").select(PURCHASE_COLUMNS).eq("company_id", companyId).order("issue_date", { ascending: false }).order("number", { ascending: false }),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("supplier_payments").select("amount").eq("company_id", companyId).eq("status", "posted").gte("payment_date", `${month}-01`).lte("payment_date", today),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      setRows(((inv.data as Record<string, unknown>[]) ?? []).map(toPurchase));
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      const p = (pay.data as { amount: number }[]) ?? [];
      setPaidMonth({ amount: p.reduce((s, x) => s + Number(x.amount), 0), count: p.length });
      setCompany((comp.data?.name as string | undefined) ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, month, today]);

  const base = `/companies/${companyId}/compras`;
  const posted = rows.filter((r) => r.status === "posted");
  const open = posted.filter((r) => r.net_total - r.paid > 0);
  const monthBuys = posted.filter((r) => !r.is_opening && r.issue_date.startsWith(month));
  const buckets = [0, 0, 0, 0, 0];
  const bySupplier = new Map<string, number[]>();
  for (const r of open) {
    const b = agingBucket(daysBetween(r.due_date, today));
    const bal = r.net_total - r.paid;
    buckets[b] += bal;
    const row = bySupplier.get(r.tercero_id) ?? [0, 0, 0, 0, 0];
    row[b] += bal;
    bySupplier.set(r.tercero_id, row);
  }
  const total = buckets.reduce((s, v) => s + v, 0);
  const overdue = total - buckets[0];
  const suppliers = [...bySupplier.entries()].map(([id, b]) => ({ id, b, total: b.reduce((s, v) => s + v, 0) })).sort((a, b) => b.total - a.total);

  const soon = [...open]
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 4)
    .map((r) => {
      const d = daysBetween(r.due_date, today);
      return {
        key: r.id,
        title: `${purchaseLabel(r.number)} · ${names[r.tercero_id] ?? "Proveedor"}`,
        detail: `${money(r.net_total - r.paid)} por pagar`,
        when: d > 0 ? `Venció hace ${d} días` : d === 0 ? "Vence hoy" : `Vence el ${shortDate(r.due_date)}`,
        tone: d >= 0 ? ("warn" as const) : undefined,
        href: canWrite ? `${base}/pagos/nuevo?proveedor=${r.tercero_id}&factura=${r.id}` : `${base}/facturas/${r.id}`,
        action: canWrite ? "Pagar" : "Ver",
      };
    });

  function exportar() {
    downloadXlsx(fileName("Cuentas por pagar", company, today), [
      {
        name: "Por pagar",
        rows: [
          ["Proveedor", ...AGING_SHORT, "Total"],
          ...suppliers.map((s) => [names[s.id] ?? "", ...s.b, s.total]),
          ["Total", ...buckets, total],
        ],
        boldRows: [0, suppliers.length + 1],
      },
      {
        name: "Facturas abiertas",
        rows: [
          ["Factura", "Factura del proveedor", "Proveedor", "Fecha", "Vence", "Total", "Pagado", "Saldo", "Días vencida"],
          ...open.map((r) => [purchaseLabel(r.number), r.supplier_number, names[r.tercero_id] ?? "", r.issue_date, r.due_date, r.net_total, r.paid, r.net_total - r.paid, Math.max(0, daysBetween(r.due_date, today))]),
        ],
      },
    ]);
  }

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Compras y gastos"
        subtitle="Lo que le compras a tus proveedores, lo que les debes y cuándo pagarles."
        actions={
          <>
            <DateChip>Al {shortDate(today)}</DateChip>
            {canWrite && (
              <>
                <Link href={`${base}/pagos/nuevo`} className="sc-btn">
                  <Icon name="coins" size={18} />
                  Registrar pago
                </Link>
                <Link href={`${base}/facturas/nueva`} className="sc-btn-primary">
                  <Icon name="plus" size={18} stroke={2} />
                  Nueva factura de proveedor
                </Link>
              </>
            )}
          </>
        }
      />
      {error && <p className="text-red-700">{error}</p>}

      {loaded && rows.length === 0 ? (
        <EmptyState title="Todavía no has registrado compras">
          Registra las facturas que te llegan de tus proveedores: la app suma lo que debes, el IVA que puedes descontar y las
          retenciones que debes pagar. Si es mercancía, también entra a tu inventario.
        </EmptyState>
      ) : (
        <>
          <SummaryStrip
            items={[
              { label: "Compras del mes", value: money(monthBuys.reduce((s, r) => s + r.base, 0)), icon: "file", tone: "indigo", hint: `Sin IVA · ${monthBuys.length} factura(s)` },
              { label: "Por pagar", value: money(total), icon: "clock", tone: "lav", hint: `${suppliers.length} proveedor(es)` },
              {
                label: "Vencido",
                value: money(overdue),
                icon: "alert",
                tone: "coral",
                hint: overdue > 0 ? "Págalo primero" : "Nada vencido",
                ...(overdue > 0 ? { trend: "bad" as const, trendIcon: "warn" as const } : {}),
              },
              { label: "Pagado este mes", value: money(paidMonth.amount), icon: "coins", tone: "mint", hint: `${paidMonth.count} pago(s)` },
            ]}
          />

          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Por pagar por edades</h3>
                    <p>Días desde que venció cada factura de proveedor</p>
                  </div>
                  {suppliers.length > 0 && (
                    <button type="button" className="sc-btn sc-btn-sm" onClick={exportar}>
                      <Icon name="down" size={16} />
                      Exportar a Excel
                    </button>
                  )}
                </header>
                {suppliers.length === 0 ? (
                  <p className="text-sm text-gray-600">No le debes nada a tus proveedores.</p>
                ) : (
                  <RankedBars data={AGING_BUCKETS.map((label, k) => ({ label, value: buckets[k] }))} format={money} keepOrder colors={AGING_RAMP} />
                )}
              </section>
            </div>
            <div className="sc-panel-col">
              <EventsCard title="Para pagar primero" events={soon} empty="No tienes facturas de proveedor pendientes." />
            </div>
          </div>

          {suppliers.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="sc-h2">Por proveedor</h2>
              <div className="sc-card sc-table-box p-0">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="text-left">Proveedor</th>
                      {AGING_SHORT.map((b) => (
                        <th key={b} className="text-right">
                          {b}
                        </th>
                      ))}
                      <th className="text-right">Total</th>
                      <th className="text-right">
                        <span className="sr-only">Pagar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.map((s) => (
                      <tr key={s.id}>
                        <td>{names[s.id]}</td>
                        {s.b.map((v, k) => (
                          <td key={k} className={`text-right${v && k > 0 ? " is-warn" : ""}${v ? "" : " text-gray-600"}`}>
                            {v ? money(v) : "—"}
                          </td>
                        ))}
                        <td className="text-right">
                          <strong>{money(s.total)}</strong>
                        </td>
                        <td className="text-right">
                          {canWrite && (
                            <Link href={`${base}/pagos/nuevo?proveedor=${s.id}`} className="sc-btn sc-btn-sm">
                              Pagar
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="is-total">
                      <td>Total</td>
                      {buckets.map((v, k) => (
                        <td key={k} className="text-right">
                          {money(v)}
                        </td>
                      ))}
                      <td className="text-right">{money(total)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <div className="sc-head-row">
              <h2 className="sc-h2">Últimas facturas de proveedor</h2>
              <Link href={`${base}/facturas`} className="sc-link-btn">
                Ver todas
              </Link>
            </div>
            <div className="sc-card sc-table-box p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Número</th>
                    <th className="text-left">Proveedor</th>
                    <th className="text-center">Fecha</th>
                    <th className="text-center">Vence</th>
                    <th className="text-right">Total</th>
                    <th className="text-right">Por pagar</th>
                    <th className="text-center">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 8).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`${base}/facturas/${r.id}`} className="sc-cell-link">
                          {purchaseLabel(r.number)}
                        </Link>
                        <span className="sc-cell-sub">Fact. {r.supplier_number}</span>
                      </td>
                      <td>{names[r.tercero_id]}</td>
                      <td className="text-center">{shortDate(r.issue_date)}</td>
                      <td className="text-center">{r.payment_form === "contado" ? "Contado" : shortDate(r.due_date)}</td>
                      <td className="text-right">{money(r.total)}</td>
                      <td className="text-right">{r.status === "posted" ? money(r.net_total - r.paid) : "—"}</td>
                      <td className="text-center">
                        <PurchaseTag state={purchaseState(r, today)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
