"use server";

// Acciones de ventas en el servidor. Al guardar una factura, el servidor recalcula líneas,
// IVA y retenciones (no confía en cifras enviadas por el navegador); la base de datos vuelve
// a calcular cada línea. Las bases y tarifas de retención son las vigentes en la fecha de la
// factura (parámetros tributarios); si faltan, una factura con retención no se guarda.
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { sendInvoiceEmail } from "@/lib/mailer";
import { money } from "@/lib/format";
import { loadTaxTable } from "@/lib/tax/load";
import { missingMessage, retentionOn } from "@/lib/tax/params";
import {
  INCOME_ACCOUNTS,
  VAT_OPTIONS,
  WITHHOLDING_OPTIONS,
  addDays,
  calculateInvoice,
  shortDate,
  type InvoiceLineInput,
  type RetentionChoice,
} from "@/lib/ventas/calc";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown, min = 0) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? n : NaN;
};

export type InvoiceInput = {
  companyId: string;
  invoiceId: string | null;
  terceroId: string;
  number: string;
  issueDate: string;
  termDays: number;
  paymentForm: "credito" | "contado";
  isOpening: boolean;
  notes: string;
  retentions: RetentionChoice;
  lines: InvoiceLineInput[];
};

export async function saveSalesInvoice(input: InvoiceInput): Promise<{ invoiceId?: string; error?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { error: "Debes iniciar sesión" };
  if (!ISO.test(input.issueDate)) return { error: "Revisa la fecha de la factura" };
  const number = input.number.trim();
  if (!number || number.length > 30) return { error: "Escribe el número de la factura" };
  const termDays = input.paymentForm === "contado" ? 0 : Math.min(365, Math.max(0, Math.round(num(input.termDays) || 0)));
  if (input.lines.length === 0) return { error: "Agrega al menos un producto o servicio" };

  const lines: InvoiceLineInput[] = [];
  for (const [i, l] of input.lines.entries()) {
    const quantity = num(l.quantity);
    const unitPrice = num(l.unitPrice);
    const discountPct = num(l.discountPct);
    if (!(quantity > 0) || !(unitPrice >= 0) || !(discountPct >= 0 && discountPct <= 100)) {
      return { error: `Revisa la cantidad, el precio y el descuento de la línea ${i + 1}` };
    }
    const description = String(l.description ?? "").trim().slice(0, 300);
    if (!description) return { error: `Escribe qué vendes en la línea ${i + 1}` };
    if (!VAT_OPTIONS.some((o) => o.code === l.vat)) return { error: `Elige el IVA de la línea ${i + 1}` };
    lines.push({
      productId: l.productId || null,
      description,
      kind: l.kind === "servicio" ? "servicio" : "producto",
      withholding: WITHHOLDING_OPTIONS.some((o) => o.code === l.withholding) ? l.withholding : "ninguna",
      incomeAccount: INCOME_ACCOUNTS.some((a) => a.code === l.incomeAccount) ? l.incomeAccount : "4135",
      quantity: Math.round(quantity * 10000) / 10000,
      unitPrice: Math.round(unitPrice),
      discountPct: Math.round(discountPct * 100) / 100,
      vat: l.vat,
    });
  }

  const r = input.retentions;
  const choice: RetentionChoice = {
    goods: !!r.goods,
    services: !!r.services,
    fees: !!r.fees,
    vat: !!r.vat,
    ica: !!r.ica,
    icaRate: Math.min(20, Math.max(0, num(r.icaRate) || 0)),
  };
  const { table, error: taxError } = await loadTaxTable(supabase);
  if (!table) return { error: taxError ?? "No se pudieron leer los parámetros tributarios" };
  const ret = retentionOn(table, input.issueDate);
  if (ret.missing.length > 0 && (choice.goods || choice.services || choice.fees)) {
    return { error: missingMessage(ret.missing, ret.year) };
  }
  const calc = calculateInvoice(lines, choice, ret.tax);

  const { data, error } = await supabase.rpc("save_sales_invoice", {
    p_company_id: input.companyId,
    p_invoice_id: input.invoiceId,
    p_header: {
      tercero_id: input.terceroId,
      number,
      issue_date: input.issueDate,
      due_date: addDays(input.issueDate, termDays),
      payment_form: input.isOpening ? "credito" : input.paymentForm,
      term_days: termDays,
      is_opening: input.isOpening,
      notes: input.notes,
      ret_goods: calc.ret.goods,
      ret_services: calc.ret.services,
      ret_fees: calc.ret.fees,
      ret_vat: calc.ret.vat,
      ret_ica: calc.ret.ica,
      ica_rate: choice.ica ? choice.icaRate : 0,
    },
    p_lines: calc.lines.map((l) => ({
      product_id: l.productId,
      description: l.description,
      kind: l.kind,
      withholding: l.withholding,
      income_account: l.incomeAccount,
      quantity: l.quantity,
      unit_price: l.unitPrice,
      discount_pct: l.discountPct,
      vat: l.vat,
    })),
  });
  if (error) {
    if (error.code === "23505") return { error: `Ya existe una factura con el número ${number}` };
    return { error: error.message };
  }
  return { invoiceId: data as string };
}

export async function emailInvoice(input: { companyId: string; invoiceId: string }): Promise<{ ok?: true; error?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { error: "Debes iniciar sesión" };
  const [invRes, linesRes, compRes] = await Promise.all([
    supabase
      .from("sales_invoices")
      .select("number, issue_date, due_date, total, net_total, paid, status, terceros(name, email)")
      .eq("id", input.invoiceId)
      .eq("company_id", input.companyId)
      .single(),
    supabase.from("sales_invoice_lines").select("description, quantity, total").eq("invoice_id", input.invoiceId).order("position"),
    supabase.from("companies").select("name").eq("id", input.companyId).single(),
  ]);
  if (invRes.error || !invRes.data) return { error: "No encontramos la factura" };
  const inv = invRes.data as unknown as {
    number: string; issue_date: string; due_date: string; total: number; net_total: number; paid: number; status: string;
    terceros: { name: string; email: string | null } | null;
  };
  if (inv.status !== "posted") return { error: "Solo se envían facturas contabilizadas" };
  const to = inv.terceros?.email;
  if (!to) return { error: "El cliente no tiene correo. Agrégalo en Terceros." };
  try {
    await sendInvoiceEmail({
      to,
      companyName: compRes.data?.name ?? "SimplyCount",
      customerName: inv.terceros?.name ?? "",
      number: inv.number,
      issueDate: shortDate(inv.issue_date),
      dueDate: shortDate(inv.due_date),
      total: money(Number(inv.total)),
      toPay: money(Number(inv.net_total)),
      balance: money(Number(inv.net_total) - Number(inv.paid)),
      lines: (linesRes.data ?? []).map((l) => ({
        description: l.description,
        quantity: Number(l.quantity).toLocaleString("es-CO"),
        total: money(Number(l.total)),
      })),
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo enviar el correo" };
  }
  return { ok: true };
}
