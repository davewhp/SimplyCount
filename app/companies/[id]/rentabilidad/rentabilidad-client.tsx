"use client";

// Rentabilidad · Resumen: ventas y utilidades con sus márgenes, utilidad neta por mes, «de cada $ 100 que
// vendes», lo que vemos (avisos con reglas fijas), punto de equilibrio, indicadores y el mes a mes.
import { useState } from "react";
import Link from "next/link";
import { money } from "@/lib/format";
import { shortDate } from "@/lib/ventas/calc";
import { breakEven, hundred, insights, millions, monthLong, pct, per100, pl, type PeriodKey } from "@/lib/rentabilidad";
import { ChartCard } from "@/components/charts";
import { DateChip, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import { StatusTag } from "@/components/ventas-ui";
import { BreakEvenMeter, HundredBars, InsightList, PeriodPicker, ProfitColumns } from "@/components/rentabilidad-ui";
import { exportRentabilidad, useProfitability, type ProfitData } from "./data";

export default function RentabilidadClient({ companyId }: { companyId: string }) {
  const [period, setPeriod] = useState<PeriodKey>("anio");
  const { data, error, loading } = useProfitability(companyId, period);
  return <RentabilidadView companyId={companyId} data={data} error={error} loading={loading} period={period} onPeriod={setPeriod} />;
}

export function RentabilidadView({ companyId, data, error, loading, period, onPeriod }: { companyId: string; data: ProfitData | null; error: string | null; loading: boolean; period: PeriodKey; onPeriod: (k: PeriodKey) => void }) {
  const base = `/companies/${companyId}`;

  if (!data) {
    return (
      <main className="sc-page sc-page-wide">
        {error ? <p className="sc-alert" data-tone="warn">{error}</p> : <p className="text-sm text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const t = pl(data.months);
  const prev = pl(data.prev);
  const prevYear = Number(data.to.slice(0, 4)) - 1;
  const hasPrev = prev.sales > 0;
  const growth = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
  const g = growth(t.sales, prev.sales);
  const full = data.months.filter((m) => m.month !== data.openMonth);
  const be = breakEven(pl(full), full.length);
  const h = hundred(t);
  const list = insights({ months: data.months, openMonth: data.openMonth, products: data.products, clients: data.clients });
  const showsOpen = data.months.some((m) => m.month === data.openMonth);
  const periodStart = data.from.slice(0, 7);
  const note = hasPrev
    ? `Comparado con el mismo periodo de ${prevYear}.`
    : data.firstMonth && data.firstMonth > periodStart
      ? `Esta empresa tiene datos desde ${monthLong(data.firstMonth).toLowerCase()} de ${data.firstMonth.slice(0, 4)}.`
      : "";
  const empty = data.months.length === 0;
  const neg = (n: number) => (n < 0 ? "text-right sc-neg" : "text-right");

  return (
    <main className="sc-page sc-page-wide gap-6" aria-busy={loading}>
      <PanelHead
        title="Rentabilidad"
        subtitle="Cuánto te queda de lo que vendes y de dónde sale la utilidad."
        actions={
          <>
            <DateChip>
              {shortDate(data.from)} – {shortDate(data.to)}
            </DateChip>
            <button type="button" className="sc-btn" onClick={() => exportRentabilidad(data)} disabled={empty || loading}>
              <Icon name="down" size={18} />
              Exportar a Excel
            </button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <PeriodPicker value={period} onChange={onPeriod} />
        {note && <span className="text-sm text-gray-600">{note}</span>}
      </div>
      {error && (
        <p className="sc-alert" data-tone="warn">
          {error}
        </p>
      )}

      {empty ? (
        <section className="sc-panel-card">
          <EmptyState title="Todavía no hay movimientos en este periodo">
            Cuando registres ventas, compras, gastos o nómina, aquí verás cuánto te queda de lo que vendes. Prueba con «Últimos 12 meses».
          </EmptyState>
        </section>
      ) : (
        <div className={loading ? "flex flex-col gap-6 opacity-60" : "flex flex-col gap-6"}>
          <SummaryStrip
            items={[
              g !== null
                ? { label: "Ventas", value: money(t.sales), icon: "cart", tone: "indigo", hint: `${pct(Math.abs(g), 0)} vs. ${prevYear}`, trend: g >= 0 ? "good" : "bad", trendIcon: g >= 0 ? "up" : "down" }
                : { label: "Ventas", value: money(t.sales), icon: "cart", tone: "indigo", hint: "Ingresos operacionales" },
              { label: "Utilidad bruta", value: money(t.gross), icon: "coins", tone: "lav", hint: `Margen bruto ${pct(t.grossMargin)}` },
              { label: "Utilidad operacional", value: money(t.operating), icon: "bars", tone: "lav", hint: `Margen operacional ${pct(t.operatingMargin)}` },
              {
                label: "Utilidad neta",
                value: money(t.net),
                icon: "percent",
                tone: t.net < 0 ? "coral" : "mint",
                hint: hasPrev ? `Margen neto ${pct(t.netMargin)} · ${prevYear}: ${pct(prev.netMargin)}` : `Margen neto ${pct(t.netMargin)}`,
              },
            ]}
          />

          <div className="sc-panel-grid">
            <div className="sc-panel-col">
              <ChartCard
                title="Utilidad neta por mes"
                subtitle="Lo que te quedó cada mes después de costos, gastos e impuestos"
                table={{
                  columns: ["Mes", "Ventas", "Utilidad neta", "Margen neto"],
                  rows: data.months.map((m) => {
                    const p = pl([m]);
                    return [`${monthLong(m.month)}${m.month === data.openMonth ? " (en curso)" : ""}`, money(p.sales), money(p.net), pct(p.netMargin)];
                  }),
                }}
              >
                <ProfitColumns months={data.months} openMonth={data.openMonth} />
                <p className="mt-2 text-xs text-gray-600">Sobre cada barra, el margen neto{showsOpen ? ". Rayas: mes en curso." : "."}</p>
              </ChartCard>

              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Lo que vemos</h3>
                    <p>Lo calcula la app con tus cifras; revísalo con tu contador</p>
                  </div>
                </header>
                {list.length > 0 ? <InsightList items={list} /> : <p className="text-sm text-gray-600">No vemos alertas en este periodo.</p>}
              </section>
            </div>

            <div className="sc-panel-col">
              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>De cada $ 100 que vendes</h3>
                    <p>Ventas del periodo repartidas en lo que cuesta y lo que te queda</p>
                  </div>
                </header>
                {h ? (
                  <>
                    <HundredBars rows={h} />
                    <p className="sc-note mt-4">
                      {t.net >= 0 ? (
                        <>
                          Te quedan <strong>{per100(((t.net / t.sales) * 100))}</strong> de cada $ 100.
                        </>
                      ) : (
                        <>
                          Pierdes <strong>{per100((t.net / t.sales) * 100)}</strong> por cada $ 100 que vendes.
                        </>
                      )}{" "}
                      {t.cost > 0 ? (
                        <>
                          El costo de ventas se lleva <strong>{per100((t.cost / t.sales) * 100)}</strong>.
                        </>
                      ) : (
                        <>No hay costo de ventas: lo que cuesta tu servicio está en los gastos.</>
                      )}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-gray-600">No hubo ventas en este periodo.</p>
                )}
              </section>

              <section className="sc-panel-card">
                <header className="sc-panel-card-head">
                  <div>
                    <h3>Punto de equilibrio</h3>
                    <p>Cuánto vender al mes para no perder</p>
                  </div>
                </header>
                {be ? (
                  <>
                    <p className="text-[15px]">
                      Necesitas vender <strong>{millions(be.monthly)} al mes</strong> para cubrir tus gastos.{" "}
                      {be.over >= 0 ? `Hoy vendes ${pct(be.over, 0)} por encima.` : `Hoy vendes ${pct(-be.over, 0)} por debajo.`}
                    </p>
                    <BreakEvenMeter monthly={be.monthly} average={be.average} />
                    <p className="text-xs text-gray-600">
                      Estimado con {full.length === 1 ? "el mes completo" : `los ${full.length} meses completos`} del periodo: los gastos de administración y ventas como fijos y el
                      costo de ventas como variable.
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-gray-600">Para calcularlo necesitamos al menos un mes completo con ventas y utilidad bruta.</p>
                )}
              </section>
            </div>
          </div>

          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Indicadores</h3>
                <p>Para tu contador</p>
              </div>
            </header>
            <dl className="sc-ratios">
              <div>
                <dt>Margen bruto</dt>
                <dd>{pct(t.grossMargin)}</dd>
              </div>
              <div>
                <dt>Margen operacional</dt>
                <dd>{pct(t.operatingMargin)}</dd>
              </div>
              <div>
                <dt>
                  EBITDA <InfoTip>Utilidad operacional más depreciaciones y amortizaciones: lo que genera la operación antes de esos gastos que no son salida de plata.</InfoTip>
                </dt>
                <dd>
                  {money(t.ebitda)} <small>· {pct(t.ebitdaMargin)}</small>
                </dd>
              </div>
              <div>
                <dt>Margen neto</dt>
                <dd>{pct(t.netMargin)}</dd>
              </div>
              <div>
                <dt>
                  Rentabilidad del patrimonio (ROE) <InfoTip>Utilidad neta del periodo dividida entre el patrimonio a la fecha final.</InfoTip>
                </dt>
                <dd>{data.balance && data.balance.equity > 0 ? pct((t.net / data.balance.equity) * 100) : "—"}</dd>
              </div>
              <div>
                <dt>
                  Rentabilidad del activo (ROA) <InfoTip>Utilidad neta del periodo dividida entre el activo total a la fecha final.</InfoTip>
                </dt>
                <dd>{data.balance && data.balance.assets > 0 ? pct((t.net / data.balance.assets) * 100) : "—"}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-gray-600">
              Del periodo, sin anualizar.
              {data.balance ? ` Patrimonio ${money(data.balance.equity)} y activo ${money(data.balance.assets)} al ${shortDate(data.to)}.` : ""}
            </p>
          </section>

          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Mes a mes</h3>
                <p>Sale del estado de resultados de cada mes</p>
              </div>
              <Link href={`${base}/estados`} className="sc-link-btn">
                Ver estados financieros
              </Link>
            </header>
            <div className="sc-table-box">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Mes</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Utilidad bruta</th>
                    <th className="text-right">Margen bruto</th>
                    <th className="text-right">Utilidad operacional</th>
                    <th className="text-right">Utilidad neta</th>
                    <th className="text-right">Margen neto</th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => {
                    const p = pl([m]);
                    return (
                      <tr key={m.month}>
                        <td>
                          <strong>{monthLong(m.month)}</strong>{" "}
                          {m.month === data.openMonth && (
                            <StatusTag status="open">En curso</StatusTag>
                          )}
                        </td>
                        <td className="text-right">{money(p.sales)}</td>
                        <td className="text-right">{money(p.gross)}</td>
                        <td className="text-right">{pct(p.grossMargin)}</td>
                        <td className={neg(p.operating)}>{money(p.operating)}</td>
                        <td className={neg(p.net)}>
                          <strong>{money(p.net)}</strong>
                        </td>
                        <td className={neg(p.net)}>{pct(p.netMargin)}</td>
                      </tr>
                    );
                  })}
                  <tr className="sc-total-row">
                    <td>
                      <strong>Total</strong>
                    </td>
                    <td className="text-right">
                      <strong>{money(t.sales)}</strong>
                    </td>
                    <td className="text-right">
                      <strong>{money(t.gross)}</strong>
                    </td>
                    <td className="text-right">
                      <strong>{pct(t.grossMargin)}</strong>
                    </td>
                    <td className={neg(t.operating)}>
                      <strong>{money(t.operating)}</strong>
                    </td>
                    <td className={neg(t.net)}>
                      <strong>{money(t.net)}</strong>
                    </td>
                    <td className={neg(t.net)}>
                      <strong>{pct(t.netMargin)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
