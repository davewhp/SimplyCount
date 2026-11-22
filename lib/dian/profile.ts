// Datos del asistente de facturación electrónica: responsabilidades del RUT, qué falta y en qué paso va cada empresa.
import { validMunicipalityCode } from "./geo";

export const RESPONSIBILITIES = [
  { code: "O-13", label: "Gran contribuyente" },
  { code: "O-15", label: "Autorretenedor" },
  { code: "O-23", label: "Agente de retención de IVA" },
  { code: "O-47", label: "Régimen Simple de Tributación" },
  { code: "R-99-PN", label: "Ninguna de las anteriores" },
] as const;
export const NONE = "R-99-PN";

export type Role = "owner" | "accountant" | "viewer";
export type CompanyProfile = {
  name: string;
  nit: string;
  person_type: "juridica" | "natural";
  fiscal_responsibilities: string[];
  trade_name: string | null;
  ciiu: string | null;
  address: string | null;
  municipality_code: string | null;
  municipality_name: string | null;
  invoice_email: string | null;
  phone: string | null;
  vat_responsible: boolean;
};
export type CertificateMeta = {
  subject: string;
  issuer: string;
  serial: string;
  key_type: string | null;
  nit_in_cert: string | null;
  nit_matches: boolean;
  valid_from: string;
  valid_to: string;
  uploaded_at: string;
  uploaded_by: string | null;
};
export type SoftwareRow = { doc_type: "factura" | "nomina"; software_id: string; test_set_id: string | null; status: "inscrito" | "en_pruebas" | "habilitado"; environment: string; updated_at: string; has_pin: boolean };
export type Numbering = {
  id: string;
  prefix: string;
  resolution_number: string;
  resolution_date: string;
  range_from: number;
  range_to: number;
  valid_from: string;
  valid_to: string;
  has_technical_key: boolean;
};
export type AuditRow = { action: string; detail: string; at: string; by: string | null };
export type Overview = { role: Role; company: CompanyProfile; certificate: CertificateMeta | null; software: SoftwareRow[]; numbering: Numbering | null; audit: AuditRow[] };
export type StepState = "ok" | "now" | "wait" | "warn";

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());

// Lo que le falta al perfil fiscal para poder facturar electrónicamente
export function profileMissing(p: Partial<CompanyProfile>) {
  const missing: string[] = [];
  if (!p.fiscal_responsibilities?.length) missing.push("las responsabilidades del RUT");
  if ((p.address ?? "").trim().length < 5) missing.push("la dirección");
  if (!validMunicipalityCode(p.municipality_code ?? "") || !(p.municipality_name ?? "").trim()) missing.push("el municipio");
  if (!isEmail(p.invoice_email ?? "")) missing.push("el correo de facturación");
  return missing;
}

// Días que faltan para una fecha (negativo si ya pasó)
export function daysUntil(iso: string, now: Date = new Date()) {
  return Math.floor((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}

export function remainingNumbers(n: Numbering) {
  return n.range_to - n.range_from + 1;
}

// Estado de cada uno de los 5 pasos y un resumen para mostrar debajo de cada título
export function stepStates(ov: Overview, today: string, now: Date = new Date()) {
  const factura = ov.software.find((s) => s.doc_type === "factura");
  const nomina = ov.software.find((s) => s.doc_type === "nomina");
  const profileOk = profileMissing(ov.company).length === 0;
  const certDays = ov.certificate ? daysUntil(ov.certificate.valid_to, now) : null;
  const certOk = certDays !== null && certDays >= 0;
  const regOk = !!factura?.has_pin;
  const numOk = !!ov.numbering && ov.numbering.valid_to >= today && ov.numbering.has_technical_key;
  const states: StepState[] = [
    profileOk ? "ok" : "wait",
    certOk ? (certDays! <= 30 ? "warn" : "ok") : ov.certificate ? "warn" : "wait",
    regOk ? "ok" : "wait",
    factura?.status === "habilitado" ? "ok" : regOk ? "warn" : "wait",
    numOk ? "ok" : ov.numbering ? "warn" : "wait",
  ];
  const detail: string[] = [
    profileOk ? "Completo" : `Falta ${profileMissing(ov.company).join(", ")}`,
    !ov.certificate ? "Sin certificado" : certDays! < 0 ? "Vencido: sube uno nuevo" : `Vence en ${certDays} días`,
    regOk ? `Factura inscrita · nómina ${nomina?.has_pin ? "inscrita" : "pendiente"}` : "Sin inscribir",
    factura?.status === "habilitado" ? "Habilitado por la DIAN" : regOk ? "Pendiente de conexión con la DIAN" : "Después de la inscripción",
    numOk ? `${ov.numbering!.prefix || "Sin prefijo"} del ${ov.numbering!.range_from} al ${ov.numbering!.range_to}` : ov.numbering ? "Vencida o incompleta" : "Sin numeración",
  ];
  // Paso para abrir primero: el primero pendiente (el 4 depende de la conexión con la DIAN)
  const first = states.findIndex((s, i) => i !== 3 && s !== "ok");
  return { states, detail, first: first === -1 ? 0 : first, done: states.filter((s) => s === "ok").length };
}
