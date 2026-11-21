"use client";

// Piezas comunes de Ventas: pestañas, etiqueta de estado, tabla de asiento y caja de totales.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { money } from "@/lib/format";
import { nitCheckDigit } from "@/lib/payroll/bank-files";
import { INVOICE_STATE, type EntryRow, type InvoiceState } from "@/lib/ventas/calc";

export function VentasNav({ companyId }: { companyId: string }) {
  const pathname = usePathname();
  const base = `/companies/${companyId}/ventas`;
  const tabs = [
    { label: "Inicio", href: base, exact: true },
    { label: "Facturas", href: `${base}/facturas` },
    { label: "Cobros", href: `${base}/cobros` },
    { label: "Cartera", href: `${base}/cartera` },
  ];
  return (
    <nav className="sc-subnav sc-noprint" aria-label="Ventas">
      {tabs.map((t) => {
        const active = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function InvoiceTag({ state }: { state: InvoiceState }) {
  const s = INVOICE_STATE[state];
  return (
    <span className="sc-tag" data-status={s.tag}>
      {s.label}
    </span>
  );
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
            {!compact && <th className="text-left">Detalle</th>}
            <th className="text-right">Débito</th>
            <th className="text-right">Crédito</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.code}-${i}`}>
              <td>
                {r.code}
                {compact && <span className="sc-cell-sub">{r.name}</span>}
              </td>
              {!compact && <td>{r.name}</td>}
              <td className="text-right">{r.debit ? money(r.debit) : ""}</td>
              <td className="text-right">{r.credit ? money(r.credit) : ""}</td>
            </tr>
          ))}
          <tr className="is-total">
            <td>{compact ? "Sumas" : ""}</td>
            {!compact && <td>Sumas iguales</td>}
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

export const DOC_LABEL: Record<string, string> = {
  NIT: "NIT",
  CC: "CC",
  CE: "CE",
  PA: "Pasaporte",
  PPT: "PPT",
  TI: "TI",
  NIT_EXT: "NIT extranjero",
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
