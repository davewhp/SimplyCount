"use client";

// Aviso de los parámetros tributarios en el inicio de cada empresa: si falta un valor del año (la
// nómina y las facturas con retención quedan en espera) o si un valor cambió hace poco.
import { TAX_PARAMS, YEARLY_KEYS, formatTaxValue, missingMessage, missingOn, recentChanges, type TaxTable } from "@/lib/tax/params";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const longDate = (iso: string) => `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;

export function TaxNotice({ table, today }: { table: TaxTable | null; today: string }) {
  if (!table) return null;
  const missing = missingOn(table, YEARLY_KEYS, today);
  if (missing.length > 0) {
    return (
      <p className="sc-alert" data-tone="warn" role="status">
        {missingMessage(missing, Number(today.slice(0, 4)))} Mientras tanto no se liquidan nóminas ni se guardan facturas con
        retención en la fuente.
      </p>
    );
  }
  const changes = recentChanges(table, today);
  if (changes.length === 0) return null;
  return (
    <p className="sc-alert" role="status">
      {changes
        .map((c) => `Desde el ${longDate(c.since)} rige ${TAX_PARAMS[c.key].article}: ${formatTaxValue(c.key, c.value)} (antes ${formatTaxValue(c.key, c.previous)})`)
        .join(". ")}
      . Ya actualizamos tus cálculos; lo registrado antes conserva sus valores.
    </p>
  );
}
