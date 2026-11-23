// Calendario tributario nacional. El Decreto 2229 de 2023 fijó los vencimientos por día hábil del mes según el
// último dígito del NIT (sin el dígito de verificación), y quedan vigentes año tras año. Días no hábiles: sábados,
// domingos y festivos de Colombia (Ley 51 de 1983: varios se corren al lunes siguiente).

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function toUtc(dateIso: string): Date {
  const [y, m, d] = dateIso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fromUtc(d: Date): string {
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}
export function addDaysIso(dateIso: string, days: number): string {
  const d = toUtc(dateIso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}
const weekday = (dateIso: string) => toUtc(dateIso).getUTCDay(); // 0 domingo … 6 sábado
const nextMonday = (dateIso: string) => addDaysIso(dateIso, (8 - weekday(dateIso)) % 7);

// Domingo de Pascua (algoritmo gregoriano anónimo)
export function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoDate(y, month, day);
}

const cache = new Map<number, Set<string>>();
export function holidays(y: number): Set<string> {
  const hit = cache.get(y);
  if (hit) return hit;
  const e = easter(y);
  const list = [
    ...[[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].map(([m, d]) => isoDate(y, m, d)),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => nextMonday(isoDate(y, m, d))),
    addDaysIso(e, -3), // Jueves Santo
    addDaysIso(e, -2), // Viernes Santo
    nextMonday(addDaysIso(e, 39)), // Ascensión
    nextMonday(addDaysIso(e, 60)), // Corpus Christi
    nextMonday(addDaysIso(e, 68)), // Sagrado Corazón
  ];
  const set = new Set(list);
  cache.set(y, set);
  return set;
}

export function isBusinessDay(dateIso: string): boolean {
  const w = weekday(dateIso);
  return w !== 0 && w !== 6 && !holidays(Number(dateIso.slice(0, 4))).has(dateIso);
}

// n-ésimo día hábil del mes (1 a 12)
export function businessDay(y: number, m: number, n: number): string {
  let d = isoDate(y, m, 1);
  let count = 0;
  for (;;) {
    if (isBusinessDay(d)) {
      count += 1;
      if (count === n) return d;
    }
    d = addDaysIso(d, 1);
  }
}

const digitOrTen = (digit: number) => (digit === 0 ? 10 : digit);

// Regla general: del 7.º día hábil (NIT terminado en 1) al 16.º (terminado en 0)
export function standardDue(y: number, m: number, digit: number): string {
  return businessDay(y, m, 6 + digitOrTen(digit));
}

// Por pares de dígitos (1-2, 3-4, …, 9-0): desde el día hábil «first» hasta first + 4
export function pairDue(y: number, m: number, digit: number, first: number): string {
  return businessDay(y, m, first - 1 + Math.ceil(digitOrTen(digit) / 2));
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// «11 dic 2026»
export function shortDay(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// Días calendario entre dos fechas (b - a)
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}
