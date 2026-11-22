"use client";

// Vista de la factura como documento: se usa en el detalle y en la versión para imprimir o PDF.
import { money } from "@/lib/format";
import { shortDate, vatLabel, type VatCode } from "@/lib/ventas/calc";
import { TotalsBox, docText, formatNit } from "@/components/ventas-ui";
import type { Tercero } from "../../../terceros/terceros-client";

export type InvoiceDoc = {
  id: string;
  number: string;
  status: "draft" | "posted" | "voided" | "written_off";
  impairment?: number; // deterioro vigente de la factura
  issue_date: string;
  due_date: string;
  payment_form: "credito" | "contado";
  term_days: number;
  is_opening: boolean;
  notes: string | null;
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  ret_goods: number;
  ret_services: number;
  ret_fees: number;
  ret_vat: number;
  ret_ica: number;
  net_total: number;
  paid: number;
  created_at: string;
  posted_at: string | null;
  voided_at: string | null;
  customer: Tercero | null;
  company: { name: string; nit: string };
  lines: { description: string; code: string | null; quantity: number; unit_price: number; discount_pct: number; vat: VatCode; total: number }[];
};

export default function InvoiceDocument({ doc }: { doc: InvoiceDoc }) {
  const rets = [
    { label: "Retención en la fuente por compras", value: doc.ret_goods },
    { label: "Retención en la fuente por servicios", value: doc.ret_services },
    { label: "Retención en la fuente por honorarios", value: doc.ret_fees },
    { label: "Retención de IVA", value: doc.ret_vat },
    { label: "Retención de ICA", value: doc.ret_ica },
  ].filter((r) => r.value > 0);
  const retTotal = rets.reduce((s, r) => s + r.value, 0);
  return (
    <article className="sc-invoice" aria-label={`Factura ${doc.number}`}>
      <header className="sc-invoice-head">
        <div className="sc-kv">
          <strong className="text-base text-[var(--navy)]">{doc.company.name}</strong>
          <span>NIT {formatNit(doc.company.nit)}</span>
        </div>
        <div className="sc-docbox">
          <span className="text-xs text-gray-600">Factura de venta</span>
          <strong>{doc.number}</strong>
          <span className="text-xs">{shortDate(doc.issue_date)}</span>
        </div>
      </header>
      {doc.status === "voided" && <p className="sc-alert text-sm">Factura anulada.</p>}
      <div className="sc-invoice-meta">
        <div className="sc-kv">
          <small>Cliente</small>
          <strong>{doc.customer?.name}</strong>
          <span>
            {doc.customer ? docText(doc.customer) : ""}
            {doc.customer?.city ? ` · ${doc.customer.city}` : ""}
          </span>
        </div>
        <div className="sc-kv">
          <small>Condiciones</small>
          <strong>{doc.payment_form === "contado" ? "De contado" : `Crédito a ${doc.term_days} días`}</strong>
          <span>{doc.payment_form === "contado" ? "Pagada al momento" : `Vence el ${shortDate(doc.due_date)}`}</span>
        </div>
      </div>
      <div className="sc-table-box">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left">Descripción</th>
              <th className="text-right">Cant.</th>
              <th className="text-right">Precio</th>
              <th className="text-right">Desc.</th>
              <th className="text-right">IVA</th>
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.description}</td>
                <td className="text-right">{l.quantity.toLocaleString("es-CO")}</td>
                <td className="text-right">{money(l.unit_price)}</td>
                <td className="text-right">{l.discount_pct ? `${l.discount_pct.toLocaleString("es-CO")} %` : "—"}</td>
                <td className="text-right">{vatLabel(l.vat)}</td>
                <td className="text-right">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <div className="w-full max-w-[22rem]">
          <TotalsBox
            rows={[
              { label: "Subtotal", value: doc.subtotal },
              { label: "Descuentos", value: doc.discount, negative: true },
              { label: "IVA", value: doc.vat },
              { label: "Total", value: doc.total, kind: "total" },
              ...(retTotal ? [{ label: "Retenciones", value: retTotal, negative: true }] : []),
              { label: "Valor a pagar", value: doc.net_total, kind: "net" },
            ]}
          />
        </div>
      </div>
      {rets.length > 0 && (
        <p className="sc-note">Retenciones: {rets.map((r) => `${r.label.toLowerCase()} ${money(r.value)}`).join(" · ")}.</p>
      )}
      {doc.notes && <p className="text-sm">Observaciones: {doc.notes}</p>}
      <p className="sc-note border-t border-[var(--line)] pt-3">
        Vista para tu control. La factura válida ante la DIAN es la factura electrónica {doc.number} emitida en tu sistema de facturación.
      </p>
    </article>
  );
}
