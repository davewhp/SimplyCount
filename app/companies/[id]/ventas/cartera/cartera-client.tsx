"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { AGING_BUCKETS, AGING_SHORT, agingBucket, daysBetween, shortDate } from "@/lib/ventas/calc";
import { AGING_RAMP, RankedBars } from "@/components/charts";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import { DateChip, EventsCard, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import { docText } from "@/components/ventas-ui";
import type { Tercero } from "../../terceros/terceros-client";

type Open = { id: string; number: string; tercero_id: string; issue_date: string; due_date: string; balance: number; impairment: number };
type Castigada = {
  id: string;
  invoice_id: string;
  number: string;
  tercero_id: string;
  writeoff_date: string;
  reason: string;
  amount: number;
  recovered: number;
};

export default function CarteraClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const year = today.slice(0, 4);
  const [open, setOpen] = useState<Open[]>([]);
  const [impairmentTotal, setImpairmentTotal] = useState(0);
  const [impairmentByClient, setImpairmentByClient] = useState<Record<string, number>>({});
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [castigadas, setCastigadas] = useState<Castigada[]>([]);
  const [terceros, setTerceros] = useState<Record<string, Tercero>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<"abierta" | "castigada">("abierta");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, mem, wo, run] = await Promise.all([
        supabase
          .from("sales_invoices")
          .select("id, number, tercero_id, issue_date, due_date, net_total, paid, impairment, status")
          .eq("company_id", companyId)
          .in("status", ["posted", "written_off"]),
        supabase.from("terceros").select("*").eq("company_id", companyId),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase
          .from("receivable_writeoffs")
          .select("id, invoice_id, writeoff_date, reason, amount, paid_before")
          .eq("company_id", companyId)
          .eq("status", "posted")
          .order("writeoff_date", { ascending: false }),
        supabase.from("impairment_runs").select("run_date").eq("company_id", companyId).order("run_date", { ascending: false }).limit(1),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      const rows = ((inv.data as Record<string, unknown>[]) ?? []).map((i) => ({
        id: String(i.id),
        number: String(i.number),
        tercero_id: String(i.tercero_id),
        issue_date: String(i.issue_date),
        due_date: String(i.due_date),
        status: String(i.status),
        paid: Number(i.paid),
        balance: Number(i.net_total) - Number(i.paid),
        impairment: Number(i.impairment ?? 0),
      }));
      const posted = rows.filter((i) => i.status === "posted");
      setOpen(posted.filter((i) => i.balance > 0));
      const byClient: Record<string, number> = {};
      for (const i of posted) if (i.impairment) byClient[i.tercero_id] = (byClient[i.tercero_id] ?? 0) + i.impairment;
      setImpairmentByClient(byClient);
      setImpairmentTotal(posted.reduce((s, i) => s + i.impairment, 0));
      setLastRun((run.data?.[0]?.run_date as string | undefined) ?? null);
      const byId = new Map(rows.map((i) => [i.id, i]));
      setCastigadas(
        ((wo.data as Record<string, unknown>[]) ?? []).map((w) => {
          const i = byId.get(String(w.invoice_id));
          return {
            id: String(w.id),
            invoice_id: String(w.invoice_id),
            number: i?.number ?? "",
            tercero_id: i?.tercero_id ?? "",
            writeoff_date: String(w.writeoff_date),
            reason: String(w.reason),
            amount: Number(w.amount),
            recovered: Math.max((i?.paid ?? 0) - Number(w.paid_before), 0),
          };
        }),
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
  const thisYear = castigadas.filter((c) => c.writeoff_date.startsWith(year));
  const castigadoYear = thisYear.reduce((s, c) => s + c.amount, 0);
  const recoveredYear = thisYear.reduce((s, c) => s + c.recovered, 0);

  const q = query.trim().toLowerCase();
  const match = (id: string) => !q || (terceros[id]?.name ?? "").toLowerCase().includes(q) || (terceros[id]?.doc_number ?? "").includes(q);
  const rows = [...byClient.entries()]
    .map(([id, b]) => ({ id, b, total: b.reduce((s, v) => s + v, 0), t: terceros[id] }))
    .filter((r) => match(r.id))
    .sort((a, b) => b.total - a.total);
  const castRows = castigadas.filter((c) => match(c.tercero_id) || c.number.toLowerCase().includes(q));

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
  function exportar() {
    const all = [...byClient.entries()].map(([id, b]) => ({ id, b, total: b.reduce((s, v) => s + v, 0), t: terceros[id] })).sort((a, b) => b.total - a.total);
    const imp = (id: string) => impairmentByClient[id] ?? 0;
    downloadXlsx(fileName("Cartera", today), [
      {
        name: "Por cliente",
        rows: [
          ["Cliente", "Documento", ...AGING_BUCKETS, "Total", "Deterioro"],
          ...all.map((r) => [r.t?.name ?? "", r.t?.doc_number ?? "", ...r.b, r.total, imp(r.id)]),
          ["Total", "", ...buckets, total, all.reduce((s, r) => s + imp(r.id), 0)],
        ],
        boldRows: [0, all.length + 1],
      },
      {
        name: "Facturas",
        rows: [
          ["Factura", "Cliente", "Emisión", "Vence", "Días de vencida", "Saldo"],
          ...[...open].sort((a, b) => a.due_date.localeCompare(b.due_date)).map((i) => [i.number, terceros[i.tercero_id]?.name ?? "", i.issue_date, i.due_date, Math.max(0, daysBetween(i.due_date, today)), i.balance]),
        ],
      },
    ]);
  }
  const pct = (v: number) => (total ? `${((v / total) * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} % de la cartera` : "—");

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Cartera"
        subtitle="Lo que tus clientes te deben, según los días que lleva vencida cada factura."
        actions={
          <>
            <DateChip>Al {shortDate(today)}</DateChip>
            <button type="button" className="sc-btn" onClick={exportar} disabled={!loaded || open.length === 0}>
              <Icon name="down" size={18} />
              Exportar a Excel
            </button>
            <Link href={`${base}/cartera/deterioro`} className="sc-btn">
              <Icon name="pie" size={18} />
              Deterioro de cartera
            </Link>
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

      {loaded && open.length === 0 && castigadas.length === 0 ? (
        <EmptyState title="No tienes cartera pendiente">Cuando registres facturas a crédito, lo que te deben aparecerá aquí.</EmptyState>
      ) : (
        <>
          <SummaryStrip
            items={[
              { label: "Total por cobrar", value: money(total), icon: "coins", tone: "indigo", hint: `${open.length} factura(s) abiertas` },
              {
                label: "Vencido",
                value: money(overdue),
                icon: "alert",
                tone: "coral",
                hint: pct(overdue),
                ...(overdue > 0 ? { trend: "bad" as const, trendIcon: "warn" as const } : {}),
              },
              {
                label: "Deterioro acumulado",
                value: money(impairmentTotal),
                icon: "pie",
                tone: "lav",
                hint: lastRun ? `Último cálculo: ${shortDate(lastRun)}` : "Aún no lo has calculado",
              },
              {
                label: `Castigado en ${year}`,
                value: money(castigadoYear),
                icon: "flag",
                tone: "lav",
                hint: thisYear.length ? `${thisYear.length} factura(s) · recuperado ${money(recoveredYear)}` : "Ninguna factura",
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
              <h2 className="sc-h2 flex-1">{view === "abierta" ? "Por cliente" : "Facturas castigadas"}</h2>
              <div className="sc-seg" role="group" aria-label="Qué cartera ver">
                <button type="button" aria-pressed={view === "abierta"} onClick={() => setView("abierta")}>
                  Abierta · {byClient.size} cliente(s)
                </button>
                <button type="button" aria-pressed={view === "castigada"} onClick={() => setView("castigada")}>
                  Castigada · {castigadas.length}
                </button>
              </div>
              <span className="sc-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
                </svg>
                <input className="sc-input" placeholder="Buscar cliente o NIT" aria-label="Buscar cliente o NIT" value={query} onChange={(e) => setQuery(e.target.value)} />
              </span>
            </div>
            {view === "abierta" ? (
              <>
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
                        <th className="text-right">Deterioro</th>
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
                          <td className={`text-right${impairmentByClient[r.id] ? "" : " text-gray-600"}`}>
                            {impairmentByClient[r.id] ? money(impairmentByClient[r.id]) : "—"}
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
                        <td className="text-right">{money(impairmentTotal)}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="sc-note">
                  Días de vencida contados al {shortDate(today)}. El deterioro es el que quedó en el último cálculo. El estado de cuenta se puede
                  imprimir o guardar en PDF para enviarlo al cliente.
                </p>
              </>
            ) : castRows.length === 0 ? (
              <EmptyState title="No hay facturas castigadas">
                Cuando des por perdida una factura vencida (desde la factura o el estado de cuenta del cliente), aparecerá aquí.
              </EmptyState>
            ) : (
              <>
                <div className="sc-card sc-table-box p-0">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="text-left">Factura</th>
                        <th className="text-left">Cliente</th>
                        <th className="text-left">Castigada</th>
                        <th className="text-left">Motivo</th>
                        <th className="text-right">Castigado</th>
                        <th className="text-right">Recuperado</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {castRows.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <Link href={`${base}/facturas/${c.invoice_id}`} className="sc-cell-link">
                              {c.number}
                            </Link>
                          </td>
                          <td>{terceros[c.tercero_id]?.name}</td>
                          <td>{shortDate(c.writeoff_date)}</td>
                          <td>{c.reason}</td>
                          <td className="text-right">{money(c.amount)}</td>
                          <td className={`text-right${c.recovered ? "" : " text-gray-600"}`}>{c.recovered ? money(c.recovered) : "—"}</td>
                          <td className="text-right">
                            <Link href={`${base}/facturas/${c.invoice_id}`} className="sc-btn text-sm" aria-label={`Ver ${c.number}`}>
                              Ver
                            </Link>
                          </td>
                        </tr>
                      ))}
                      <tr className="is-total">
                        <td colSpan={4}>Total</td>
                        <td className="text-right">{money(castRows.reduce((s, c) => s + c.amount, 0))}</td>
                        <td className="text-right">{money(castRows.reduce((s, c) => s + c.recovered, 0))}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="sc-note">
                  Una factura castigada sale de la cartera y del estado de cuenta, pero no se borra. Sigue contando en las ventas del mes en que
                  se emitió, y lo que el cliente pague después entra como recuperación.
                </p>
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
