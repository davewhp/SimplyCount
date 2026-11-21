// Fechas de nómina: días comerciales (mes de 30 días), periodos y obligaciones del calendario.

export type Periodicity = "mensual" | "quincenal";

const pad = (n: number) => String(n).padStart(2, "0");
export const toISO = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Días comerciales entre dos fechas, ambas incluidas (cada mes cuenta como 30 días)
export function days360(start: string, end: string): number {
  if (end < start) return 0;
  const [y1, m1, d1raw] = parts(start);
  const [y2, m2, d2raw] = parts(end);
  const d1 = Math.min(d1raw, 30);
  let d2 = d2raw === 31 ? 30 : d2raw;
  if (m2 === 2 && d2raw === lastDayOfMonth(y2, 2)) d2 = 30; // fin de febrero cuenta como 30
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1) + 1;
}

// Periodo que contiene una fecha
export function periodContaining(date: string, periodicity: Periodicity) {
  const [y, m, d] = parts(date);
  const last = lastDayOfMonth(y, m);
  if (periodicity === "mensual") return { start: toISO(y, m, 1), end: toISO(y, m, last) };
  return d <= 15
    ? { start: toISO(y, m, 1), end: toISO(y, m, 15) }
    : { start: toISO(y, m, 16), end: toISO(y, m, last) };
}

// Periodo siguiente al que termina en `end`
export function periodAfter(end: string, periodicity: Periodicity) {
  const [y, m, d] = parts(end);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return periodContaining(
    toISO(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()),
    periodicity,
  );
}

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export function formatDate(iso: string) {
  const [y, m, d] = parts(iso);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

export function formatPeriod(start: string, end: string) {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  if (y1 === y2 && m1 === m2) return `${d1} al ${d2} de ${MONTHS[m1 - 1]} de ${y1}`;
  return `${formatDate(start)} al ${formatDate(end)}`;
}

export const monthLabel = (y: number, m: number) => `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}`;

// Día hábil de pago de la PILA según los dos últimos dígitos del NIT (Decreto 1990 de 2016)
export function pilaBusinessDay(nit: string): number | null {
  const digits = (nit.split("-")[0] ?? "").replace(/\D/g, "");
  if (digits.length < 2) return null;
  const n = Number(digits.slice(-2));
  const limits = [7, 14, 21, 28, 35, 42, 49, 56, 63, 69, 75, 81, 87, 93, 99];
  const idx = limits.findIndex((lim) => n <= lim);
  return idx + 2;
}

// date ordena; when es lo que se muestra (la PILA vence en un día hábil, no en una fecha fija)
export type PayrollEvent = { date: string; when: string; title: string; detail: string };

// Próximas obligaciones de nómina a partir de hoy
export function upcomingPayrollEvents(
  today: string,
  opts: { nit: string; nextPaymentDate: string | null },
): PayrollEvent[] {
  const [y, m] = parts(today);
  const events: PayrollEvent[] = [];
  if (opts.nextPaymentDate) {
    events.push({
      date: opts.nextPaymentDate,
      when: formatDate(opts.nextPaymentDate),
      title: "Pago de nómina",
      detail: "Fecha de pago del próximo periodo",
    });
  }

  const pilaDay = pilaBusinessDay(opts.nit);
  const nextMonth = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  events.push({
    date: toISO(nextMonth.y, nextMonth.m, 1),
    when: pilaDay
      ? `${pilaDay}.º día hábil de ${MONTHS[nextMonth.m - 1]} de ${nextMonth.y}`
      : `${MONTHS[nextMonth.m - 1]} de ${nextMonth.y}`,
    title: "Seguridad social (PILA)",
    detail: pilaDay
      ? `Aportes de ${MONTHS[m - 1]}, según los dos últimos dígitos de tu NIT`
      : `Aportes de ${MONTHS[m - 1]}; el día depende de los dos últimos dígitos del NIT`,
  });

  const fixed: { md: [number, number]; title: string; detail: string }[] = [
    { md: [1, 31], title: "Intereses sobre cesantías", detail: "Pagar al trabajador el 12 % de sus cesantías del año anterior" },
    { md: [2, 14], title: "Consignación de cesantías", detail: "Consignar las cesantías del año anterior en el fondo de cada trabajador" },
    { md: [4, 30], title: "Dotación", detail: "Entrega de dotación a quienes ganan hasta 2 salarios mínimos" },
    { md: [6, 30], title: "Prima de servicios (1.ª)", detail: "Primer pago de la prima del año" },
    { md: [8, 31], title: "Dotación", detail: "Entrega de dotación a quienes ganan hasta 2 salarios mínimos" },
    { md: [12, 20], title: "Prima de servicios (2.ª) y dotación", detail: "Segundo pago de la prima y tercera dotación del año" },
  ];
  for (const f of fixed) {
    let date = toISO(y, f.md[0], f.md[1]);
    if (date < today) date = toISO(y + 1, f.md[0], f.md[1]);
    events.push({ date, when: formatDate(date), title: f.title, detail: f.detail });
  }

  return events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
}

// Fecha de hoy en Colombia
export const todayBogota = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

// Periodo corto para tarjetas: "1 – 15 dic 2026"
export function formatPeriodShort(start: string, end: string) {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  const mon = (m: number) => MONTHS[m - 1].slice(0, 3);
  if (y1 === y2 && m1 === m2) return `${d1} – ${d2} ${mon(m1)} ${y1}`;
  return `${d1} ${mon(m1)} ${y1} – ${d2} ${mon(m2)} ${y2}`;
}

// Los últimos n meses (incluido el de hoy) como AAAA-MM-01
export function lastMonths(today: string, n: number): string[] {
  const [y, m] = parts(today);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(toISO(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return out;
}
