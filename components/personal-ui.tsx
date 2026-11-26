"use client";

// Piezas compartidas de las pantallas de la cuenta personal.
import { CATEGORIES, DOC_TYPES } from "@/lib/personal/catalog";
import { invoiceAmount } from "@/lib/personal/renta";
import type { PersonalInvoice } from "@/lib/personal/use-personal";

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// «14 nov»
export function dayShort(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]}`;
}

export function YearSelect({ value, options, onChange, label = "Año" }: { value: number; options: number[]; onChange: (y: number) => void; label?: string }) {
  return (
    <label className="sc-year">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </label>
  );
}

// Sí / No: botones con estado; null = sin responder
export function YesNo({ value, onChange, label, disabled }: { value: boolean | null; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <span className="sc-yn" role="group" aria-label={label}>
      <button type="button" aria-pressed={value === true} disabled={disabled} onClick={() => onChange(true)}>
        Sí
      </button>
      <button type="button" aria-pressed={value === false} disabled={disabled} onClick={() => onChange(false)}>
        No
      </button>
    </span>
  );
}

// Con quién es la factura: en un ingreso, el cliente; en una compra, quien vende
export function counterpart(inv: PersonalInvoice): string {
  const name = inv.kind === "ingreso" ? inv.customer_name : inv.issuer_name;
  return name || (inv.kind === "ingreso" ? inv.customer_id : inv.issuer_id) || "Sin nombre";
}

// «Compra · Salud», «Ingreso · la emitiste tú», «Nota crédito · Compra · Salud»
export function invoiceDetail(inv: PersonalInvoice): string {
  const kind =
    inv.kind === "ingreso"
      ? "Ingreso · la emitiste tú"
      : inv.kind === "compra"
        ? `Compra · ${CATEGORIES[inv.category]}`
        : inv.kind === "revisar"
          ? "Por revisar"
          : "Descartada";
  const doc = inv.doc_type === "factura" ? "" : `${DOC_TYPES[inv.doc_type]} · `;
  return `${dayShort(inv.issue_date)} · ${doc}${kind}`;
}

// Valor que cuenta (las notas crédito restan); en las que están por revisar, el total
export function invoiceValue(inv: PersonalInvoice): number {
  if (inv.kind === "revisar" || inv.kind === "descartada") return (inv.doc_type === "nota_credito" ? -1 : 1) * inv.total;
  return invoiceAmount(inv);
}
