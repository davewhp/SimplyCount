"use client";

// Piezas comunes de Compras: filas de facturas de proveedor y su etiqueta de estado.
import { StatusTag } from "@/components/ventas-ui";
import { PURCHASE_STATE, type PurchaseState } from "@/lib/compras/calc";

export type PurchaseRow = {
  id: string;
  number: number;
  supplier_number: string;
  tercero_id: string;
  issue_date: string;
  due_date: string;
  payment_form: "credito" | "contado";
  status: "draft" | "posted" | "voided";
  base: number;
  vat: number;
  total: number;
  net_total: number;
  paid: number;
  is_opening: boolean;
  created_at: string;
};

export const PURCHASE_COLUMNS =
  "id, number, supplier_number, tercero_id, issue_date, due_date, payment_form, status, base, vat, total, net_total, paid, is_opening, created_at";

export function toPurchase(r: Record<string, unknown>): PurchaseRow {
  return {
    ...(r as unknown as PurchaseRow),
    number: Number(r.number),
    base: Number(r.base),
    vat: Number(r.vat),
    total: Number(r.total),
    net_total: Number(r.net_total),
    paid: Number(r.paid),
  };
}

export function PurchaseTag({ state }: { state: PurchaseState }) {
  const s = PURCHASE_STATE[state];
  return <StatusTag status={s.tag}>{s.label}</StatusTag>;
}

export type Treasury = { id: string; name: string; kind: string; accounts?: { code: string } | null };
export const PAY_METHODS = [
  { code: "transferencia", label: "Transferencia" },
  { code: "efectivo", label: "Efectivo" },
  { code: "cheque", label: "Cheque" },
  { code: "tarjeta", label: "Tarjeta" },
  { code: "otro", label: "Otro" },
];
