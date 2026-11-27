"use client";

// Piezas comunes de Ventas: etiqueta de estado, tabla de asiento y caja de totales.
import { money } from "@/lib/format";
import { Icon, type IconName } from "@/components/icons";
import { nitCheckDigit } from "@/lib/payroll/bank-files";
import { INVOICE_STATE, type EntryRow, type InvoiceState } from "@/lib/ventas/calc";

// Cada estado lleva texto e ícono, para no depender solo del color
const TAG_ICON: Record<string, IconName> = {
  draft: "pencil",
  reversed: "ban",
  written: "flag",
  paid: "check",
  due: "alert",
  partial: "half",
  open: "clock",
  posted: "check-circle",
};

export function StatusTag({ status, children }: { status: string; children: React.ReactNode }) {
  const icon = TAG_ICON[status];
  return (
    <span className="sc-tag" data-status={status}>
      {icon && <Icon name={icon} size={13} stroke={2} />}
      {children}
    </span>
  );
}

export function InvoiceTag({ state }: { state: InvoiceState }) {
  const s = INVOICE_STATE[state];
  return <StatusTag status={s.tag}>{s.label}</StatusTag>;
}

export function EntryTable({ rows, compact = false }: { rows: EntryRow[]; compact?: boolean }) {
  const debit = rows.reduce((s, r) => s + r.debit, 0);
  const credit = rows.reduce((s, r) => s + r.credit, 0);
  return (
    <div className="sc-table-box">
      <table className={`sc-entry-view w-full text-sm${compact ? "" : " is-wide"}`}>
        <thead>
          <tr>
            <th className="text-left">Cuenta</th>
            <th className="text-right">Débito</th>
            <th className="text-right">Crédito</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.code}-${i}`}>
              <td>
                {r.name}
                <span className="sc-code">{r.code}</span>
              </td>
              <td className="text-right">{r.debit ? money(r.debit) : ""}</td>
              <td className="text-right">{r.credit ? money(r.credit) : ""}</td>
            </tr>
          ))}
          <tr className="is-total">
            <td>{compact ? "Sumas" : "Sumas iguales"}</td>
            <td className="text-right">{money(debit)}</td>
            <td className="text-right">{money(credit)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function TotalsBox({ rows }: { rows: { label: string; value: number; kind?: "total" | "net"; negative?: boolean }[] }) {
  return (
    <div className="sc-totals">
      {rows.map((r) => (
        <div key={r.label} className={r.kind === "total" ? "is-total" : r.kind === "net" ? "is-net" : undefined}>
          <span>{r.label}</span>
          <span>{r.negative && r.value > 0 ? `−${money(r.value)}` : money(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

export const METHOD_LABEL: Record<string, string> = {
  transferencia: "Transferencia",
  consignacion: "Consignación",
  efectivo: "Efectivo",
  cheque: "Cheque",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

// Nombre completo de cada tipo de documento: nunca la sigla sola
export const DOC_LABEL: Record<string, string> = {
  NIT: "NIT",
  CC: "Cédula de ciudadanía",
  CE: "Cédula de extranjería",
  PA: "Pasaporte",
  PPT: "Permiso por protección temporal",
  PEP: "Permiso especial de permanencia",
  TI: "Tarjeta de identidad",
  NIT_EXT: "NIT de otro país",
};

export function docText(t: { doc_type: string; doc_number: string; check_digit: number | null }) {
  const num = /^\d+$/.test(t.doc_number) ? Number(t.doc_number).toLocaleString("es-CO") : t.doc_number;
  const dv = t.doc_type === "NIT" && t.check_digit !== null ? `-${t.check_digit}` : "";
  return `${DOC_LABEL[t.doc_type] ?? t.doc_type} ${num}${dv}`;
}

// NIT de la empresa con puntos y dígito de verificación (lo calcula si no viene)
export function formatNit(nit: string) {
  const [raw, given] = nit.split("-");
  const base = (raw ?? "").replace(/\D/g, "");
  if (!base) return nit;
  const dv = given?.replace(/\D/g, "") || String(nitCheckDigit(base));
  return `${Number(base).toLocaleString("es-CO")}-${dv}`;
}
