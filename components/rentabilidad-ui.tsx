"use client";

// Piezas de Rentabilidad: selector de periodo, utilidad neta por mes (barras con el margen encima y el mes en
// curso con rayas), «de cada $ 100», barra de margen, línea de cada empresa, punto de equilibrio y avisos.
// Colores: índigo para lo que se gana, coral para pérdidas y costos, menta para lo que queda.
import { useId, useState } from "react";
import { Icon } from "@/components/icons";
import { useWidth } from "@/components/charts";
import { money } from "@/lib/format";
import { PERIODS, millions, monthLong, monthShort, pct, per100, pl, type HundredRow, type Insight, type MonthRow, type PeriodKey } from "@/lib/rentabilidad";

const INDIGO = "#465bff";
const CORAL = "#e0565f";
const GRID = "#eef1f6";
const AXIS = "#5b6478";
const INK = "#14203f";

export function PeriodPicker({ value, onChange, only }: { value: PeriodKey; onChange: (k: PeriodKey) => void; only?: PeriodKey[] }) {
  return (
    <div className="sc-seg sc-seg-wrap" role="group" aria-label="Periodo">
      {PERIODS.filter((p) => !only || only.includes(p.key)).map((p) => (
        <button key={p.key} type="button" aria-pressed={value === p.key} onClick={() => onChange(p.key)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

// Escala con negativos: de un mínimo a un máximo redondos, con 3 a 5 divisiones
function niceRange(lo: number, hi: number) {
  if (lo === 0 && hi === 0) return { min: 0, max: 1, ticks: [0] };
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const res = raw / mag;
  const step = (res <= 1 ? 1 : res <= 2 ? 2 : res <= 2.5 ? 2.5 : res <= 5 ? 5 : 10) * mag;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v));
  return { min, max, ticks };
}

const H = 270;
const M = { top: 28, right: 10, bottom: 40, left: 62 };

/** Utilidad neta de cada mes: barra índigo si ganó, coral si perdió; el mes en curso con rayas. */
export function ProfitColumns({ months, openMonth }: { months: MonthRow[]; openMonth: string | null }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const hatch = `encurso-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const data = months.map((m) => ({ month: m.month, p: pl([m]) }));
  const n = data.length;
  const vals = data.map((d) => d.p.net);
  const { min, max, ticks } = niceRange(Math.min(0, ...vals), Math.max(0, ...vals));
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const y = (v: number) => M.top + ((max - v) / (max - min || 1)) * plotH;
  const band = n ? plotW / n : 0;
  const bw = Math.max(6, Math.min(44, band * 0.52));
  const base = y(0);
  const showMargins = band >= 46;
  const everyLabel = band >= 30 ? 1 : 2;

  function bar(i: number) {
    const v = vals[i];
    const x0 = M.left + i * band + (band - bw) / 2;
    if (v >= 0) {
      const top = Math.min(y(v), base - 3);
      const r = Math.min(4, (base - top) / 2, bw / 2);
      return { d: `M${x0},${base} L${x0},${top + r} Q${x0},${top} ${x0 + r},${top} L${x0 + bw - r},${top} Q${x0 + bw},${top} ${x0 + bw},${top + r} L${x0 + bw},${base} Z`, labelY: top - 8 };
    }
    const bot = Math.max(y(v), base + 3);
    const r = Math.min(4, (bot - base) / 2, bw / 2);
    return { d: `M${x0},${base} L${x0},${bot - r} Q${x0},${bot} ${x0 + r},${bot} L${x0 + bw - r},${bot} Q${x0 + bw},${bot} ${x0 + bw},${bot - r} L${x0 + bw},${base} Z`, labelY: bot + 15 };
  }

  function pick(clientX: number, rect: DOMRect) {
    if (n === 0 || band === 0) return;
    const i = Math.floor((clientX - rect.left - M.left) / band);
    setActive(Math.min(n - 1, Math.max(0, i)));
  }

  const label = data.map((d) => `${monthLong(d.month)}: ${money(d.p.net)} (${pct(d.p.netMargin)})`).join("; ");
  return (
    <div ref={ref} className="sc-chart">
      {width > 0 && (
        <svg
          width={width}
          height={H}
          role="img"
          aria-label={`Utilidad neta por mes. ${label}`}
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
          <defs>
            <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#dfe3ff" />
              <line x1="0" y1="0" x2="0" y2="6" stroke={INDIGO} strokeWidth="2.4" />
            </pattern>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#c9d0df" : GRID} strokeWidth={1} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS}>
                {t === 0 ? "$ 0" : millions(t, Math.abs(t) < 1e6 ? 1 : 0)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const b = bar(i);
            const open = d.month === openMonth;
            const cx = M.left + i * band + band / 2;
            return (
              <g key={d.month} opacity={active === null || active === i ? 1 : 0.55}>
                <path d={b.d} fill={open ? `url(#${hatch})` : vals[i] >= 0 ? INDIGO : CORAL} stroke={open ? INDIGO : undefined} strokeWidth={open ? 1.2 : undefined} />
                {showMargins && d.p.netMargin !== null && (
                  <text x={cx} y={b.labelY} textAnchor="middle" fontSize={11} fontWeight={600} fill={INK}>
                    {pct(d.p.netMargin)}
                  </text>
                )}
                {i % everyLabel === 0 && (
                  <text x={cx} y={H - 22} textAnchor="middle" fontSize={11} fill={AXIS}>
                    {monthShort(d.month)}
                  </text>
                )}
                {open && (
                  <text x={cx} y={H - 8} textAnchor="middle" fontSize={10} fill={AXIS}>
                    en curso
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {active !== null && width > 0 && data[active] && (
        <div className="sc-tooltip" style={{ left: Math.min(Math.max(M.left + active * band + band / 2, 90), width - 90), top: 0 }}>
          <strong>
            {monthLong(data[active].month)} {data[active].month.slice(0, 4)}
            {data[active].month === openMonth ? " · en curso" : ""}
          </strong>
          <span>Utilidad neta {money(data[active].p.net)}</span>
          <span>Margen neto {pct(data[active].p.netMargin)}</span>
          <span>Ventas {money(data[active].p.sales)}</span>
        </div>
      )}
    </div>
  );
}

/** De cada $ 100 que vendes: cuánto se lleva cada cosa y cuánto queda. */
export function HundredBars({ rows, compact = false }: { rows: HundredRow[]; compact?: boolean }) {
  return (
    <ul className="sc-hundred" aria-label="De cada 100 pesos que vendes">
      {rows.map((r) => {
        const strong = r.key === "ventas" || r.key === "neta";
        const sign = r.key === "ventas" || r.key === "neta" ? (r.value < 0 ? "−" : "") : r.value > 0 ? "+" : r.value < 0 ? "−" : "";
        return (
          <li key={r.key} data-strong={strong ? "" : undefined}>
            <span>{compact ? r.short : r.label}</span>
            <span className="sc-hundred-track">
              {r.tone !== "none" && r.end > r.start && <i data-tone={r.tone} style={{ left: `${r.start}%`, width: `${Math.max(0.8, r.end - r.start)}%` }} />}
            </span>
            <span className="sc-hundred-value">
              {r.tone === "none" ? <span className="sc-muted">Sin provisión</span> : r.key === "ventas" ? "$ 100" : `${sign}${per100(r.value)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Margen con una barra corta (escala de 0 a 50 %). */
export function MarginBar({ value, max = 50 }: { value: number | null; max?: number }) {
  if (value === null) return <span className="sc-muted">—</span>;
  const w = Math.max(2, Math.min(100, (Math.max(0, value) / max) * 100));
  return (
    <span className="sc-mbar">
      {value >= 0 && (
        <span className="sc-mbar-track" aria-hidden="true">
          <i style={{ width: `${w}%` }} />
        </span>
      )}
      <span className={value < 0 ? "sc-neg" : undefined}>{pct(value)}</span>
    </span>
  );
}

/** Utilidad neta mes a mes de una empresa (índigo si el periodo deja utilidad, coral si pierde). */
export function Sparkline({ values, label, w = 112, h = 34 }: { values: number[]; label: string; w?: number; h?: number }) {
  if (values.length < 2) return <span className="sc-muted">—</span>;
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const xs = values.map((_, i) => 4 + (i * (w - 8)) / (values.length - 1));
  const ys = values.map((v) => 3 + ((hi - v) / span) * (h - 6));
  const zero = 3 + (hi / span) * (h - 6);
  const col = values.reduce((a, b) => a + b, 0) >= 0 ? INDIGO : CORAL;
  const last = values.length - 1;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <line x1="0" x2={w} y1={zero} y2={zero} stroke="#d5dbe8" strokeDasharray="3 3" />
      <polyline points={xs.map((x, i) => `${x},${ys[i]}`).join(" ")} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xs[last]} cy={ys[last]} r="3.5" fill="#fff" stroke={col} strokeWidth="2" />
    </svg>
  );
}

/** Punto de equilibrio: lo que vende en promedio frente a lo que necesita vender. */
export function BreakEvenMeter({ monthly, average }: { monthly: number; average: number }) {
  const max = Math.max(monthly, average) * 1.18 || 1;
  const a = (average / max) * 100;
  const b = (monthly / max) * 100;
  return (
    <div className="sc-meter">
      <span className="sc-meter-mark-label" style={{ left: `${b}%` }}>
        Equilibrio {millions(monthly)}
      </span>
      <div className="sc-meter-track">
        <i style={{ width: `${a}%` }} data-tone={average >= monthly ? "ok" : "bad"} />
      </div>
      <span className="sc-meter-mark" style={{ left: `${b}%` }} aria-hidden="true" />
      <div className="sc-meter-foot">
        <span>$ 0</span>
        <span>
          Vendes en promedio <strong>{millions(average)}</strong> al mes
        </span>
      </div>
    </div>
  );
}

export function InsightList({ items }: { items: Insight[] }) {
  return (
    <ul className="sc-insights">
      {items.map((i) => (
        <li key={i.key}>
          <span className="sc-insight-icon" data-tone={i.tone} aria-hidden="true">
            <Icon name={i.icon} size={16} />
          </span>
          <span>
            <strong>{i.title}</strong>
            <small>{i.detail}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}
