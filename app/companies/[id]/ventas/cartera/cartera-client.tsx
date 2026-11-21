"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { AGING_BUCKETS, AGING_SHORT, agingBucket, daysBetween, shortDate } from "@/lib/ventas/calc";
import { AGING_RAMP, RankedBars } from "@/components/charts";
import { DateChip, EventsCard, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import { docText } from "@/components/ventas-ui";
import type { Tercero } from "../../terceros/terceros-client";

type Open = { id: string; number: string; tercero_id: string; issue_date: string; due_date: string; balance: number };

export default function CarteraClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [open, setOpen] = useState<Open[]>([]);
  const [terceros, setTerceros] = useState<Record<string, Tercero>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, mem] = await Promise.all([
        supabase.from("sales_invoices").select("id, number, tercero_id, issue_date, due_date, net_total, paid").eq("company_id", companyId).eq("status", "posted"),
        supabase.from("terceros").select("*").eq("company_id", companyId),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      setOpen(
        ((inv.data as Record<string, unknown>[]) ?? [])
          .map((i) => ({ ...(i as unknown as Open), balance: Number(i.net_total) - Number(i.paid) }))
          .filter((i) => i.balance > 0),
      );
      setTerceros(Object.fromEntries(((ter.data as Tercero[]) ?? []).map((t) => [t.id, t])));
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const base = `/companies/${companyId}/ventas`;
  const buckets = [0, 0, 0, 0, 0];
  const byClient = new Map<string, number[]>();
  for (const i of open) {
    const b = agingBucket(daysBetween(i.due_date, today));
    buckets[b] += i.balance;
    const row = byClient.get(i.tercero_id) ?? [0, 0, 0, 0, 0];
    row[b] += i.balance;
    byClient.set(i.tercero_id, row);
  }
  const total = buckets.reduce((s, v) => s + v, 0);
  const overdue = total - buckets[0];
  const over90 = open.filter((i) => daysBetween(i.due_date, today) > 90);

  const q = query.trim().toLowerCase();
  const rows = [...byClient.entries()]
    .map(([id, b]) => ({ id, b, total: b.reduce((s, v) => s + v, 0), t: terceros[id] }))
    .filter((r) => !q || (r.t?.name ?? "").toLowerCase().includes(q) || (r.t?.doc_number ?? "").includes(q))
    .sort((a, b) => b.total - a.total);

  const priority = [...open]
    .filter((i) => daysBetween(i.due_date, today) > 0)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 4)
    .map((i) => ({
      key: i.id,
      title: `${i.number} · ${terceros[i.tercero_id]?.name ?? "Cliente"}`,
      detail: `${money(i.balance)} por cobrar`,
      when: `Vencida hace ${daysBetween(i.due_date, today)} días`,
      tone: "warn" as const,
      href: `${base}/cobros/nuevo?cliente=${i.tercero_id}&factura=${i.id}`,
      action: "Cobrar",
    }));
  const pct = (v: number) => (total ? `${((v / total) * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} % de la cartera` : "—");

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Cartera"
        subtitle="Lo que tus clientes te deben, según los días que lleva vencida cada factura."
        actions={
          <>
            <DateChip>Al {shortDate(today)}</DateChip>
            {canWrite && (
              <Link href={`${base}/cobros/nuevo`} className="sc-btn-primary">
                <Icon name="coins" size={18} />
                Registrar cobro
              </Link>
            )}
          </>
        }
      />
      {error && <p className="text-red-700">{error}</p>}

      {loaded && open.length === 0 ? (
        <EmptyState title="No tienes cartera pendiente">Cuando registres facturas a crédito, lo que te deben aparecerá aquí.</EmptyState>
      ) : (
        <>
          <SummaryStrip
            items={[
              { label: "Total por cobrar", value: money(total), icon: "coins", tone: "indigo", hint: `${open.length} factura(s) abiertas` },
              { label: "Por vencer", value: money(buckets[0]), icon: "clock", tone: "lav", hint: pct(buckets[0]) },
              {
                label: "Vencido",
                value: money(overdue),
                icon: "alert",
                tone: "coral",
                hint: pct(overdue),
                ...(overdue > 0 ? { trend: "bad" as const, trendIcon: "warn" as const } : {}),
              },
              {
                label: "Más de 90 días",
                value: money(buckets[4]),
                icon: "warn",
                tone: "coral",
                hint: over90.length ? `${over90.length} factura(s) · alto riesgo` : "Ninguna",
                ...(over90.length ? { trend: "bad" as const } : {}),
              },
            ]}
          />
          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Por edades</h3>
                    <p>Días desde que venció cada factura</p>
                  </div>
                </header>
                <RankedBars data={AGING_BUCKETS.map((label, k) => ({ label, value: buckets[k] }))} format={money} keepOrder colors={AGING_RAMP} />
              </section>
            </div>
            <div className="sc-panel-col">
              <EventsCard title="Para cobrar primero" events={priority} empty="No hay facturas vencidas." />
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <div className="sc-toolbar">
              <h2 className="sc-h2 flex-1">Por cliente</h2>
              <span className="sc-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
                </svg>
                <input className="sc-input" placeholder="Buscar cliente o NIT" aria-label="Buscar cliente o NIT" value={query} onChange={(e) => setQuery(e.target.value)} />
              </span>
            </div>
            <div className="sc-card sc-table-box p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Cliente</th>
                    {AGING_SHORT.map((b) => (
                      <th key={b} className="text-right">
                        {b}
                      </th>
                    ))}
                    <th className="text-right">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.t?.name}
                        {r.t && <span className="sc-cell-sub">{docText(r.t)}</span>}
                      </td>
                      {r.b.map((v, k) => (
                        <td key={k} className={`text-right${v && k === 4 ? " is-warn" : ""}${v ? "" : " text-gray-600"}`}>
                          {v ? money(v) : "—"}
                        </td>
                      ))}
                      <td className="text-right">
                        <strong>{money(r.total)}</strong>
                      </td>
                      <td className="text-right">
                        <Link href={`${base}/cartera/${r.id}`} className="sc-btn text-sm whitespace-nowrap">
                          Estado de cuenta
                        </Link>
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
            <p className="sc-note">Días de vencida contados al {shortDate(today)}. El estado de cuenta se puede imprimir o guardar en PDF para enviarlo al cliente.</p>
          </section>
        </>
      )}
    </main>
  );
}
