"use client";

// Detalle de una factura de proveedor: líneas, totales, pagos, asiento y acciones (contabilizar,
// pagar, editar, borrar o anular).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { daysBetween, shortDate, type EntryRow } from "@/lib/ventas/calc";
import { PURCHASE_WITHHOLDING, paymentLabel, purchaseLabel, purchaseState } from "@/lib/compras/calc";
import { SummaryStrip } from "@/components/panel";
import { EntryTable, METHOD_LABEL, StatusTag, TotalsBox, docText } from "@/components/ventas-ui";
import { PAY_METHODS, PurchaseTag, type Treasury } from "../../shared";

type Doc = Record<string, unknown> & {
  id: string;
  number: number;
  supplier_number: string;
  status: "draft" | "posted" | "voided";
  issue_date: string;
  due_date: string;
  payment_form: "credito" | "contado";
  is_opening: boolean;
  subtotal: number;
  discount: number;
  base: number;
  vat: number;
  total: number;
  ret_goods: number;
  ret_services: number;
  ret_fees: number;
  ret_rent: number;
  ret_vat: number;
  ret_ica: number;
  net_total: number;
  paid: number;
  vat_deductible: boolean;
  notes: string | null;
  journal_entry_id: string | null;
  created_at: string;
  posted_at: string | null;
  voided_at: string | null;
  terceros: { id: string; name: string; doc_type: string; doc_number: string; check_digit: number | null; email: string | null } | null;
};
type Line = { id: string; line_type: "inventario" | "gasto"; description: string; account_code: string; account_name: string; quantity: number; unit_price: number; discount_pct: number; vat: string; base: number; vat_amount: number; total: number };
type Payment = { amount: number; supplier_payments: { id: string; number: number; payment_date: string; method: string; status: string } | null };

const NUMS = ["subtotal", "discount", "base", "vat", "total", "ret_goods", "ret_services", "ret_fees", "ret_rent", "ret_vat", "ret_ica", "net_total", "paid"] as const;

export default function CompraClient({ companyId, invoiceId, notice }: { companyId: string; invoiceId: string; notice: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [pays, setPays] = useState<Payment[]>([]);
  const [entry, setEntry] = useState<EntryRow[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [treasuryId, setTreasuryId] = useState("");
  const [method, setMethod] = useState("transferencia");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(notice);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ls, ap, tr, mem] = await Promise.all([
        supabase.from("purchase_invoices").select("*, terceros(id, name, doc_type, doc_number, check_digit, email)").eq("id", invoiceId).maybeSingle(),
        supabase.from("purchase_invoice_lines").select("*").eq("invoice_id", invoiceId).order("position"),
        supabase.from("supplier_payment_applications").select("amount, supplier_payments(id, number, payment_date, method, status)").eq("invoice_id", invoiceId),
        supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      let jl: EntryRow[] = [];
      const d = inv.data as Doc | null;
      if (d?.journal_entry_id) {
        const res = await supabase.from("journal_lines").select("debit, credit, accounts(code, name)").eq("entry_id", d.journal_entry_id);
        jl = ((res.data as unknown as { debit: number; credit: number; accounts: { code: string; name: string } | null }[]) ?? [])
          .map((l) => ({ code: l.accounts?.code ?? "", name: l.accounts?.name ?? "", debit: Number(l.debit), credit: Number(l.credit) }))
          .sort((a, b) => (b.debit > 0 ? 1 : 0) - (a.debit > 0 ? 1 : 0) || a.code.localeCompare(b.code));
      }
      if (!active) return;
      if (d) {
        const n = { ...d } as Doc;
        for (const k of NUMS) (n as Record<string, unknown>)[k] = Number(d[k]);
        n.number = Number(d.number);
        setDoc(n);
      }
      setLines(((ls.data as Line[]) ?? []).map((l) => ({ ...l, quantity: Number(l.quantity), unit_price: Number(l.unit_price), discount_pct: Number(l.discount_pct), base: Number(l.base), vat_amount: Number(l.vat_amount), total: Number(l.total) })));
      setPays(((ap.data as unknown as Payment[]) ?? []).map((p) => ({ ...p, amount: Number(p.amount) })));
      setEntry(jl);
      const trs = (tr.data as Treasury[]) ?? [];
      setTreasury(trs);
      setTreasuryId((prev) => prev || trs.find((t) => t.kind !== "caja")?.id || trs[0]?.id || "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, invoiceId, reload]);

  async function rpc(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) {
      setError(e.message);
      return false;
    }
    setStatus(ok);
    setReload((n) => n + 1);
    return true;
  }

  if (!loaded) return <main className="sc-page sc-page-wide"><p className="text-sm text-gray-600">Cargando…</p></main>;
  if (!doc) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">No encontramos esta factura de proveedor.</p>
      </main>
    );
  }

  const base = `/companies/${companyId}/compras`;
  const state = purchaseState(doc, today);
  const balance = doc.net_total - doc.paid;
  const dueIn = daysBetween(today, doc.due_date);
  const rets = doc.total - doc.net_total;
  const retRows = [
    { label: `Retención en la fuente · ${PURCHASE_WITHHOLDING.compras.label}`, value: doc.ret_goods },
    { label: `Retención en la fuente · ${PURCHASE_WITHHOLDING.servicios.label}`, value: doc.ret_services },
    { label: `Retención en la fuente · ${PURCHASE_WITHHOLDING.honorarios.label}`, value: doc.ret_fees },
    { label: `Retención en la fuente · ${PURCHASE_WITHHOLDING.arrendamientos.label}`, value: doc.ret_rent },
    { label: "ReteIVA", value: doc.ret_vat },
    { label: "ReteICA", value: doc.ret_ica },
  ].filter((r) => r.value > 0);
  const history = [
    ...(doc.voided_at ? [{ label: "Anulada", at: doc.voided_at }] : []),
    ...(doc.posted_at ? [{ label: "Contabilizada", at: doc.posted_at }] : []),
    { label: "Registrada", at: doc.created_at },
  ];
  const t = doc.terceros;

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`${base}/facturas`} className="sc-crumb">
        ‹ Facturas de proveedor
      </Link>
      <header className="sc-head-row items-start">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl">Factura de proveedor {purchaseLabel(doc.number)}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
            {doc.status === "posted" && <StatusTag status="posted">Contabilizada</StatusTag>}
            <PurchaseTag state={state} />
            {doc.is_opening && <span className="sc-tag">Saldo inicial</span>}
            <span>
              {t?.name} · factura {doc.supplier_number} del {shortDate(doc.issue_date)} ·{" "}
              {doc.payment_form === "contado" ? "de contado" : `vence el ${shortDate(doc.due_date)}`}
            </span>
          </p>
        </div>
        {canWrite && (
          <span className="flex flex-wrap gap-2">
            {doc.status === "posted" && balance > 0 && (
              <Link href={`${base}/pagos/nuevo?proveedor=${t?.id ?? ""}&factura=${doc.id}`} className="sc-btn-primary">
                Registrar pago
              </Link>
            )}
            {doc.status === "draft" && (
              <>
                <Link href={`${base}/facturas/${doc.id}/editar`} className="sc-btn">
                  Editar
                </Link>
                <button
                  type="button"
                  className="sc-btn-warn"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm("¿Borrar este borrador? No se puede deshacer.")) return;
                    setBusy(true);
                    const { error: e } = await createSupabaseBrowserClient().rpc("delete_purchase_invoice", { p_invoice_id: doc.id });
                    setBusy(false);
                    if (e) return setError(e.message);
                    router.push(`${base}/facturas`);
                  }}
                >
                  Borrar
                </button>
              </>
            )}
            {doc.status === "posted" && (
              <button
                type="button"
                className="sc-btn-warn"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`¿Anular ${purchaseLabel(doc.number)}? Se crea el asiento inverso${lines.some((l) => l.line_type === "inventario") ? " y la mercancía sale del inventario" : ""}.`)) return;
                  rpc("void_purchase_invoice", { p_invoice_id: doc.id, p_date: today }, "Factura anulada con su asiento inverso.");
                }}
              >
                Anular
              </button>
            )}
          </span>
        )}
      </header>
      {status && <p className="sc-alert" data-tone="ok">{status}</p>}
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}

      {doc.status === "draft" && canWrite && (
        <section className="sc-card flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h2 className="sc-h2">Esta factura está en borrador</h2>
            <p className="text-sm text-gray-600">No cuenta en lo que debes, en el inventario ni en los impuestos hasta que la contabilices.</p>
          </div>
          {doc.payment_form === "contado" && !doc.is_opening && (
            <>
              <label className="sc-form-field">
                Pagaste desde
                <select className="sc-input" value={treasuryId} onChange={(e) => setTreasuryId(e.target.value)}>
                  {treasury.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-form-field">
                Medio
                <select className="sc-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {PAY_METHODS.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <button
            type="button"
            className="sc-btn-primary"
            disabled={busy}
            onClick={() =>
              rpc(
                "post_purchase_invoice",
                { p_invoice_id: doc.id, p_treasury_id: doc.payment_form === "contado" && !doc.is_opening ? treasuryId : null, p_method: method },
                "Factura contabilizada.",
              )
            }
          >
            Contabilizar
          </button>
        </section>
      )}

      <SummaryStrip
        items={[
          { label: "Total de la factura", value: money(doc.total), icon: "file", tone: "indigo", hint: doc.vat_deductible ? `IVA descontable ${money(doc.vat)}` : "IVA incluido en el costo" },
          { label: "Retenciones", value: money(rets), icon: "down", tone: "lav", hint: rets ? "Las pagas tú a la DIAN" : "Sin retenciones" },
          { label: "Pagado", value: money(doc.paid), icon: "check-circle", tone: "mint", hint: pays.length ? `${pays.length} pago(s)` : "Sin pagos todavía" },
          {
            label: "Por pagar",
            value: money(doc.status === "voided" ? 0 : balance),
            icon: "clock",
            tone: doc.status === "posted" && balance > 0 && dueIn < 0 ? "coral" : "indigo",
            trend: doc.status === "posted" && balance > 0 && dueIn < 0 ? "bad" : undefined,
            hint: doc.status !== "posted" || balance <= 0 ? undefined : dueIn >= 0 ? `Vence en ${dueIn} día(s)` : `Venció hace ${-dueIn} día(s)`,
          },
        ]}
      />

      <div className="sc-doc-cols">
        <section className="sc-card">
          <div className="sc-head-row">
            <h2 className="sc-h2">Detalle</h2>
            {t && <span className="text-sm text-gray-600">{docText(t)}</span>}
          </div>
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Descripción</th>
                  <th className="text-left">Va a</th>
                  <th className="text-right">Cant.</th>
                  <th className="text-right">Costo</th>
                  <th className="text-right">IVA</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.description}
                      {l.discount_pct > 0 && <span className="sc-cell-sub">Descuento {l.discount_pct} %</span>}
                    </td>
                    <td>
                      {l.line_type === "inventario" ? "Inventario" : l.account_name}
                      <span className="sc-cell-sub">{l.account_code}</span>
                    </td>
                    <td className="text-right">{l.quantity.toLocaleString("es-CO")}</td>
                    <td className="text-right">{money(l.unit_price)}</td>
                    <td className="text-right">{l.vat_amount ? money(l.vat_amount) : "—"}</td>
                    <td className="text-right">
                      <strong>{money(l.total)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 ml-auto max-w-sm">
            <TotalsBox
              rows={[
                { label: "Subtotal", value: doc.subtotal },
                { label: "Descuentos", value: doc.discount, negative: true },
                { label: doc.vat_deductible ? "IVA descontable" : "IVA", value: doc.vat },
                { label: "Total", value: doc.total, kind: "total" },
                ...retRows.map((r) => ({ ...r, negative: true })),
                { label: "Le debes al proveedor", value: doc.net_total, kind: "net" },
              ]}
            />
          </div>
          {doc.notes && <p className="sc-note mt-3">Notas: {doc.notes}</p>}
        </section>
        <div className="sc-panel-col">
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Pagos</h3>
              </div>
            </header>
            {pays.length === 0 ? (
              <p className="text-sm text-gray-600">{doc.status === "posted" ? "Todavía no le has pagado esta factura." : "—"}</p>
            ) : (
              <ul className="sc-tl">
                {pays.map((p) => (
                  <li key={p.supplier_payments?.id}>
                    <span>
                      {paymentLabel(p.supplier_payments?.number ?? 0)} · {money(p.amount)}
                      {p.supplier_payments?.status === "voided" && " (anulado)"}
                      <small>
                        {shortDate(p.supplier_payments?.payment_date ?? "")} · {METHOD_LABEL[p.supplier_payments?.method ?? ""] ?? p.supplier_payments?.method}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Asiento contable</h3>
                <p>{doc.is_opening ? "Factura de saldos iniciales: no crea asiento" : entry.length ? "Lo creó la app al contabilizar" : "Se crea al contabilizar"}</p>
              </div>
            </header>
            {entry.length > 0 && <EntryTable rows={entry} compact />}
          </section>
          <section className="sc-panel-card">
            <header className="sc-panel-card-head">
              <div>
                <h3>Historial</h3>
              </div>
            </header>
            <ul className="sc-tl">
              {history.map((h) => (
                <li key={h.label}>
                  <span>
                    {h.label}
                    <small>{new Date(h.at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
