"use client";

// Rentabilidad · Por cliente: lo que deja cada cliente (ventas sin IVA menos el costo de lo que se le vendió),
// su margen, su parte de la utilidad bruta y lo que debe hoy.
import { useState } from "react";
import Link from "next/link";
import { money } from "@/lib/format";
import { shortDate } from "@/lib/ventas/calc";
import { millions, pct, type ClientRow, type PeriodKey } from "@/lib/rentabilidad";
import { RankedBars } from "@/components/charts";
import { DateChip, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import { MarginBar, PeriodPicker } from "@/components/rentabilidad-ui";
import { exportRentabilidad, useProfitability, type ProfitData } from "../data";

const gp = (c: ClientRow) => c.sales - c.cost;
const margin = (c: ClientRow) => (c.sales > 0 ? (gp(c) / c.sales) * 100 : null);

export default function ClientesClient({ companyId }: { companyId: string }) {
  const [period, setPeriod] = useState<PeriodKey>("anio");
  const { data, error, loading } = useProfitability(companyId, period);
  return <ClientesView companyId={companyId} data={data} error={error} loading={loading} period={period} onPeriod={setPeriod} />;
}

export function ClientesView({ companyId, data, error, loading, period, onPeriod }: { companyId: string; data: ProfitData | null; error: string | null; loading: boolean; period: PeriodKey; onPeriod: (k: PeriodKey) => void }) {
  const [query, setQuery] = useState("");
  const base = `/companies/${companyId}`;

  if (!data) {
    return (
      <main className="sc-page sc-page-wide">
        {error ? <p className="sc-alert" data-tone="warn">{error}</p> : <p className="text-sm text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const all = [...data.clients].sort((a, b) => gp(b) - gp(a));
  const total = all.reduce((a, c) => a + gp(c), 0);
  const sales = all.reduce((a, c) => a + c.sales, 0);
  const top3 = all.slice(0, 3);
  const top3Share = total > 0 ? (top3.reduce((a, c) => a + gp(c), 0) / total) * 100 : null;
  const big = all.filter((c) => c.sales >= 0.05 * sales);
  const best = big.length ? big.reduce((a, b) => ((margin(b) ?? 0) > (margin(a) ?? 0) ? b : a)) : null;
  const owes = top3.filter((c) => c.receivable > gp(c) && gp(c) > 0).sort((a, b) => b.receivable / gp(b) - a.receivable / gp(a))[0];
  const q = query.trim().toLowerCase();
  const rows = all.filter((c) => !q || c.name.toLowerCase().includes(q));
  const ranked = all.filter((c) => gp(c) > 0).slice(0, 10);

  return (
    <main className="sc-page sc-page-wide gap-6" aria-busy={loading}>
      <PanelHead
        title="Rentabilidad"
        subtitle="Qué clientes te dejan más utilidad y cuánto te deben."
        actions={
          <>
            <DateChip>
              {shortDate(data.from)} – {shortDate(data.to)}
            </DateChip>
            <button type="button" className="sc-btn" onClick={() => exportRentabilidad(data)} disabled={loading || data.months.length === 0}>
              <Icon name="down" size={18} />
              Exportar a Excel
            </button>
          </>
        }
      />
      <PeriodPicker value={period} onChange={onPeriod} />
      {error && (
        <p className="sc-alert" data-tone="warn">
          {error}
        </p>
      )}

      {all.length === 0 ? (
        <section className="sc-panel-card">
          <EmptyState title="No hay ventas en este periodo">Cuando contabilices facturas de venta, aquí verás cuánto te deja cada cliente.</EmptyState>
        </section>
      ) : (
        <div className={loading ? "flex flex-col gap-6 opacity-60" : "flex flex-col gap-6"}>
          <SummaryStrip
            items={[
              { label: "Clientes que compraron", value: String(all.length), icon: "people", tone: "indigo", hint: `Utilidad bruta ${millions(total)}` },
              all.length >= 3
                ? { label: "Los 3 que más dejan", value: pct(top3Share, 0), icon: "trend", tone: "lav", hint: "de tu utilidad bruta" }
                : { label: "El que más deja", value: pct(total > 0 ? (gp(all[0]) / total) * 100 : null, 0), icon: "trend", tone: "lav", hint: all[0].name },
              best
                ? { label: "Mejor margen", value: pct(margin(best)), icon: "up", tone: "mint", hint: `${best.name} · entre los que compran más del 5 %` }
                : { label: "Mejor margen", value: "—", icon: "up", tone: "mint" },
              {
                label: all.length >= 3 ? "Te deben los 3 que más dejan" : "Te deben hoy",
                value: millions(top3.reduce((a, c) => a + c.receivable, 0)),
                icon: "clock",
                tone: "coral",
                hint: "Cuida su cartera",
              },
            ]}
          />

          {ranked.length > 0 && (
            <section className="sc-panel-card">
              <header className="sc-panel-card-head">
                <div>
                  <h3>Utilidad bruta por cliente</h3>
                  <p>Ventas menos el costo de lo que le vendiste · en índigo, los 3 que más dejan</p>
                </div>
              </header>
              <RankedBars
                data={ranked.map((c) => ({ label: c.name, value: gp(c) }))}
                format={money}
                keepOrder
                colors={ranked.map((_, i) => (i < 3 ? "#465bff" : "#aeb7ff"))}
              />
            </section>
          )}

          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Clientes</h3>
                <p>Facturas contabilizadas del periodo, sin IVA · lo que deben, a hoy</p>
              </div>
            </header>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <span className="sc-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
                </svg>
                <input className="sc-input" placeholder="Buscar cliente" aria-label="Buscar cliente" value={query} onChange={(e) => setQuery(e.target.value)} />
              </span>
            </div>
            <div className="sc-table-box">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Cliente</th>
                    <th className="text-right">Facturas</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Costo de ventas</th>
                    <th className="text-right">Utilidad bruta</th>
                    <th className="text-right">Margen</th>
                    <th className="text-right">Del total</th>
                    <th className="text-right">Por cobrar hoy</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.tercero_id}>
                      <td>
                        <Link className="sc-cell-link" href={`${base}/ventas/cartera/${c.tercero_id}`}>
                          {c.name}
                        </Link>
                      </td>
                      <td className="text-right">{c.invoices}</td>
                      <td className="text-right">{money(c.sales)}</td>
                      <td className="text-right">{money(c.cost)}</td>
                      <td className={gp(c) < 0 ? "text-right sc-neg" : "text-right"}>
                        <strong>{money(gp(c))}</strong>
                      </td>
                      <td className="text-right">
                        <MarginBar value={margin(c)} />
                      </td>
                      <td className="text-right">{total > 0 ? pct((gp(c) / total) * 100) : "—"}</td>
                      <td className="text-right">{money(c.receivable)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center text-gray-600">
                        Ningún cliente coincide con la búsqueda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {owes && (
              <p className="sc-alert mt-3" data-tone="warn">
                <span>
                  <strong>{owes.name}</strong> te deja {millions(gp(owes))} de utilidad, pero hoy te debe {millions(owes.receivable)}: una venta no es utilidad hasta que la cobras.
                </span>
              </p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
