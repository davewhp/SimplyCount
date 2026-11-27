// Rangos de fechas para el filtro de las pantallas: atajos (este mes, mes anterior, este año…), periodos
// (mes, bimestre, trimestre, cuatrimestre, semestre, año) con flechas, rango personalizado y fecha de corte.
// Todo con fechas ISO (AAAA-MM-DD) del calendario de Colombia: sin horas ni zonas.

export type PeriodType = "mes" | "bimestre" | "trimestre" | "cuatrimestre" | "semestre" | "anio";
export type PresetKey =
  | "todo"
  | "hoy"
  | "semana"
  | "mes"
  | "mes-anterior"
  | "trimestre"
  | "anio"
  | "anio-anterior"
  | "ultimos-3-meses"
  | "ultimos-12-meses"
  | "fin-mes-anterior"
  | "fin-trimestre-anterior"
  | "fin-anio-anterior";

/** Lo que eligió la persona. En modo fecha de corte, el rango personalizado usa solo «to». */
export type Selection =
  | { kind: "preset"; key: PresetKey }
  | { kind: "periodo"; type: PeriodType; start: string }
  | { kind: "rango"; from: string; to: string };

/** null = sin límite (desde el inicio / sin fecha final). */
export type Range = { from: string | null; to: string | null };

export const PERIOD_TYPES: { key: PeriodType; label: string; months: number }[] = [
  { key: "mes", label: "Mes", months: 1 },
  { key: "bimestre", label: "Bimestre", months: 2 },
  { key: "trimestre", label: "Trimestre", months: 3 },
  { key: "cuatrimestre", label: "Cuatrimestre", months: 4 },
  { key: "semestre", label: "Semestre", months: 6 },
  { key: "anio", label: "Año", months: 12 },
];

export const PRESET_LABEL: Record<PresetKey, string> = {
  todo: "Todo",
  hoy: "Hoy",
  semana: "Esta semana",
  mes: "Este mes",
  "mes-anterior": "Mes anterior",
  trimestre: "Este trimestre",
  anio: "Este año",
  "anio-anterior": "Año anterior",
  "ultimos-3-meses": "Últimos 3 meses",
  "ultimos-12-meses": "Últimos 12 meses",
  "fin-mes-anterior": "Fin del mes anterior",
  "fin-trimestre-anterior": "Fin del trimestre anterior",
  "fin-anio-anterior": "Fin del año anterior",
};

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const pad = (n: number) => String(n).padStart(2, "0");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const isIsoDate = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);
};

function lastDay(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Primer día del mes que queda `delta` meses después del mes de `iso`. */
function monthStart(iso: string, delta = 0) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + delta;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${pad(mm + 1)}-01`;
}

function monthEnd(iso: string) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
}

export function addDaysIso(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const monthsOf = (t: PeriodType) => PERIOD_TYPES.find((p) => p.key === t)!.months;

/** Primer día del periodo (alineado con enero) que contiene la fecha. */
export function periodStart(type: PeriodType, date: string) {
  const n = monthsOf(type);
  const m = Number(date.slice(5, 7)) - 1;
  return `${date.slice(0, 4)}-${pad(Math.floor(m / n) * n + 1)}-01`;
}

export function periodEnd(type: PeriodType, start: string) {
  return monthEnd(monthStart(start, monthsOf(type) - 1));
}

/** El periodo anterior (delta -1) o siguiente (+1). */
export function shiftPeriod(type: PeriodType, start: string, delta: number) {
  return monthStart(periodStart(type, start), delta * monthsOf(type));
}

/** «Noviembre 2026», «Septiembre – octubre 2026», «2026». */
export function periodLabel(type: PeriodType, start: string) {
  const y = start.slice(0, 4);
  if (type === "anio") return y;
  const a = Number(start.slice(5, 7)) - 1;
  if (type === "mes") return `${cap(MONTHS[a])} ${y}`;
  const b = a + monthsOf(type) - 1;
  return `${cap(MONTHS[a])} – ${MONTHS[b]} ${y}`;
}

/** Rango que corresponde a lo elegido, a la fecha de hoy. */
export function resolve(sel: Selection, today: string): Range {
  if (sel.kind === "rango") return { from: sel.from, to: sel.to };
  if (sel.kind === "periodo") {
    const start = periodStart(sel.type, sel.start);
    return { from: start, to: periodEnd(sel.type, start) };
  }
  const cur = monthStart(today);
  switch (sel.key) {
    case "todo":
      return { from: null, to: null };
    case "hoy":
      return { from: today, to: today };
    case "semana": {
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
      const mon = addDaysIso(today, -dow);
      return { from: mon, to: addDaysIso(mon, 6) };
    }
    case "mes":
      return { from: cur, to: monthEnd(cur) };
    case "mes-anterior": {
      const prev = monthStart(today, -1);
      return { from: prev, to: monthEnd(prev) };
    }
    case "trimestre": {
      const s = periodStart("trimestre", today);
      return { from: s, to: periodEnd("trimestre", s) };
    }
    case "anio":
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case "anio-anterior": {
      const y = Number(today.slice(0, 4)) - 1;
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case "ultimos-3-meses":
      return { from: monthStart(today, -2), to: today };
    case "ultimos-12-meses":
      return { from: monthStart(today, -11), to: today };
    case "fin-mes-anterior":
      return { from: null, to: addDaysIso(cur, -1) };
    case "fin-trimestre-anterior":
      return { from: null, to: addDaysIso(periodStart("trimestre", today), -1) };
    case "fin-anio-anterior":
      return { from: null, to: `${Number(today.slice(0, 4)) - 1}-12-31` };
  }
}

/** Un rango sin fecha final, o que pasa de hoy, termina hoy (para saldos e informes). */
export function capToToday(r: Range, today: string): { from: string | null; to: string } {
  return { from: r.from, to: !r.to || r.to > today ? today : r.to };
}

/** ¿La fecha cae dentro del rango? */
export function inRange(date: string | null | undefined, r: Range) {
  if (!date) return false;
  return (!r.from || date >= r.from) && (!r.to || date <= r.to);
}

const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]}`;

/** «1 sep – 31 oct 2026», «26 nov 2026», «Hasta el 31 oct 2026», «Todas las fechas». */
export function rangeLabel(r: Range) {
  if (!r.from && !r.to) return "Todas las fechas";
  if (!r.from) return `Hasta el ${day(r.to!)} ${r.to!.slice(0, 4)}`;
  if (!r.to) return `Desde el ${day(r.from)} ${r.from.slice(0, 4)}`;
  if (r.from === r.to) return `${day(r.from)} ${r.from.slice(0, 4)}`;
  if (r.from.slice(0, 4) === r.to.slice(0, 4)) return `${day(r.from)} – ${day(r.to)} ${r.to.slice(0, 4)}`;
  return `${day(r.from)} ${r.from.slice(0, 4)} – ${day(r.to)} ${r.to.slice(0, 4)}`;
}

/** Nombre corto de lo elegido, para títulos: «Este mes», «Septiembre – octubre 2026», «1 sep – 20 oct 2026». */
export function selectionLabel(sel: Selection) {
  if (sel.kind === "preset") return PRESET_LABEL[sel.key];
  if (sel.kind === "periodo") return periodLabel(sel.type, sel.start);
  return rangeLabel({ from: sel.from, to: sel.to });
}

// ---------------------------------------------------------------- En la dirección (URL)
// rango=mes · periodo=bimestre&desde=2026-09-01 · desde=2026-09-15&hasta=2026-10-20 · corte=2026-10-31
export const FILTER_PARAMS = ["rango", "periodo", "desde", "hasta", "corte"] as const;

const PRESETS = Object.keys(PRESET_LABEL) as PresetKey[];
const TYPES = PERIOD_TYPES.map((p) => p.key);

type Getter = { get(name: string): string | null };

export function parseSelection(params: Getter): Selection | null {
  const rango = params.get("rango");
  if (rango && PRESETS.includes(rango as PresetKey)) return { kind: "preset", key: rango as PresetKey };
  const periodo = params.get("periodo");
  const desde = params.get("desde");
  const hasta = params.get("hasta");
  if (periodo && TYPES.includes(periodo as PeriodType) && isIsoDate(desde)) {
    return { kind: "periodo", type: periodo as PeriodType, start: periodStart(periodo as PeriodType, desde) };
  }
  const corte = params.get("corte");
  if (isIsoDate(corte)) return { kind: "rango", from: corte, to: corte };
  if (isIsoDate(desde) && isIsoDate(hasta) && desde <= hasta) return { kind: "rango", from: desde, to: hasta };
  return null;
}

export function selectionParams(sel: Selection, mode: "rango" | "corte" = "rango"): Record<string, string> {
  if (sel.kind === "preset") return { rango: sel.key };
  if (sel.kind === "periodo") return { periodo: sel.type, desde: sel.start };
  return mode === "corte" ? { corte: sel.to } : { desde: sel.from, hasta: sel.to };
}

export function sameSelection(a: Selection, b: Selection) {
  return JSON.stringify(selectionParams(a)) === JSON.stringify(selectionParams(b));
}
