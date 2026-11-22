"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { compactMoney, money } from "@/lib/format";
import { lastMonths, monthLabel, todayBogota } from "@/lib/payroll/dates";
import { AGING_BUCKETS, agingBucket, daysBetween, invoiceState, shortDate } from "@/lib/ventas/calc";
import { AGING_RAMP, ChartCard, GroupedColumns, RankedBars } from "@/components/charts";
import { DateChip, EventsCard, PanelHead, SummaryStrip, type StatItem } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import { InvoiceTag } from "@/components/ventas-ui";

export type InvoiceRow = {
  id: string;
  number: string;
  tercero_id: string;
  issue_date: string;
  due_date: string;
  total: number;
  vat: number;
  net_total: number;
  paid: number;
  status: "draft" | "posted" | "voided" | "written_off";
  is_opening: boolean;
  payment_form: "credito" | "contado";
  created_at: string;
};
type Receipt = { receipt_date: string; amount: number };

export const INVOICE_COLUMNS = "id, number, tercero_id, issue_date, due_date, total, vat, net_total, paid, status, is_opening, payment_form, created_at";

export function toInvoice(r: Record<string, unknown>): InvoiceRow {
  return {
    ...(r as unknown as InvoiceRow),
    total: Number(r.total),
    vat: Number(r.vat),
    net_total: Number(r.net_total),
    paid: Number(r.paid),
  };
}

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export default function VentasClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, rec, mem] = await Promise.all([
        supabase.from("sales_invoices").select(INVOICE_COLUMNS).eq("company_id", companyId).neq("status", "voided"),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("receipts").select("receipt_date, amount").eq("company_id", companyId).eq("status", "posted"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      setInvoices(((inv.data as Record<string, unknown>[]) ?? []).map(toInvoice));
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      setReceipts(((rec.data as Receipt[]) ?? []).map((r) => ({ ...r, amount: Number(r.amount) })));
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const base = `/companies/${companyId}/ventas`;
  const month = today.slice(0, 7);
  // Las castigadas siguen contando como ventas del mes en que se emitieron, pero ya no son cartera
  const billed = invoices.filter((i) => i.status === "posted" || i.status === "written_off");
  const open = invoices.filter((i) => i.status === "posted" && i.net_total - i.paid > 0);
  const saldo = (i: InvoiceRow) => i.net_total - i.paid;
  const monthSales = billed.filter((i) => !i.is_opening && i.issue_date.slice(0, 7) === month);
  const ventasMes = monthSales.reduce((s, i) => s + i.total - i.vat, 0);
  const porCobrar = open.reduce((s, i) => s + saldo(i), 0);
  const vencidas = open.filter((i) => i.due_date < today);
  const vencido = vencidas.reduce((s, i) => s + saldo(i), 0);
  const monthReceipts = receipts.filter((r) => r.receipt_date.slice(0, 7) === month);
  const cobradoMes = monthReceipts.reduce((s, r) => s + r.amount, 0);

  // Comparación justa: contra los mismos días del mes anterior (del 1 al día de hoy)
  const [ty, tm, td] = today.split("-").map(Number);
  const [py, pm] = tm === 1 ? [ty - 1, 12] : [ty, tm - 1];
  const cut = Math.min(td, new Date(Date.UTC(py, pm, 0)).getUTCDate());
  const prevStart = `${py}-${String(pm).padStart(2, "0")}-01`;
  const prevEnd = `${py}-${String(pm).padStart(2, "0")}-${String(cut).padStart(2, "0")}`;
  const inPrev = (d: string) => d >= prevStart && d <= prevEnd;
  const ventasPrev = billed.filter((i) => !i.is_opening && inPrev(i.issue_date)).reduce((s, i) => s + i.total - i.vat, 0);
  const cobradoPrev = receipts.filter((r) => inPrev(r.receipt_date)).reduce((s, r) => s + r.amount, 0);
  const versus = (now: number, before: number, fallback: string): Pick<StatItem, "hint" | "trend" | "trendIcon"> => {
    if (!(before > 0)) return { hint: fallback };
    const delta = Math.round((now / before - 1) * 100);
    const when = `1–${cut} ${MONTHS_SHORT[pm - 1]}.`;
    if (delta === 0) return { hint: `Igual que el ${when}` };
    return { hint: `${Math.abs(delta)} % vs. ${when}`, trend: delta > 0 ? "good" : "bad", trendIcon: delta > 0 ? "up" : "down" };
  };

  const months = lastMonths(today, 6);
  const chart = months.map((m) => {
    const [y, mm] = m.split("-").map(Number);
    const key = m.slice(0, 7);
    return {
      label: monthLabel(y, mm),
      values: [
        billed.filter((i) => !i.is_opening && i.issue_date.slice(0, 7) === key).reduce((s, i) => s + i.total, 0),
        receipts.filter((r) => r.receipt_date.slice(0, 7) === key).reduce((s, r) => s + r.amount, 0),
      ],
    };
  });

  const byClient = new Map<string, number>();
  for (const i of open) byClient.set(i.tercero_id, (byClient.get(i.tercero_id) ?? 0) + saldo(i));
  const ranking = [...byClient.entries()].sort((a, b) => b[1] - a[1]);
  const topClients = [
    ...ranking.slice(0, 5).map(([id, v]) => ({ label: names[id] ?? "Cliente", value: v })),
    ...(ranking.length > 5 ? [{ label: `Otros ${ranking.length - 5} clientes`, value: ranking.slice(5).reduce((s, [, v]) => s + v, 0) }] : []),
  ];
  const aging = [0, 0, 0, 0, 0];
  for (const i of open) aging[agingBucket(daysBetween(i.due_date, today))] += saldo(i);

  const upcoming = open
    .filter((i) => i.due_date >= today && daysBetween(today, i.due_date) <= 7)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 2);
  const overdue = [...vencidas].sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 5 - upcoming.length);
  const events = [...upcoming, ...overdue].map((i) => {
    const d = daysBetween(today, i.due_date);
    return {
      key: i.id,
      title: `${i.number} · ${names[i.tercero_id] ?? "Cliente"}`,
      detail: `${money(saldo(i))} por cobrar`,
      when: d < 0 ? `Vencida hace ${-d} días` : d === 0 ? "Vence hoy" : `Vence el ${shortDate(i.due_date)} · en ${d} días`,
      tone: d < 0 ? ("warn" as const) : undefined,
      href: `${base}/cobros/nuevo?cliente=${i.tercero_id}&factura=${i.id}`,
      action: "Cobrar",
    };
  });

  const latest = [...invoices].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Ventas"
        subtitle="Lo que facturas, lo que te deben y lo que ya cobraste."
        actions={
          <>
            <DateChip>Cifras al {shortDate(today)}</DateChip>
            {canWrite && (
              <Link href={`${base}/facturas/nueva`} className="sc-btn-primary">
                <Icon name="plus" size={18} />
                Nueva factura
              </Link>
            )}
          </>
        }
      />
      {error && <p className="text-red-700">{error}</p>}

      {loaded && invoices.length === 0 ? (
        <EmptyState title="Aún no tienes facturas de venta">
          <p>
            Crea tus clientes en <Link href={`/companies/${companyId}/terceros`} className="underline">Terceros</Link> y lo que vendes en{" "}
            <Link href={`/companies/${companyId}/productos`} className="underline">Productos y servicios</Link>. Luego registra tu primera factura.
          </p>
          {canWrite && (
            <Link href={`${base}/facturas/nueva`} className="sc-btn-primary mt-3">
              Nueva factura
            </Link>
          )}
        </EmptyState>
      ) : (
        <>
          <SummaryStrip
            items={[
              {
                label: "Ventas del mes",
                value: money(ventasMes),
                icon: "file",
                tone: "indigo",
                ...versus(ventasMes, ventasPrev, `${monthSales.length} factura(s) · sin IVA`),
              },
              { label: "Por cobrar", value: money(porCobrar), icon: "clock", tone: "lav", hint: `${open.length} factura(s) abiertas` },
              {
                label: "Vencido",
                value: money(vencido),
                icon: "alert",
                tone: "coral",
                ...(vencido > 0
                  ? {
                      hint: `${((vencido / porCobrar) * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} % de la cartera`,
                      trend: "bad" as const,
                      trendIcon: "warn" as const,
                    }
                  : { hint: "Nada vencido" }),
              },
              {
                label: "Cobrado este mes",
                value: money(cobradoMes),
                icon: "check-circle",
                tone: "mint",
                ...versus(cobradoMes, cobradoPrev, `${monthReceipts.length} cobro(s)`),
              },
            ]}
          />

          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <ChartCard
                title="Facturado y cobrado"
                subtitle="Por mes, últimos 6 meses · valores con IVA"
                table={{ columns: ["Mes", "Facturado", "Cobrado"], rows: chart.map((c) => [c.label, money(c.values[0]), money(c.values[1])]) }}
              >
                {chart.every((c) => c.values[0] === 0 && c.values[1] === 0) ? (
                  <p className="sc-chart-empty">Aún no hay ventas contabilizadas en estos meses.</p>
                ) : (
                  <GroupedColumns data={chart} series={["Facturado", "Cobrado"]} format={money} axisFormat={compactMoney} />
                )}
              </ChartCard>
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Clientes que más te deben</h3>
                    <p>Saldo por cobrar de cada cliente</p>
                  </div>
                  <Link href={`${base}/cartera`} className="sc-link-btn">
                    Ver cartera
                  </Link>
                </header>
                {topClients.length === 0 ? (
                  <p className="sc-chart-empty">Nadie te debe: todo está cobrado.</p>
                ) : (
                  <RankedBars data={topClients} format={money} />
                )}
              </section>
            </div>
            <div className="sc-panel-col">
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>
                      Cartera por edades
                      <InfoTip>Agrupa lo que te deben según los días que lleva vencida cada factura.</InfoTip>
                    </h3>
                  </div>
                </header>
                <RankedBars data={AGING_BUCKETS.map((label, k) => ({ label, value: aging[k] }))} format={money} keepOrder colors={AGING_RAMP} />
                {vencido > 0 ? (
                  <p className="sc-alert mt-4 flex items-start gap-2 text-sm" data-tone="warn">
                    <Icon name="warn" size={18} />
                    <span>
                      Vencido: <strong>{money(vencido)}</strong> de {money(porCobrar)}.
                    </span>
                  </p>
                ) : (
                  <p className="sc-note mt-3">Nada vencido.</p>
                )}
              </section>
              <EventsCard title="Vencimientos" events={events} empty="No hay facturas por vencer esta semana ni vencidas." />
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <div className="sc-head-row">
              <h2 className="sc-h2">Últimas facturas</h2>
              <Link href={`${base}/facturas`} className="sc-link-btn">
                Ver todas
              </Link>
            </div>
            {/* Celular: una tarjeta por factura */}
            <div className="sc-only-mobile flex-col gap-2">
              {latest.map((i) => (
                <Link key={i.id} href={`${base}/facturas/${i.id}`} className="sc-item-card no-underline">
                  <header>
                    <strong>
                      {i.number} · {names[i.tercero_id]}
                    </strong>
                    <InvoiceTag state={invoiceState(i, today)} />
                  </header>
                  <small>
                    {shortDate(i.issue_date)} · {i.payment_form === "contado" ? "contado" : `vence ${shortDate(i.due_date)}`}
                  </small>
                  <span className="flex items-baseline justify-between gap-2">
                    <small>Total {money(i.total)}</small>
                    <strong>{i.status === "posted" ? `Por cobrar ${money(saldo(i))}` : i.status === "written_off" ? "Castigada" : "Borrador"}</strong>
                  </span>
                </Link>
              ))}
            </div>
            <div className="sc-card sc-table-box sc-only-desktop p-0">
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
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {latest.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <Link href={`${base}/facturas/${i.id}`} className="sc-cell-link">
                          {i.number}
                        </Link>
                      </td>
                      <td>{names[i.tercero_id]}</td>
                      <td>{shortDate(i.issue_date)}</td>
                      <td>{i.payment_form === "contado" ? "Contado" : shortDate(i.due_date)}</td>
                      <td className="text-right">{money(i.total)}</td>
                      <td className="text-right">{i.status === "posted" ? money(saldo(i)) : "—"}</td>
                      <td>
                        <InvoiceTag state={invoiceState(i, today)} />
                      </td>
                      <td className="text-right">
                        <Link href={`${base}/facturas/${i.id}`} className="sc-btn sc-btn-sm">
                          Ver
                        </Link>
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
