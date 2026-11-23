// Perfil tributario de la empresa: lo que dice la casilla 53 del RUT, en palabras sencillas, y lo que se deduce de
// ello: qué declara, cada cuánto, cuándo vence para su NIT y si está obligada a facturar electrónicamente.
import { MONTH_NAMES, addDaysIso, isoDate, pairDue, standardDue } from "./calendar";

export type PersonType = "juridica" | "natural";
export type VatPeriod = "bimestral" | "cuatrimestral";

export const RENTA_OPTIONS = [
  { code: "05", label: "Régimen ordinario" },
  { code: "47", label: "Régimen Simple (SIMPLE)" },
  { code: "04", label: "Régimen especial (sin ánimo de lucro)" },
] as const;

export const OTHER_OPTIONS = [
  { code: "07", label: "Agente de retención en la fuente", hint: "Le practicas retención a tus proveedores" },
  { code: "23", label: "Agente de retención de IVA", hint: "Le retienes IVA a tus proveedores" },
  { code: "13", label: "Gran contribuyente", hint: "La DIAN te lo asignó por resolución" },
  { code: "15", label: "Autorretenedor", hint: "Te practicas tú mismo la retención" },
  { code: "33", label: "Impuesto nacional al consumo", hint: "Restaurantes, bares, cafeterías y otros" },
  { code: "42", label: "Obligado a llevar contabilidad", hint: "Comerciantes y personas jurídicas" },
  { code: "14", label: "Informante de exógena", hint: "Reportas información a la DIAN cada año" },
  { code: "52", label: "Facturador electrónico", hint: "Ya estás habilitado ante la DIAN" },
] as const;

export const CODE_LABEL: Record<string, string> = {
  "04": "Renta régimen especial",
  "05": "Renta régimen ordinario",
  "07": "Agente de retención en la fuente",
  "13": "Gran contribuyente",
  "14": "Informante de exógena",
  "15": "Autorretenedor",
  "23": "Agente de retención de IVA",
  "33": "Impuesto nacional al consumo",
  "42": "Obligado a llevar contabilidad",
  "47": "Régimen Simple (SIMPLE)",
  "48": "Responsable de IVA",
  "49": "No responsable de IVA",
  "52": "Facturador electrónico",
  "53": "Persona jurídica no responsable de IVA",
};

// NIT sin dígito de verificación ni puntos
export function nitBase(nit: string): string {
  return nit.split("-")[0].replace(/\D/g, "");
}
export function lastDigit(nit: string): number {
  const n = nitBase(nit);
  return n ? Number(n[n.length - 1]) : 0;
}
// Dígito de verificación de la DIAN (módulo 11)
export function verificationDigit(nit: string): number {
  const w = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const digits = nitBase(nit).split("").reverse();
  const sum = digits.reduce((acc, ch, i) => acc + Number(ch) * (w[i] ?? 0), 0);
  const r = sum % 11;
  return r < 2 ? r : 11 - r;
}
export function formatNit(nit: string): string {
  const n = nitBase(nit);
  return n ? `${Number(n).toLocaleString("es-CO")}-${verificationDigit(n)}` : "";
}

export type TaxProfile = { person_type: PersonType; nit: string; rut: string[]; vat_period: VatPeriod; municipality_name?: string | null };

export const has = (p: TaxProfile, code: string) => p.rut.includes(code);
export const isSimple = (p: TaxProfile) => has(p, "47");
export const vatPeriodOf = (p: TaxProfile): VatPeriod => (has(p, "13") ? "bimestral" : p.vat_period);

export type Obligation = {
  key: string;
  name: string;
  form: string;
  every: string;
  period: string; // lo que se declara en el próximo vencimiento
  due: string | null; // fecha (AAAA-MM-DD) del próximo vencimiento, si la app la calcula
  detail?: string; // aclaración corta
};

const bimonth = (endMonth: number) => `${MONTH_NAMES[endMonth - 2]} y ${MONTH_NAMES[endMonth - 1]}`;

// Próximo vencimiento (desde hoy) de una obligación que vence en ciertos meses del año
function nextDue(today: string, months: number[], dueFor: (y: number, m: number) => string): { y: number; m: number; date: string } {
  const y0 = Number(today.slice(0, 4));
  for (let y = y0; y <= y0 + 1; y++) {
    for (const m of months) {
      const date = dueFor(y, m);
      if (date >= today) return { y, m, date };
    }
  }
  const date = dueFor(y0 + 2, months[0]);
  return { y: y0 + 2, m: months[0], date };
}

export function obligations(p: TaxProfile, today: string): Obligation[] {
  const digit = lastDigit(p.nit);
  const std = (y: number, m: number) => standardDue(y, m, digit);
  const out: Obligation[] = [];
  const simple = isSimple(p);

  // Retención en la fuente: agentes de retención (renta o IVA) y autorretenedores
  if (has(p, "07") || has(p, "23") || has(p, "15")) {
    const n = nextDue(today, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], std);
    const prev = n.m === 1 ? { y: n.y - 1, m: 12 } : { y: n.y, m: n.m - 1 };
    out.push({ key: "retencion", name: "Retención en la fuente", form: "Formulario 350", every: "Cada mes", period: `${MONTH_NAMES[prev.m - 1]} ${prev.y}`, due: n.date });
  }

  // IVA: en el SIMPLE es una declaración anual consolidada (febrero); si no, cada 2 o cada 4 meses
  if (has(p, "48")) {
    if (simple) {
      const n = nextDue(today, [2], (y, m) => pairDue(y, m, digit, 11));
      out.push({ key: "iva", name: "IVA anual (SIMPLE)", form: "Formulario 300", every: "Cada año", period: `Año ${n.y - 1}`, due: n.date });
    } else if (vatPeriodOf(p) === "bimestral") {
      const n = nextDue(today, [1, 3, 5, 7, 9, 11], std);
      const end = n.m === 1 ? 12 : n.m - 1;
      out.push({ key: "iva", name: "IVA", form: "Formulario 300", every: "Cada 2 meses", period: `${bimonth(end)} ${n.m === 1 ? n.y - 1 : n.y}`, due: n.date });
    } else {
      const n = nextDue(today, [1, 5, 9], std);
      const label = n.m === 1 ? `Septiembre a diciembre ${n.y - 1}` : n.m === 5 ? `Enero a abril ${n.y}` : `Mayo a agosto ${n.y}`;
      out.push({ key: "iva", name: "IVA", form: "Formulario 300", every: "Cada 4 meses", period: label, due: n.date });
    }
  }

  // Impuesto nacional al consumo (en el SIMPLE, el de restaurantes y bares va dentro del anticipo)
  if (has(p, "33") && !simple) {
    const n = nextDue(today, [1, 3, 5, 7, 9, 11], std);
    const end = n.m === 1 ? 12 : n.m - 1;
    out.push({ key: "consumo", name: "Impuesto al consumo", form: "Formulario 310", every: "Cada 2 meses", period: `${bimonth(end)} ${n.m === 1 ? n.y - 1 : n.y}`, due: n.date });
  }

  // Renta
  if (simple) {
    const a = nextDue(today, [1, 3, 5, 7, 9, 11], std);
    const end = a.m === 1 ? 12 : a.m - 1;
    out.push({ key: "simple-anticipo", name: "Anticipo del SIMPLE", form: "Formulario 2593", every: "Cada 2 meses", period: `${bimonth(end)} ${a.m === 1 ? a.y - 1 : a.y}`, due: a.date , detail: has(p, "48") ? "Con este recibo también pagas el IVA de cada mes" : undefined });
    const d = nextDue(today, [4], (y, m) => pairDue(y, m, digit, 12));
    out.push({ key: "simple-anual", name: "Declaración anual del SIMPLE", form: "Formulario 260", every: "Cada año", period: `Año ${d.y - 1}`, due: d.date });
  } else if (has(p, "05") && p.person_type === "juridica" && has(p, "13")) {
    const n = nextDue(today, [2, 4, 6], std);
    const what = n.m === 2 ? "Primera cuota" : n.m === 4 ? "Declaración y segunda cuota" : "Tercera cuota";
    out.push({ key: "renta", name: "Renta (gran contribuyente)", form: "Formulario 110", every: "Cada año, en 3 cuotas", period: `Año ${n.y - 1}`, due: n.date, detail: what });
  } else if ((has(p, "05") || has(p, "04")) && p.person_type === "juridica") {
    const cuotas = has(p, "05");
    const n = nextDue(today, cuotas ? [5, 7] : [5], std);
    const what = n.m === 5 ? (cuotas ? "Declaración y primera cuota" : "Declaración y pago") : "Segunda cuota";
    out.push({ key: "renta", name: has(p, "04") ? "Renta (régimen especial)" : "Renta", form: "Formulario 110", every: cuotas ? "Cada año, en 2 cuotas" : "Cada año", period: `Año ${n.y - 1}`, due: n.date, detail: what });
  } else if (has(p, "05")) {
    const y = Number(today.slice(0, 4));
    const year = today > isoDate(y, 10, 31) ? y + 1 : y;
    out.push({ key: "renta", name: "Renta", form: "Formulario 210", every: "Cada año", period: `Año ${year - 1}`, due: null, detail: `Entre agosto y octubre de ${year}, según los dos últimos dígitos del NIT` });
  }

  if (has(p, "14")) {
    out.push({ key: "exogena", name: "Información exógena", form: "Medios magnéticos", every: "Cada año", period: "Año anterior", due: null, detail: "Las fechas salen cada año en la resolución de la DIAN" });
  }
  out.push({
    key: "ica",
    name: "ICA",
    form: p.municipality_name ? `Municipio de ${p.municipality_name}` : "Tu municipio",
    every: "Según el municipio",
    period: "—",
    due: null,
    detail: simple ? "Va incluido en el anticipo del SIMPLE" : "Próximamente: calendario del municipio",
  });

  return out.sort((a, b) => (a.due ?? "9999") < (b.due ?? "9999") ? -1 : (a.due ?? "9999") > (b.due ?? "9999") ? 1 : 0);
}

// ¿Debe facturar electrónicamente? (art. 616-2 del ET: las personas naturales no responsables de IVA no están obligadas)
export function eInvoicing(p: TaxProfile): { required: boolean; reason: string } {
  if (p.person_type === "juridica") return { required: true, reason: "Las personas jurídicas deben facturar electrónicamente." };
  if (has(p, "48")) return { required: true, reason: "Eres responsable de IVA, así que tus facturas deben ser electrónicas." };
  if (has(p, "47")) return { required: true, reason: "En el Régimen Simple todas las facturas deben ser electrónicas." };
  if (has(p, "33")) return { required: true, reason: "Eres responsable del impuesto al consumo, así que tus facturas deben ser electrónicas." };
  return {
    required: false,
    reason: "Como persona natural que no cobra IVA no estás obligada a facturar electrónicamente; puedes hacerlo si quieres. Si solo vendes bienes o servicios excluidos de IVA y tus ingresos del año llegan a 3.500 UVT, sí debes facturar.",
  };
}

export type ProfileFields = {
  person_type: PersonType;
  ciiu: string | null;
  address: string | null;
  municipality_code: string | null;
  invoice_email: string | null;
  rut: string[];
};

// Lo que falta para dar el perfil por completo (en palabras sencillas)
export function profileGaps(c: ProfileFields): string[] {
  const out: string[] = [];
  if (!/^\d{4}$/.test(c.ciiu ?? "")) out.push("la actividad económica (CIIU)");
  if (!c.municipality_code) out.push("el municipio");
  if ((c.address ?? "").trim().length < 5) out.push("la dirección");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.invoice_email ?? "")) out.push("el correo");
  if (c.person_type === "juridica" && !["04", "05", "47"].some((x) => c.rut.includes(x))) out.push("cómo declaras renta");
  if (!["48", "49", "53"].some((x) => c.rut.includes(x))) out.push("si cobras IVA");
  return out;
}

// Plazo para completar el perfil: días que faltan (negativo si ya pasó)
export function daysLeft(dueAt: string, nowIso: string): number {
  return Math.ceil((new Date(dueAt).getTime() - new Date(nowIso).getTime()) / 86_400_000);
}

export { addDaysIso };
