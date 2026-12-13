"use client";

// Gráficas del panel en SVG/HTML, sin librerías. Siguen las reglas de visualización:
// marcas delgadas, rejilla tenue y sólida, detalle al pasar el cursor (o con el teclado)
// y una vista de tabla equivalente en cada tarjeta.
// Colores validados para daltonismo y contraste: índigo y menta (facturado y cobrado), índigo y
// coral (ingresos y gastos) y, para las edades de cartera, un coral que se oscurece con la mora.
import { useEffect, useRef, useState } from "react";

export const SERIES = ["#465bff", "#0fa383"];
export const INCOME_EXPENSE = ["#465bff", "#e0565f"];
export const AGING_RAMP = ["#465bff", "#f3a0a5", "#ec7b82", "#e0565f", "#c23b43"];
const GRID = "#eef1f6";
const AXIS = "#5b6478";

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// Alto disponible para la gráfica cuando llena su tarjeta (tableros del Inicio en filas parejas)
function useHeight<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const ro = new ResizeObserver((entries) => setHeight(Math.floor(entries[0].contentRect.height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [on]);
  return [ref, height] as const;
}

// Escala "bonita" de 0 a un tope redondo, con 4 divisiones
function niceScale(max: number) {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const res = raw / mag;
  const step = (res <= 1 ? 1 : res <= 2 ? 2 : res <= 2.5 ? 2.5 : res <= 5 ? 5 : 10) * mag;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

// Tarjeta con título y botón para ver los mismos datos como tabla
export function ChartCard({
  title,
  subtitle,
  table,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  table: { columns: string[]; rows: string[][] };
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="sc-panel-card">
      <header className="sc-panel-card-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="sc-chart-actions">
          {actions}
          <button type="button" className="sc-link-btn" onClick={() => setAsTable((v) => !v)}>
            {asTable ? "Ver gráfica" : "Ver tabla"}
          </button>
        </div>
      </header>
      {asTable ? (
        <table className="sc-entry-table w-full text-sm">
          <thead>
            <tr>
              {table.columns.map((c, i) => (
                <th key={c} className={i === 0 ? "text-left" : "text-right"}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td key={i} className={i === 0 ? "" : "text-right"}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        children
      )}
    </section>
  );
}

const H = 220;
const M = { top: 22, right: 18, bottom: 28, left: 72 };

// Línea con área suave: una sola serie a lo largo del tiempo
export function LineAreaChart({
  data,
  format,
  axisFormat,
  name,
}: {
  data: { label: string; value: number }[];
  format: (n: number) => string;
  axisFormat: (n: number) => string;
  name: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = data.length;
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const { top, ticks } = niceScale(Math.max(0, ...data.map((d) => d.value)));
  const x = (i: number) => M.left + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => M.top + plotH - (Math.max(0, v) / top) * plotH;
  const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(d.value)}`).join(" ");
  const area = n > 0 ? `${line} L${x(n - 1)},${M.top + plotH} L${x(0)},${M.top + plotH} Z` : "";

  function pick(clientX: number, rect: DOMRect) {
    if (n === 0) return;
    const px = clientX - rect.left;
    const i = n <= 1 ? 0 : Math.round(((px - M.left) / plotW) * (n - 1));
    setActive(Math.min(n - 1, Math.max(0, i)));
  }

  return (
    <div ref={ref} className="sc-chart">
      {width > 0 && (
        <svg
          width={width}
          height={H}
          role="img"
          aria-label={`${name}: ${data.map((d) => `${d.label} ${format(d.value)}`).join(", ")}`}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(n - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? n - 1) - 1));
            if (e.key === "ArrowRight") setActive((a) => Math.min(n - 1, (a ?? 0) + 1));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} strokeDasharray={t === 0 ? undefined : "3 5"} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS}>
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => (
            <text key={d.label} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill={AXIS}>
              {d.label}
            </text>
          ))}
          <path d={area} fill={SERIES[0]} fillOpacity={0.1} />
          <path d={line} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={M.top} y2={M.top + plotH} stroke="#c5cde0" strokeWidth={1} />
          )}
          {data.map((d, i) => (
            <circle key={d.label} cx={x(i)} cy={y(d.value)} r={active === i ? 5 : 4} fill={SERIES[0]} stroke="#ffffff" strokeWidth={2} />
          ))}
          {n > 0 && active === null && (
            <text x={x(n - 1)} y={y(data[n - 1].value) - 12} textAnchor="end" fontSize={12} fontWeight={600} fill="#14203f">
              {format(data[n - 1].value)}
            </text>
          )}
        </svg>
      )}
      {active !== null && width > 0 && (
        <div
          className="sc-tooltip"
          style={{
            left: Math.min(Math.max(x(active), 80), width - 80),
            top: Math.max(0, y(data[active].value) - 58),
          }}
        >
          <strong>{format(data[active].value)}</strong>
          <span>{data[active].label}</span>
        </div>
      )}
    </div>
  );
}

// Columnas agrupadas: dos series por mes, con leyenda. Con fill, la gráfica crece hasta el alto de su tarjeta.
// Si los meses no caben, se rotula uno sí y uno no (siempre el último); el detalle sale al pasar el cursor.
export function GroupedColumns({
  data,
  series,
  colors = SERIES,
  format,
  axisFormat,
  fill = false,
}: {
  data: { label: string; values: number[] }[];
  series: string[];
  colors?: string[];
  format: (n: number) => string;
  axisFormat: (n: number) => string;
  fill?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [plotRef, room] = useHeight<HTMLDivElement>(fill);
  const [active, setActive] = useState<number | null>(null);
  const height = fill ? Math.max(H, Math.min(room, 420)) : H;
  const n = data.length;
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = height - M.top - M.bottom;
  const { top, ticks } = niceScale(Math.max(0, ...data.flatMap((d) => d.values)));
  const band = n > 0 ? plotW / n : 0;
  const barW = Math.max(4, Math.min(24, (band - 16) / series.length - 2));
  const groupW = series.length * barW + (series.length - 1) * 2;
  const y = (v: number) => M.top + plotH - (Math.max(0, v) / top) * plotH;

  // Columna con extremo de datos redondeado (4 px) y base recta
  const column = (x0: number, v: number) => {
    const y0 = y(v);
    const h = M.top + plotH - y0;
    if (h <= 0) return "";
    const r = Math.min(6, barW / 2, h);
    return `M${x0},${y0 + h} L${x0},${y0 + r} Q${x0},${y0} ${x0 + r},${y0} L${x0 + barW - r},${y0} Q${x0 + barW},${y0} ${x0 + barW},${y0 + r} L${x0 + barW},${y0 + h} Z`;
  };

  return (
    <div ref={ref} className="sc-chart" data-fill={fill || undefined}>
      <div className="sc-legend">
        {series.map((s, i) => (
          <span key={s}>
            <i style={{ background: colors[i] }} />
            {s}
          </span>
        ))}
      </div>
      <div ref={plotRef} className="sc-chart-plot">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={data.map((d) => `${d.label}: ${series.map((s, i) => `${s} ${format(d.values[i])}`).join(", ")}`).join("; ")}
            tabIndex={0}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(n - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? n - 1) - 1));
              if (e.key === "ArrowRight") setActive((a) => Math.min(n - 1, (a ?? 0) + 1));
            }}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} strokeDasharray={t === 0 ? undefined : "3 5"} />
                <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS}>
                  {axisFormat(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const gx = M.left + i * band + (band - groupW) / 2;
              return (
                <g key={d.label} opacity={active === null || active === i ? 1 : 0.55}>
                  {d.values.map((v, s) => (
                    <path key={s} d={column(gx + s * (barW + 2), v)} fill={colors[s]} />
                  ))}
                  {(band >= 46 || (n - 1 - i) % 2 === 0) && (
                    <text x={M.left + i * band + band / 2} y={height - 8} textAnchor="middle" fontSize={11} fill={AXIS}>
                      {d.label}
                    </text>
                  )}
                  <rect
                    x={M.left + i * band}
                    y={M.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onPointerEnter={() => setActive(i)}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {active !== null && width > 0 && (
        <div
          className="sc-tooltip"
          style={{ left: Math.min(Math.max(M.left + active * band + band / 2, 90), width - 90), top: 24 }}
        >
          <span>{data[active].label}</span>
          {series.map((s, i) => (
            <span key={s} className="sc-tooltip-row">
              <i style={{ background: colors[i] }} />
              <strong>{format(data[active].values[i])}</strong> {s}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Barras horizontales ordenadas de mayor a menor (partes de un total)
export function RankedBars({
  data,
  format,
  keepOrder = false,
  colors,
}: {
  data: { label: string; value: number }[];
  format: (n: number) => string;
  keepOrder?: boolean; // true: respeta el orden recibido (p. ej. edades de cartera) y muestra los ceros
  colors?: string[]; // un color por fila, en el orden recibido (solo con keepOrder)
}) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const max = Math.max(1, ...data.map((d) => d.value));
  const rows = keepOrder ? data : [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  return (
    <ul className="sc-ranked" aria-label="Partes del total">
      {rows.map((d, k) => (
        <li key={d.label} title={`${d.label}: ${format(d.value)} (${total ? Math.round((d.value / total) * 100) : 0} % del total)`}>
          <span className="sc-ranked-label">{d.label}</span>
          <span className="sc-ranked-track">
            <span className="sc-ranked-bar" style={{ width: `${(d.value / max) * 100}%`, background: (keepOrder && colors?.[k]) || SERIES[0] }} />
            <span className="sc-ranked-value">{format(d.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
