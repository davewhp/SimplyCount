"use client";

// Inicio a tu medida: lo que muestra cada tablero de la empresa.
import Link from "next/link";
import { AGING_RAMP, ChartCard, GroupedColumns, INCOME_EXPENSE, RankedBars } from "@/components/charts";
import { EventsCard, IndicatorsCard, StatCard } from "@/components/panel";
import { MarginBar } from "@/components/rentabilidad-ui";
import { compactMoney, money } from "@/lib/format";
import { monthLabel } from "@/lib/payroll/dates";
import { AGING_SHORT } from "@/lib/ventas/calc";
import { comparacion, venceTexto } from "@/lib/inicio/calc";
import type { Ctx, Datos, Fuente } from "@/lib/inicio/datos";
import type { Item, Meses } from "@/lib/inicio/tableros";

export type TableroProps = {
  item: Item;
  ctx: Ctx;
  datos: Partial<Datos>;
  errores: Partial<Record<Fuente, string>>;
  indicadores: { label: string; sub: string; value: string }[];
  onMeses: (m: Meses) => void;
};

const KIND: Record<string, string> = { caja: "Caja", banco: "Cuenta corriente", ahorros: "Cuenta de ahorros", billetera: "Billetera" };
const RUN: Record<"draft" | "posted" | "paid", { label: string; tag: string }> = {
  draft: { label: "En borrador", tag: "draft" },
  posted: { label: "Contabilizada", tag: "posted" },
  paid: { label: "Pagada", tag: "paid" },
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// null: listo; "cargando"; o el mensaje del error
function estadoDe(p: TableroProps, ...fs: Fuente[]): string | null {
  const err = fs.map((f) => p.errores[f]).find(Boolean);
  if (err) return err;
  return fs.some((f) => p.datos[f] === undefined) ? "cargando" : null;
}

function Tarjeta({
  title,
  sub,
  link,
  estado,
  children,
}: {
  title: string;
  sub?: string;
  link?: { href: string; label: string };
  estado?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <section className="sc-panel-card sc-tablero">
      <header className="sc-panel-card-head">
        <div>
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        {link && (
          <Link href={link.href} className="sc-link-btn">
            {link.label}
          </Link>
        )}
      </header>
      {estado === "cargando" ? (
        <p className="sc-tablero-msg">Cargando…</p>
      ) : estado ? (
        <p className="sc-tablero-msg" data-tone="warn">
          No se pudo cargar: {estado}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

function MesesToggle({ value, onChange }: { value: Meses; onChange: (m: Meses) => void }) {
  return (
    <div className="sc-seg sc-seg-sm" role="group" aria-label="Meses de la gráfica">
      {([6, 12] as Meses[]).map((n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)}>
          {n} meses
        </button>
      ))}
    </div>
  );
}

const mesCorto = (iso: string) => monthLabel(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
// Cuántos avisos se ven de entrada: menos en un tablero pequeño para que no estire la fila (el resto, con «Ver más»)
const cuantos = (item: Item) => (item.size === "P" ? 3 : item.size === "M" ? 4 : item.size === "G" ? 5 : 6);

export function TableroEmpresa(p: TableroProps) {
  const { item, ctx, datos } = p;
  const base = ctx.base;
  const year = ctx.today.slice(0, 4);
  const actual = datos.meses?.at(-1);
  const income = actual?.income ?? 0;
  const spend = (actual?.expenses ?? 0) + (actual?.costs ?? 0);

  switch (item.id) {
    case "caja": {
      const st = estadoDe(p, "tesoreria");
      const cuentas = datos.tesoreria ?? [];
      return (
        <StatCard
          as="section"
          item={{
            label: "Caja y bancos",
            value: st === "cargando" ? "…" : st ? "—" : money(sum(cuentas.map((c) => c.balance))),
            icon: "bank",
            tone: "indigo",
            hint: st && st !== "cargando" ? "No se pudo cargar" : st ? undefined : `${cuentas.length} cuenta(s) · saldo de hoy`,
          }}
        />
      );
    }

    case "ingresos_mes":
    case "gastos_mes": {
      const st = estadoDe(p, "meses");
      const gasto = item.id === "gastos_mes";
      const value = gasto ? spend : income;
      const c = datos.corte;
      // Solo cuando ya están las dos cifras, para no comparar contra cero mientras cargan
      const cmp = c && !st ? comparacion(value, gasto ? c.spend : c.income, c.dia, c.mes) : null;
      // En los gastos, subir es lo malo
      const good = cmp ? (gasto ? cmp.dir < 0 : cmp.dir > 0) : false;
      return (
        <StatCard
          as="section"
          item={{
            label: gasto ? "Gastos y costos del mes" : "Ingresos del mes",
            value: st === "cargando" ? "…" : st ? "—" : money(value),
            icon: gasto ? "down" : "up",
            tone: gasto ? "coral" : "mint",
            hint: cmp?.text,
            trend: cmp && cmp.dir !== 0 ? (good ? "good" : "bad") : undefined,
            trendIcon: cmp && cmp.dir !== 0 ? (cmp.dir > 0 ? "up" : "down") : undefined,
          }}
        />
      );
    }

    case "utilidad_mes": {
      const st = estadoDe(p, "meses");
      return (
        <StatCard
          as="section"
          item={{
            label: "Utilidad del mes",
            value: st === "cargando" ? "…" : st ? "—" : money(income - spend),
            icon: "money",
            tone: "lav",
            hint: !st && income > 0 ? `Margen ${Math.round(((income - spend) / income) * 100)} %` : undefined,
          }}
        />
      );
    }

    case "ingresos_gastos": {
      const n = item.meses ?? 6;
      const st = estadoDe(p, "meses");
      const chart = (datos.meses ?? []).slice(-n).map((m) => ({ label: mesCorto(m.month), values: [m.income, m.expenses + m.costs] }));
      return (
        <ChartCard
          title="Ingresos y gastos"
          subtitle={`Por mes, últimos ${n} meses. Solo asientos contabilizados.`}
          actions={<MesesToggle value={n} onChange={p.onMeses} />}
          table={{ columns: ["Mes", "Ingresos", "Gastos y costos"], rows: chart.map((d) => [d.label, money(d.values[0]), money(d.values[1])]) }}
        >
          {st ? (
            <p className="sc-chart-empty">{st === "cargando" ? "Cargando…" : `No se pudo cargar: ${st}`}</p>
          ) : chart.every((d) => d.values[0] === 0 && d.values[1] === 0) ? (
            <p className="sc-chart-empty">Aparecerá cuando registres ingresos o gastos.</p>
          ) : (
            <GroupedColumns fill data={chart} series={["Ingresos", "Gastos y costos"]} colors={INCOME_EXPENSE} format={money} axisFormat={compactMoney} />
          )}
        </ChartCard>
      );
    }

    case "flujo_caja": {
      const n = item.meses ?? 6;
      const st = estadoDe(p, "flujo");
      const chart = (datos.flujo ?? []).slice(-n).map((m) => ({ label: mesCorto(m.month), values: [m.inflow, m.outflow] }));
      return (
        <ChartCard
          title="Flujo de caja"
          subtitle={`Entradas y salidas de caja y bancos por mes, últimos ${n} meses. Sin traslados entre tus cuentas.`}
          actions={<MesesToggle value={n} onChange={p.onMeses} />}
          table={{
            columns: ["Mes", "Entradas", "Salidas", "Neto"],
            rows: chart.map((d) => [d.label, money(d.values[0]), money(d.values[1]), money(d.values[0] - d.values[1])]),
          }}
        >
          {st ? (
            <p className="sc-chart-empty">{st === "cargando" ? "Cargando…" : `No se pudo cargar: ${st}`}</p>
          ) : chart.every((d) => d.values[0] === 0 && d.values[1] === 0) ? (
            <p className="sc-chart-empty">Aparecerá cuando registres entradas o salidas de plata.</p>
          ) : (
            <GroupedColumns fill data={chart} series={["Entradas", "Salidas"]} colors={INCOME_EXPENSE} format={money} axisFormat={compactMoney} />
          )}
        </ChartCard>
      );
    }

    case "vencimientos": {
      const st = estadoDe(p, "vencimientos");
      const v = datos.vencimientos;
      if (!st && v && v.sinPerfil && v.eventos.length === 0) {
        return (
          <Tarjeta title="Próximos vencimientos" link={{ href: `${base}/perfil-tributario`, label: "Completar" }}>
            <p className="sc-tablero-msg">Completa el perfil tributario y aquí verás qué declaras y cuándo vence, según tu NIT.</p>
          </Tarjeta>
        );
      }
      return (
        <EventsCard
          title="Próximos vencimientos"
          events={v?.eventos ?? []}
          max={cuantos(item)}
          empty={st === "cargando" ? "Cargando…" : st ? `No se pudo cargar: ${st}` : "No tienes vencimientos próximos."}
        />
      );
    }

    case "pendientes": {
      const st = estadoDe(p, "pendientes");
      return (
        <EventsCard
          title="Pendientes"
          events={datos.pendientes ?? []}
          max={cuantos(item)}
          empty={st === "cargando" ? "Cargando…" : st ? `No se pudo cargar: ${st}` : "Todo al día."}
        />
      );
    }

    case "cartera": {
      const st = estadoDe(p, "cartera");
      const c = datos.cartera;
      return (
        <Tarjeta
          title="Cartera por edades"
          sub={c ? (c.total > 0 ? `${money(c.total)} por cobrar en ${c.facturas} factura(s)` : "Al día de hoy") : "Al día de hoy"}
          link={{ href: `${base}/ventas/cartera`, label: "Ver cartera" }}
          estado={st}
        >
          {c && c.total === 0 ? (
            <p className="sc-tablero-msg">No tienes facturas por cobrar.</p>
          ) : (
            c && <RankedBars keepOrder data={AGING_SHORT.map((label, i) => ({ label, value: c.buckets[i] }))} colors={AGING_RAMP} format={money} />
          )}
        </Tarjeta>
      );
    }

    case "por_pagar": {
      const st = estadoDe(p, "por_pagar");
      const d = datos.por_pagar;
      return (
        <Tarjeta
          title="Cuentas por pagar"
          sub={d ? (d.total > 0 ? `${money(d.total)} en ${d.cuantas} factura(s)${d.vencido > 0 ? ` · ${money(d.vencido)} vencido` : ""}` : "Estás al día con tus proveedores") : undefined}
          link={{ href: `${base}/compras/facturas`, label: "Ver" }}
          estado={st}
        >
          {d && d.filas.length > 0 && (
            <ul className="sc-tlist">
              {d.filas.map((f) => {
                const v = venceTexto(f.due, ctx.today);
                return (
                  <li key={f.key}>
                    <span className="sc-tlist-main">
                      <strong>{f.proveedor}</strong>
                      <small>
                        {f.numero} · <span data-tone={v.late ? "warn" : undefined}>{v.text}</span>
                      </small>
                    </span>
                    <span className="sc-tlist-value">{money(f.open)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {d && d.cuantas > d.filas.length && <p className="sc-tlist-more">Y {d.cuantas - d.filas.length} más</p>}
        </Tarjeta>
      );
    }

    case "saldos": {
      const st = estadoDe(p, "tesoreria");
      const cuentas = datos.tesoreria ?? [];
      return (
        <Tarjeta title="Saldos por cuenta" sub="Al día de hoy" link={{ href: `${base}/treasury`, label: "Ver" }} estado={st}>
          {cuentas.length === 0 ? (
            <p className="sc-tablero-msg">Aún no tienes cuentas de tesorería.</p>
          ) : (
            <ul className="sc-tlist">
              {cuentas.map((a) => (
                <li key={a.id}>
                  <span className="sc-tlist-main">
                    <strong title={a.name}>{a.name}</strong>
                    <small>{KIND[a.kind] ?? a.kind}</small>
                  </span>
                  <span className="sc-tlist-value" data-tone={a.balance < 0 ? "warn" : undefined}>
                    {money(a.balance)}
                  </span>
                </li>
              ))}
              <li className="sc-tlist-total">
                <span className="sc-tlist-main">
                  <strong>Total</strong>
                </span>
                <span className="sc-tlist-value">{money(sum(cuentas.map((c) => c.balance)))}</span>
              </li>
            </ul>
          )}
        </Tarjeta>
      );
    }

    case "rent_productos": {
      const st = estadoDe(p, "productos");
      const rows = datos.productos ?? [];
      return (
        <Tarjeta title="Rentabilidad por producto" sub={`Los que más vendes en ${year}`} link={{ href: `${base}/rentabilidad/productos`, label: "Ver" }} estado={st}>
          {rows.length === 0 ? (
            <p className="sc-tablero-msg">Aparecerá cuando contabilices facturas de venta.</p>
          ) : (
            <ul className="sc-tlist">
              {rows.map((r) => (
                <li key={r.id}>
                  <span className="sc-tlist-main">
                    <strong>{r.name}</strong>
                    <small>Vendido {money(r.sales)}</small>
                  </span>
                  <span className="sc-tlist-value" aria-label={`Margen de ${r.name}`}>
                    <MarginBar value={r.margin === null ? null : r.margin * 100} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      );
    }

    case "clientes": {
      const st = estadoDe(p, "clientes");
      const rows = datos.clientes ?? [];
      return (
        <Tarjeta title="Mejores clientes" sub={`Lo que más te compran en ${year}`} link={{ href: `${base}/ventas`, label: "Ver ventas" }} estado={st}>
          {rows.length === 0 ? (
            <p className="sc-tablero-msg">Aparecerá cuando contabilices facturas de venta.</p>
          ) : (
            <RankedBars data={rows.map((r) => ({ label: r.name, value: r.sales }))} format={money} />
          )}
        </Tarjeta>
      );
    }

    case "nomina": {
      const st = estadoDe(p, "nomina");
      const n = datos.nomina;
      return (
        <Tarjeta title="Nómina del mes" sub={n?.mes} link={n ? { href: n.href, label: !n.status && n.activos > 0 ? "Liquidar" : "Ver" } : undefined} estado={st}>
          {n &&
            (n.status ? (
              <div className="sc-tfigure">
                <span className="sc-tfigure-label">Costo total</span>
                <strong className="sc-tfigure-value">{money(n.cost)}</strong>
                <span className="sc-tfigure-sub">
                  <span className="sc-tag" data-status={RUN[n.status].tag}>
                    {RUN[n.status].label}
                  </span>
                  Neto {money(n.net)} · {n.employees} empleado(s)
                </span>
              </div>
            ) : (
              <p className="sc-tablero-msg">{n.activos > 0 ? `Aún no liquidas la nómina de este mes. Tienes ${n.activos} empleado(s) activo(s).` : "No tienes empleados activos."}</p>
            ))}
        </Tarjeta>
      );
    }

    case "inventario_bajo": {
      const st = estadoDe(p, "inventario");
      const rows = datos.inventario ?? [];
      return (
        <Tarjeta
          title="Inventario bajo el mínimo"
          sub={rows.length > 0 ? `${rows.length} producto(s) por reponer` : undefined}
          link={{ href: `${base}/inventario`, label: "Ver" }}
          estado={st}
        >
          {rows.length === 0 ? (
            <p className="sc-tablero-msg">Todo está por encima del mínimo.</p>
          ) : (
            <>
              <ul className="sc-tlist">
                {rows.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <span className="sc-tlist-main">
                      <strong>{r.name}</strong>
                      <small>Mínimo {r.min.toLocaleString("es-CO")}</small>
                    </span>
                    <span className="sc-tlist-value" data-tone={r.qty <= 0 ? "warn" : undefined}>
                      Quedan {r.qty.toLocaleString("es-CO")}
                    </span>
                  </li>
                ))}
              </ul>
              {rows.length > 5 && <p className="sc-tlist-more">Y {rows.length - 5} más</p>}
            </>
          )}
        </Tarjeta>
      );
    }

    case "impuestos": {
      const st = estadoDe(p, "impuestos");
      const rows = datos.impuestos ?? [];
      return (
        <Tarjeta title="Impuestos por pagar" sub="Lo que va de los periodos en curso" link={{ href: `${base}/impuestos`, label: "Ver" }} estado={st}>
          <ul className="sc-tlist">
            {rows.map((r) => (
              <li key={r.key}>
                <span className="sc-tlist-main">
                  <strong>{r.label}</strong>
                  <small>{r.amount < 0 ? "Saldo a tu favor" : r.detail}</small>
                </span>
                <span className="sc-tlist-value" data-tone={r.amount < 0 ? "good" : undefined}>
                  {money(Math.abs(r.amount))}
                </span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      );
    }

    case "indicadores":
      return <IndicatorsCard items={p.indicadores} />;

    case "gastos_tipo": {
      const st = estadoDe(p, "gastos");
      const rows = datos.gastos ?? [];
      return (
        <Tarjeta
          title="Gastos por tipo"
          sub={rows.length > 0 ? `${money(sum(rows.map((r) => r.amount)))} en lo que va de ${year}` : `En lo que va de ${year}`}
          link={{ href: `${base}/estados`, label: "Ver" }}
          estado={st}
        >
          {rows.length === 0 ? (
            <p className="sc-tablero-msg">Aparecerá cuando registres gastos.</p>
          ) : (
            <RankedBars keepOrder data={rows.map((r) => ({ label: r.label, value: r.amount }))} format={money} />
          )}
        </Tarjeta>
      );
    }

    default:
      return null;
  }
}
