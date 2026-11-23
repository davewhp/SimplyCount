"use client";

// Rentabilidad · Por producto: cuánto deja cada producto o servicio (ventas sin IVA menos el costo del kárdex),
// su margen y su parte de la utilidad bruta. Los servicios no llevan costo directo.
import { useState } from "react";
import { money } from "@/lib/format";
import { shortDate } from "@/lib/ventas/calc";
import { millions, pct, productMargin, type PeriodKey, type ProductRow } from "@/lib/rentabilidad";
import { RankedBars } from "@/components/charts";
import { DateChip, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import { StatusTag } from "@/components/ventas-ui";
import { MarginBar, PeriodPicker } from "@/components/rentabilidad-ui";
import { exportRentabilidad, useProfitability, type ProfitData } from "../data";

type Kind = "todos" | "producto" | "servicio";
type Sort = "utilidad" | "ventas" | "margen" | "vendidas";
const SORTS: { key: Sort; label: string }[] = [
  { key: "utilidad", label: "Ordenar por utilidad bruta" },
  { key: "ventas", label: "Ordenar por ventas" },
  { key: "margen", label: "Ordenar por margen" },
  { key: "vendidas", label: "Ordenar por unidades vendidas" },
];

const gp = (p: ProductRow) => p.sales - p.cost;
const qty = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });

export default function ProductosClient({ companyId }: { companyId: string }) {
  const [period, setPeriod] = useState<PeriodKey>("anio");
  const { data, error, loading } = useProfitability(companyId, period);
  return <ProductosView companyId={companyId} data={data} error={error} loading={loading} period={period} onPeriod={setPeriod} />;
}

export function ProductosView({ data, error, loading, period, onPeriod }: { companyId?: string; data: ProfitData | null; error: string | null; loading: boolean; period: PeriodKey; onPeriod: (k: PeriodKey) => void }) {
  const [kind, setKind] = useState<Kind>("todos");
  const [sort, setSort] = useState<Sort>("utilidad");
  const [query, setQuery] = useState("");

  if (!data) {
    return (
      <main className="sc-page sc-page-wide">
        {error ? <p className="sc-alert" data-tone="warn">{error}</p> : <p className="text-sm text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const all = data.products;
  const total = all.reduce((a, p) => a + gp(p), 0);
  const goods = all.filter((p) => p.kind === "producto" && p.sales > 0 && p.cost > 0);
  const best = goods.length ? goods.reduce((a, b) => ((productMargin(b) ?? 0) > (productMargin(a) ?? 0) ? b : a)) : null;
  const low = goods.length >= 2 ? goods.reduce((a, b) => ((productMargin(b) ?? 0) < (productMargin(a) ?? 0) ? b : a)) : null;
  const goodsMargin = goods.length ? (goods.reduce((a, p) => a + gp(p), 0) / goods.reduce((a, p) => a + p.sales, 0)) * 100 : null;
  const q = query.trim().toLowerCase();
  const rows = all
    .filter((p) => kind === "todos" || p.kind === kind)
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.code ?? "").toLowerCase().includes(q))
    .sort((a, b) =>
      sort === "ventas" ? b.sales - a.sales : sort === "margen" ? (productMargin(b) ?? -1e9) - (productMargin(a) ?? -1e9) : sort === "vendidas" ? b.quantity - a.quantity : gp(b) - gp(a),
    );
  const ranked = [...all].filter((p) => gp(p) > 0).sort((a, b) => gp(b) - gp(a)).slice(0, 10);

  return (
    <main className="sc-page sc-page-wide gap-6" aria-busy={loading}>
      <PanelHead
        title="Rentabilidad"
        subtitle="Qué productos te dejan más y cuáles casi no te dejan."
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
          <EmptyState title="No hay ventas en este periodo">Cuando contabilices facturas de venta, aquí verás cuánto te deja cada producto.</EmptyState>
        </section>
      ) : (
        <div className={loading ? "flex flex-col gap-6 opacity-60" : "flex flex-col gap-6"}>
          <SummaryStrip
            items={[
              { label: "Productos y servicios vendidos", value: String(all.length), icon: "box", tone: "indigo", hint: `Utilidad bruta ${millions(total)}` },
              best
                ? { label: "Mejor margen", value: pct(productMargin(best)), icon: "up", tone: "mint", hint: best.name }
                : { label: "Mejor margen", value: "—", icon: "up", tone: "mint", hint: "Sin productos con costo" },
              low
                ? { label: "Margen más bajo", value: pct(productMargin(low)), icon: "down", tone: "coral", hint: low.name }
                : { label: "Margen más bajo", value: "—", icon: "down", tone: "coral", hint: "Hace falta más de un producto" },
              { label: "Margen bruto de los productos", value: pct(goodsMargin), icon: "percent", tone: "lav", hint: "Sin contar los servicios" },
            ]}
          />

          {ranked.length > 0 && (
            <section className="sc-panel-card">
              <header className="sc-panel-card-head">
                <div>
                  <h3>Utilidad bruta por producto</h3>
                  <p>Ventas menos el costo de lo vendido{ranked.some((p) => p.kind === "servicio") ? " · en lila claro, los servicios" : ""}</p>
                </div>
              </header>
              <RankedBars
                data={ranked.map((p) => ({ label: p.name, value: gp(p) }))}
                format={money}
                keepOrder
                colors={ranked.map((p) => (p.kind === "servicio" ? "#aeb7ff" : "#465bff"))}
              />
            </section>
          )}

          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Productos y servicios</h3>
                <p>Facturas contabilizadas del periodo, sin IVA</p>
              </div>
            </header>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <span className="sc-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
                </svg>
                <input className="sc-input" placeholder="Buscar producto o código" aria-label="Buscar producto o código" value={query} onChange={(e) => setQuery(e.target.value)} />
              </span>
              <div className="sc-seg" role="group" aria-label="Tipo">
                {(
                  [
                    ["todos", "Todos"],
                    ["producto", "Productos"],
                    ["servicio", "Servicios"],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {label}
                  </button>
                ))}
              </div>
              <select className="sc-input w-auto" aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sc-table-box">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Producto</th>
                    <th className="text-right">Vendidas</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Costo de ventas</th>
                    <th className="text-right">Utilidad bruta</th>
                    <th className="text-right">Margen</th>
                    <th className="text-right">Del total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const m = productMargin(p);
                    const service = p.kind === "servicio" && p.cost === 0;
                    return (
                      <tr key={`${p.product_id ?? "otros"}-${p.kind}`}>
                        <td>
                          <strong>{p.name}</strong>
                          <span className="sc-cell-sub">
                            {p.code ? `${p.code} · ` : ""}
                            {p.kind === "servicio" ? "Servicio" : "Producto"}
                          </span>
                          {m !== null && m < 0 && <StatusTag status="due">Por debajo del costo</StatusTag>}
                          {low && p === low && m !== null && m >= 0 && <StatusTag status="partial">Margen más bajo</StatusTag>}
                        </td>
                        <td className="text-right">{qty(p.quantity)}</td>
                        <td className="text-right">{money(p.sales)}</td>
                        <td className="text-right">{service ? <span className="sc-muted">—</span> : money(p.cost)}</td>
                        <td className={gp(p) < 0 ? "text-right sc-neg" : "text-right"}>
                          <strong>{money(gp(p))}</strong>
                        </td>
                        <td className="text-right">{service ? <span className="sc-muted">Sin costo directo</span> : <MarginBar value={m} />}</td>
                        <td className="text-right">{total > 0 ? pct((gp(p) / total) * 100) : "—"}</td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-gray-600">
                        Ningún producto coincide con la búsqueda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="sc-note mt-3">
              El costo de cada venta sale del kárdex (costo promedio del producto ese día). Los servicios no llevan costo directo: lo que cuestan está en los gastos de la empresa.
            </p>
          </section>
        </div>
      )}
    </main>
  );
}
