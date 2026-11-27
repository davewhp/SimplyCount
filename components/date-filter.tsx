"use client";

// Filtro de fechas de las pantallas: atajos (este mes, mes anterior, este año…), periodo con flechas (mes,
// bimestre, trimestre, cuatrimestre, semestre, año) y rango personalizado; o fecha de corte en cartera y
// conciliación. Lo elegido queda en la dirección (el enlace lleva el filtro) y se recuerda para cada pantalla.
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/components/icons";
import {
  FILTER_PARAMS,
  capToToday,
  PERIOD_TYPES,
  PRESET_LABEL,
  isIsoDate,
  parseSelection,
  periodEnd,
  periodLabel,
  periodStart,
  rangeLabel,
  resolve,
  selectionParams,
  shiftPeriod,
  type PeriodType,
  type PresetKey,
  type Range,
  type Selection,
} from "@/lib/periodos";

export type FilterMode = "rango" | "corte";

const CHANGED = "sc-filtro";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGED, cb);
  };
}
function readStore(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeUrl(pathname: string, params: Record<string, string>) {
  const qs = new URLSearchParams(window.location.search);
  FILTER_PARAMS.forEach((k) => qs.delete(k));
  Object.entries(params).forEach(([k, v]) => qs.set(k, v));
  const s = qs.toString();
  window.history.replaceState(null, "", s ? `${pathname}?${s}` : pathname);
}

/** Lo elegido en el filtro de una pantalla: viene de la dirección, si no de lo que se recordó, si no el valor de siempre. */
export function useDateFilter({
  screen,
  companyId,
  today,
  defaultValue,
  mode = "rango",
  capToday = false,
}: {
  screen: string;
  companyId: string;
  today: string;
  defaultValue: Selection;
  mode?: FilterMode;
  /** Informes y saldos: lo que pasa de hoy (o no tiene fin) termina hoy. */
  capToday?: boolean;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const key = `sc-filtro:${companyId}:${screen}`;
  const stored = useSyncExternalStore(subscribe, () => readStore(key), () => null);
  const urlKey = params.toString();
  const fromUrl = useMemo(() => parseSelection(new URLSearchParams(urlKey)), [urlKey]);
  const fromStore = useMemo(() => (stored ? parseSelection(new URLSearchParams(stored)) : null), [stored]);
  const selection = fromUrl ?? fromStore ?? defaultValue;
  const raw = resolve(selection, today);
  const range: Range = capToday ? capToToday(raw, today) : raw;

  // Si la dirección no trae el filtro pero hay uno recordado, se escribe en la dirección: el enlace lleva lo que se ve
  useEffect(() => {
    if (!fromUrl && fromStore) writeUrl(pathname, selectionParams(fromStore, mode));
  }, [fromUrl, fromStore, pathname, mode]);

  function setSelection(next: Selection) {
    const p = selectionParams(next, mode);
    try {
      window.localStorage.setItem(key, new URLSearchParams(p).toString());
    } catch {
      // Sin almacenamiento (modo privado): queda solo en la dirección
    }
    window.dispatchEvent(new Event(CHANGED));
    writeUrl(pathname, p);
  }

  return { selection, range, setSelection };
}

const DEFAULT_PRESETS: Record<FilterMode, PresetKey[]> = {
  rango: ["mes", "mes-anterior", "anio"],
  corte: ["hoy", "fin-mes-anterior", "fin-anio-anterior"],
};
const MORE_PRESETS: Record<FilterMode, PresetKey[]> = {
  rango: ["todo", "hoy", "semana", "mes", "mes-anterior", "trimestre", "anio", "anio-anterior", "ultimos-3-meses", "ultimos-12-meses"],
  corte: ["hoy", "fin-mes-anterior", "fin-trimestre-anterior", "fin-anio-anterior"],
};

export type DateFilterProps = {
  value: Selection;
  onChange: (s: Selection) => void;
  today: string;
  mode?: FilterMode;
  presets?: PresetKey[];
  periodTypes?: PeriodType[];
  summary?: React.ReactNode;
  label?: string;
  /** El rango que de verdad usa la pantalla (por ejemplo, con tope en hoy), para escribirlo a la derecha. */
  range?: Range;
  /** Si se puede ver «Todo» (sin límite de fechas). */
  allowAll?: boolean;
};

/** Barra del filtro: atajos, «Por periodo», «Personalizado» y el rango elegido escrito a la derecha. */
export default function DateFilter({
  value,
  onChange,
  today,
  mode = "rango",
  presets,
  periodTypes,
  summary,
  label = "Fechas",
  range: shownRange,
  allowAll = true,
}: DateFilterProps) {
  const [open, setOpen] = useState(false);
  const range = shownRange ?? resolve(value, today);
  const quick = presets ?? DEFAULT_PRESETS[mode];
  const types = PERIOD_TYPES.filter((p) => !periodTypes || periodTypes.includes(p.key));
  // Fecha de referencia para pasar a «Por periodo»: el final de lo que se ve, sin pasar de hoy
  const anchor = !range.to || range.to > today ? today : range.to;
  const firstType = types[0]?.key ?? "mes";

  const toPeriod = (type: PeriodType, at = anchor) => onChange({ kind: "periodo", type, start: periodStart(type, at) });
  const cutoff = mode === "corte" ? range.to ?? today : null;

  return (
    <div className="sc-datebar sc-noprint" role="group" aria-label={label}>
      <div className="sc-seg sc-seg-wrap" role="group" aria-label="Atajos de fecha">
        {quick.map((k) => (
          <button key={k} type="button" aria-pressed={value.kind === "preset" && value.key === k} onClick={() => onChange({ kind: "preset", key: k })}>
            {PRESET_LABEL[k]}
          </button>
        ))}
        <button type="button" aria-pressed={value.kind === "periodo"} onClick={() => (value.kind === "periodo" ? undefined : toPeriod(firstType))}>
          Por periodo
        </button>
        <button type="button" aria-pressed={value.kind === "rango"} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {mode === "corte" ? "Otra fecha" : "Personalizado"}
        </button>
      </div>

      {value.kind === "periodo" && (
        <div className="sc-period-nav">
          <select
            className="sc-input"
            value={value.type}
            aria-label="Tipo de periodo"
            onChange={(e) => {
              const end = periodEnd(value.type, value.start);
              toPeriod(e.target.value as PeriodType, end > today ? today : end);
            }}
          >
            {types.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <button type="button" className="sc-icon-btn" aria-label="Periodo anterior" onClick={() => onChange({ ...value, start: shiftPeriod(value.type, value.start, -1) })}>
            <Icon name="chev-left" size={18} />
          </button>
          <strong aria-live="polite">{periodLabel(value.type, value.start)}</strong>
          <button type="button" className="sc-icon-btn" aria-label="Periodo siguiente" onClick={() => onChange({ ...value, start: shiftPeriod(value.type, value.start, 1) })}>
            <Icon name="chev-right" size={18} />
          </button>
        </div>
      )}

      <span className="sc-range-pill">
        <Icon name="calendar" size={15} />
        {cutoff ? `Con corte al ${rangeLabel({ from: cutoff, to: cutoff })}` : rangeLabel(range)}
        {summary ? <span className="sc-range-sum"> · {summary}</span> : null}
      </span>

      {open && (
        <RangePopover
          mode={mode}
          range={range}
          today={today}
          types={types.map((t) => t.key)}
          presets={MORE_PRESETS[mode].filter((k) => !quick.includes(k) && (allowAll || k !== "todo"))}
          onClose={() => setOpen(false)}
          onPick={(s) => {
            setOpen(false);
            onChange(s);
          }}
          onPeriod={(t) => {
            setOpen(false);
            toPeriod(t);
          }}
        />
      )}
    </div>
  );
}

function RangePopover({
  mode,
  range,
  today,
  types,
  presets,
  onClose,
  onPick,
  onPeriod,
}: {
  mode: FilterMode;
  range: Range;
  today: string;
  types: PeriodType[];
  presets: PresetKey[];
  onClose: () => void;
  onPick: (s: Selection) => void;
  onPeriod: (t: PeriodType) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const [from, setFrom] = useState(range.from ?? `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(range.to ?? today);
  const valid = mode === "corte" ? isIsoDate(to) : isIsoDate(from) && isIsoDate(to) && from <= to;

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  function apply(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    onPick(mode === "corte" ? { kind: "rango", from: to, to } : { kind: "rango", from, to });
  }

  return (
    <div ref={ref} className="sc-date-pop" role="dialog" aria-label={mode === "corte" ? "Elegir la fecha de corte" : "Elegir fechas"}>
      <form onSubmit={apply}>
        <p className="sc-date-pop-title">{mode === "corte" ? "Fecha de corte" : "Personalizado"}</p>
        <div className="sc-date-pop-row">
          {mode === "rango" && (
            <label htmlFor={`${id}-d`}>
              Desde
              <input id={`${id}-d`} className="sc-input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} autoFocus />
            </label>
          )}
          <label htmlFor={`${id}-h`}>
            {mode === "corte" ? "Al" : "Hasta"}
            <input id={`${id}-h`} className="sc-input" type="date" value={to} min={mode === "rango" ? from : undefined} onChange={(e) => setTo(e.target.value)} autoFocus={mode === "corte"} />
          </label>
        </div>
        {mode === "rango" && from > to && <p className="sc-date-pop-err">«Desde» debe ser antes de «Hasta».</p>}

        <p className="sc-date-pop-title">Por periodo</p>
        <div className="sc-chip-row">
          {types.map((t) => (
            <button key={t} type="button" className="sc-chip-btn" onClick={() => onPeriod(t)}>
              {PERIOD_TYPES.find((p) => p.key === t)?.label}
            </button>
          ))}
        </div>

        {presets.length > 0 && (
          <>
            <p className="sc-date-pop-title">Otros atajos</p>
            <div className="sc-chip-row">
              {presets.map((k) => (
                <button key={k} type="button" className="sc-chip-btn" onClick={() => onPick({ kind: "preset", key: k })}>
                  {PRESET_LABEL[k]}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="sc-date-pop-actions">
          <button type="button" className="sc-btn sc-btn-sm" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="sc-btn-primary sc-btn-sm" disabled={!valid}>
            Aplicar
          </button>
        </div>
      </form>
    </div>
  );
}
