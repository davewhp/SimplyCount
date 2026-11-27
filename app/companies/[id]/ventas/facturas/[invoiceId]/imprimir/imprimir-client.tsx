"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import type { VatCode } from "@/lib/ventas/calc";
import InvoiceDocument, { type InvoiceDoc } from "../invoice-document";
import { PrintButton } from "@/components/descargas";
import { money } from "@/lib/format";

export default function ImprimirClient({ companyId, invoiceId }: { companyId: string; invoiceId: string }) {
  const [doc, setDoc] = useState<InvoiceDoc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [inv, lines, comp] = await Promise.all([
        supabase.from("sales_invoices").select("*, terceros(*)").eq("id", invoiceId).maybeSingle(),
        supabase.from("sales_invoice_lines").select("*").eq("invoice_id", invoiceId).order("position"),
        supabase.from("companies").select("name, nit").eq("id", companyId).single(),
      ]);
      if (!active) return;
      if (inv.error || !inv.data) {
        setError(inv.error?.message ?? "No encontramos esta factura");
        return;
      }
      const i = inv.data as Record<string, unknown> & { terceros: InvoiceDoc["customer"] };
      const n = (k: string) => Number(i[k]);
      setDoc({
        id: String(i.id), number: String(i.number), status: i.status as InvoiceDoc["status"],
        issue_date: String(i.issue_date), due_date: String(i.due_date), payment_form: i.payment_form as "credito" | "contado",
        term_days: n("term_days"), is_opening: Boolean(i.is_opening), notes: (i.notes as string | null) ?? null,
        subtotal: n("subtotal"), discount: n("discount"), vat: n("vat"), total: n("total"),
        ret_goods: n("ret_goods"), ret_services: n("ret_services"), ret_fees: n("ret_fees"), ret_vat: n("ret_vat"), ret_ica: n("ret_ica"),
        net_total: n("net_total"), paid: n("paid"), created_at: String(i.created_at),
        posted_at: (i.posted_at as string | null) ?? null, voided_at: (i.voided_at as string | null) ?? null,
        customer: i.terceros, company: (comp.data as InvoiceDoc["company"]) ?? { name: "", nit: "" },
        lines: ((lines.data as Record<string, unknown>[]) ?? []).map((l) => ({
          description: String(l.description), code: null, quantity: Number(l.quantity), unit_price: Number(l.unit_price),
          discount_pct: Number(l.discount_pct), vat: l.vat as VatCode, total: Number(l.total),
        })),
      });
    })();
    return () => {
      active = false;
    };
  }, [companyId, invoiceId]);

  return (
    <main className="sc-page">
      <div className="sc-noprint flex flex-wrap items-center gap-2">
        <Link href={`/companies/${companyId}/ventas/facturas/${invoiceId}`} className="sc-crumb">
          ‹ Volver a la factura
        </Link>
        <span className="ml-auto">
          <PrintButton
            companyId={companyId}
            module="ventas"
            title={doc ? `Factura ${doc.number}` : "Factura"}
            detail={doc ? [doc.customer?.name, money(doc.total)].filter(Boolean).join(" · ") : null}
            className="sc-btn-primary"
            disabled={!doc}
          >
            Imprimir o guardar PDF
          </PrintButton>
        </span>
      </div>
      {error && <p className="text-red-700">{error}</p>}
      {doc ? <InvoiceDocument doc={doc} /> : !error && <p className="text-gray-600">Cargando…</p>}
    </main>
  );
}
