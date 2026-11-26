"use client";

// Formulario de factura de venta (nueva o borrador). Calcula IVA, retenciones y el asiento
// mientras se escribe; el servidor vuelve a calcular todo al guardar.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { NO_TAX, missingMessage, ratePct, retentionOn } from "@/lib/tax/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { todayBogota } from "@/lib/payroll/dates";
import {
  NO_RETENTIONS,
  VAT_OPTIONS,
  addDays,
  calculateInvoice,
  invoiceEntry,
  nextInvoiceNumber,
  shortDate,
  suggestRetentions,
  type InvoiceLineInput,
  type RetentionChoice,
  type VatCode,
  type Withholding,
} from "@/lib/ventas/calc";
import InfoTip from "@/components/info-tip";
import { EntryTable, TotalsBox, docText } from "@/components/ventas-ui";
import { Icon } from "@/components/icons";
import { saveSalesInvoice } from "../actions";
import type { Tercero } from "../../terceros/terceros-client";
import type { Product } from "../../productos/productos-client";

type Treasury = { id: string; name: string; kind: string };
type EditLine = {
  key: string;
  productId: string; // "" = línea libre
  description: string;
  kind: "producto" | "servicio";
  withholding: Withholding;
  incomeAccount: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  vat: VatCode;
};

let seq = 0;
const newKey = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
const emptyLine = (): EditLine => ({
  key: newKey(),
  productId: "",
  description: "",
  kind: "producto",
  withholding: "compras",
  incomeAccount: "4135",
  quantity: "1",
  unitPrice: "",
  discountPct: "0",
  vat: "19",
});
const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const TERMS = [0, 8, 15, 30, 45, 60, 90];

export default function FacturaForm({ companyId, invoiceId }: { companyId: string; invoiceId: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [customers, setCustomers] = useState<Tercero[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [owed, setOwed] = useState<Record<string, number>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);

  const [terceroId, setTerceroId] = useState("");
  const [number, setNumber] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [paymentForm, setPaymentForm] = useState<"credito" | "contado">("credito");
  const [termDays, setTermDays] = useState(30);
  const [treasuryId, setTreasuryId] = useState("");
  const [method, setMethod] = useState("efectivo");
  const [isOpening, setIsOpening] = useState(false);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<EditLine[]>([emptyLine()]);
  const [choice, setChoice] = useState<RetentionChoice>(NO_RETENTIONS);
  const [touched, setTouched] = useState(false);
  const [icaRate, setIcaRate] = useState("");
  const [showEntry, setShowEntry] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { table: taxTable, error: taxError } = useTaxTable();

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [cus, prod, tr, inv, last, mem, cur, curLines] = await Promise.all([
      supabase.from("terceros").select("*").eq("company_id", companyId).eq("is_customer", true).order("name"),
      supabase.from("products").select("*, inventory_items(quantity, avg_cost)").eq("company_id", companyId).eq("is_active", true).order("name"),
      supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
      supabase.from("sales_invoices").select("tercero_id, net_total, paid").eq("company_id", companyId).eq("status", "posted"),
      supabase.from("sales_invoices").select("number").eq("company_id", companyId).neq("status", "voided").order("created_at", { ascending: false }).limit(1),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      invoiceId
        ? supabase.from("sales_invoices").select("*").eq("id", invoiceId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      invoiceId
        ? supabase.from("sales_invoice_lines").select("*").eq("invoice_id", invoiceId).order("position")
        : Promise.resolve({ data: [], error: null }),
    ]);
    return { cus, prod, tr, inv, last, cur, curLines, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    setCustomers((res.cus.data as Tercero[]) ?? []);
    setProducts(((res.prod.data as Product[]) ?? []).map((p) => ({ ...p, price: Number(p.price) })));
    const tr = (res.tr.data as Treasury[]) ?? [];
    setTreasury(tr);
    setTreasuryId((prev) => prev || tr[0]?.id || "");
    const o: Record<string, number> = {};
    for (const i of res.inv.data ?? []) o[i.tercero_id] = (o[i.tercero_id] ?? 0) + Number(i.net_total) - Number(i.paid);
    setOwed(o);
    setCanWrite(res.role === "owner" || res.role === "accountant");
    const cur = res.cur.data as Record<string, unknown> | null;
    if (invoiceId && cur) {
      if (cur.status !== "draft") {
        setLocked("Esta factura ya está contabilizada. Para cambiarla, anúlala y regístrala de nuevo.");
      }
      setTerceroId(String(cur.tercero_id));
      setNumber(String(cur.number));
      setIssueDate(String(cur.issue_date));
      setPaymentForm(cur.payment_form as "credito" | "contado");
      setTermDays(Number(cur.term_days));
      setIsOpening(Boolean(cur.is_opening));
      setNotes(String(cur.notes ?? ""));
      const r = cur as unknown as Record<string, number>;
      setChoice({
        goods: Number(r.ret_goods) > 0,
        services: Number(r.ret_services) > 0,
        fees: Number(r.ret_fees) > 0,
        vat: Number(r.ret_vat) > 0,
        ica: Number(r.ret_ica) > 0,
        icaRate: Number(r.ica_rate) || 0,
      });
      setIcaRate(Number(r.ica_rate) ? String(Number(r.ica_rate)) : "");
      setTouched(true);
      const ls = ((res.curLines.data as Record<string, unknown>[]) ?? []).map((l) => ({
        key: newKey(),
        productId: (l.product_id as string | null) ?? "",
        description: String(l.description),
        kind: l.kind as "producto" | "servicio",
        withholding: l.withholding as Withholding,
        incomeAccount: String(l.income_account),
        quantity: String(Number(l.quantity)),
        unitPrice: String(Math.round(Number(l.unit_price))),
        discountPct: String(Number(l.discount_pct)),
        vat: l.vat as VatCode,
      }));
      if (ls.length) setLines(ls);
    } else if (invoiceId) {
      setLocked("No encontramos esta factura.");
    } else {
      setNumber((n) => n || nextInvoiceNumber((res.last.data?.[0]?.number as string | undefined) ?? null));
    }
    setLoaded(true);
  }

  useEffect(() => {
    let active = true;
    fetchAll().then((res) => {
      if (active) apply(res);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, invoiceId]);

  const customer = customers.find((c) => c.id === terceroId) ?? null;
  // Bases y tarifas de retención vigentes en la fecha de la factura (parámetros tributarios)
  const ret = taxTable ? retentionOn(taxTable, ISO_OK(issueDate) ? issueDate : today) : null;
  const tax = ret?.tax ?? NO_TAX;
  const parsed: InvoiceLineInput[] = lines.map((l) => ({
    productId: l.productId || null,
    description: l.description,
    kind: l.kind,
    withholding: l.withholding,
    incomeAccount: l.incomeAccount,
    quantity: toNumber(l.quantity),
    unitPrice: toNumber(l.unitPrice),
    discountPct: toNumber(l.discountPct),
    vat: l.vat,
  }));
  const pre = calculateInvoice(parsed, NO_RETENTIONS, tax);
  const icaNumber = toNumber(icaRate);
  const effective: RetentionChoice = touched
    ? { ...choice, icaRate: icaNumber }
    : suggestRetentions(customer ? { withholdsIncome: customer.withholds_income, responsibilities: customer.responsibilities } : null, pre.bases, pre.vat, tax, icaNumber);
  const calc = calculateInvoice(parsed, effective, tax);
  // Freno: sin la UVT o las reglas de la fecha no se guarda una factura con retención en la fuente
  const taxBlock = taxError
    ? `${taxError}. Vuelve a cargar la página.`
    : ret && ret.missing.length > 0 && (effective.goods || effective.services || effective.fees)
      ? `${missingMessage(ret.missing, ret.year)} Las facturas sin retención sí se pueden guardar.`
      : null;
  const taxWait = !taxTable || !!taxBlock;
  const dueDate = paymentForm === "contado" || !ISO_OK(issueDate) ? issueDate : addDays(issueDate, termDays);
  const entry = invoiceEntry(calc, customer?.name ?? "cliente");

  function selectCustomer(id: string) {
    setTerceroId(id);
    const c = customers.find((x) => x.id === id);
    if (c && !isOpening) {
      setPaymentForm(c.payment_term_days > 0 ? "credito" : "contado");
      setTermDays(c.payment_term_days > 0 ? c.payment_term_days : 30);
    }
    setTouched(false);
  }

  function toggleRet(k: "goods" | "services" | "fees" | "vat" | "ica", v: boolean) {
    setChoice({ ...effective, [k]: v });
    setTouched(true);
  }

  function updateLine(key: string, patch: Partial<EditLine>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function pickProduct(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) {
      updateLine(key, { productId: "", description: "" });
      return;
    }
    updateLine(key, {
      productId: p.id,
      description: p.name,
      kind: p.kind,
      withholding: p.withholding,
      incomeAccount: p.income_account,
      unitPrice: String(Math.round(p.price)),
      vat: p.vat,
    });
  }

  function setLineKind(key: string, kind: "producto" | "servicio") {
    updateLine(key, { kind, withholding: kind === "servicio" ? "servicios" : "compras", incomeAccount: kind === "servicio" ? "4155" : "4135" });
  }

  async function handleSave(post: boolean) {
    setError(null);
    if (!terceroId) return setError("Elige el cliente");
    if (!number.trim()) return setError("Escribe el número de la factura");
    if (!ISO_OK(issueDate)) return setError("Revisa la fecha");
    if (lines.some((l) => !l.description.trim())) return setError("Cada línea necesita un producto o una descripción");
    if (calc.total <= 0) return setError("La factura no tiene valor");
    if (post && paymentForm === "contado" && !isOpening && !treasuryId) return setError("Elige la cuenta donde entró el dinero");
    if (taxBlock) return setError(taxBlock);
    if (!taxTable) return setError("Espera un momento: estamos cargando los valores tributarios");
    setSaving(true);
    const res = await saveSalesInvoice({
      companyId,
      invoiceId,
      terceroId,
      number,
      issueDate,
      termDays: paymentForm === "contado" ? 0 : termDays,
      paymentForm: isOpening ? "credito" : paymentForm,
      isOpening,
      notes,
      retentions: effective,
      lines: parsed,
    });
    if (res.error || !res.invoiceId) {
      setSaving(false);
      setError(res.error ?? "No se pudo guardar");
      return;
    }
    if (post) {
      const supabase = createSupabaseBrowserClient();
      const { error: postError } = await supabase.rpc("post_sales_invoice", {
        p_invoice_id: res.invoiceId,
        p_treasury_id: paymentForm === "contado" && !isOpening ? treasuryId : null,
        p_method: method,
      });
      if (postError) {
        setSaving(false);
        router.push(`/companies/${companyId}/ventas/facturas/${res.invoiceId}?aviso=${encodeURIComponent(postError.message)}`);
        return;
      }
    }
    router.push(`/companies/${companyId}/ventas/facturas/${res.invoiceId}`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver las ventas, pero no registrar facturas.</p>
      </main>
    );
  }
  if (locked) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">{locked}</p>
        {invoiceId && (
          <Link href={`/companies/${companyId}/ventas/facturas/${invoiceId}`} className="sc-btn w-fit">
            Ver la factura
          </Link>
        )}
      </main>
    );
  }

  const productOptions = (
    <>
      <option value="">Otro: escribir la descripción</option>
      {products.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.code ? ` · ${p.code}` : ""}
        </option>
      ))}
    </>
  );

  const retRows: { key: "goods" | "services" | "fees"; base: number; min: number; label: string; amount: number }[] = (
    [
      { key: "goods", base: calc.bases.goods, min: calc.thresholds.goods, label: `Retención en la fuente · compras ${ratePct(tax.rules.compras)}`, amount: calc.ret.goods },
      { key: "services", base: calc.bases.services, min: calc.thresholds.services, label: `Retención en la fuente · servicios ${ratePct(tax.rules.servicios)}`, amount: calc.ret.services },
      { key: "fees", base: calc.bases.fees, min: calc.thresholds.fees, label: `Retención en la fuente · honorarios ${ratePct(tax.rules.honorarios)}`, amount: calc.ret.fees },
    ] as const
  ).filter((r) => r.base > 0);

  return (
    <main className="sc-page sc-page-wide">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">{invoiceId ? "Editar factura de venta" : "Nueva factura de venta"}</h1>
        <p className="text-sm text-gray-600">El IVA, las retenciones y los totales se calculan mientras escribes.</p>
      </header>
      <p className="sc-alert text-sm">
        Mientras activamos la facturación electrónica, registra aquí la factura que ya emitiste en tu proveedor o en el portal de
        la DIAN, con el mismo número. SimplyCount hace el asiento y la suma a tu cartera.
      </p>

      {loaded && customers.length === 0 && (
        <p className="sc-alert text-sm">
          Primero crea al menos un cliente en <Link href={`/companies/${companyId}/terceros`} className="underline">Terceros</Link>.
        </p>
      )}

      <div className="sc-form-layout">
        <div className="sc-form-main">
          <section className="sc-card" aria-labelledby="h-datos">
            <h2 id="h-datos" className="sc-h2">
              Datos de la factura
            </h2>
            <div className="sc-form-grid mt-3">
              <label className="sc-form-field span-2">
                Cliente
                <select className="sc-input" value={terceroId} onChange={(e) => selectCustomer(e.target.value)}>
                  <option value="">Elige un cliente</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {docText(c)}
                    </option>
                  ))}
                </select>
                {customer && (
                  <small>
                    {customer.vat_responsible ? "Responsable de IVA" : "No responsable de IVA"}
                    {customer.withholds_income ? " · te practica retención en la fuente" : ""}
                    {customer.payment_term_days > 0 ? ` · plazo habitual ${customer.payment_term_days} días` : " · de contado"} ·{" "}
                    <Link href={`/companies/${companyId}/terceros`} className="underline">
                      ver datos
                    </Link>
                  </small>
                )}
              </label>
              <label className="sc-form-field">
                <span>
                  Número de la factura
                  <InfoTip>El mismo número de tu factura electrónica (prefijo y consecutivo), para que todo cuadre con la DIAN.</InfoTip>
                </span>
                <input className="sc-input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Ej.: FE 1048" />
              </label>
              <label className="sc-form-field">
                Fecha
                <input className="sc-input" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </label>
              <div className="sc-form-field span-2">
                <span>Forma de pago</span>
                <div className="sc-seg" role="group" aria-label="Forma de pago">
                  <button type="button" aria-pressed={paymentForm === "credito"} onClick={() => setPaymentForm("credito")}>
                    A crédito
                  </button>
                  <button type="button" aria-pressed={paymentForm === "contado"} disabled={isOpening} onClick={() => setPaymentForm("contado")}>
                    De contado
                  </button>
                </div>
              </div>
              {paymentForm === "credito" ? (
                <>
                  <label className="sc-form-field">
                    Plazo
                    <select className="sc-input" value={termDays} onChange={(e) => setTermDays(Number(e.target.value))}>
                      {[...new Set([...TERMS, termDays])].sort((a, b) => a - b).filter((t) => t > 0).map((t) => (
                        <option key={t} value={t}>
                          {t} días
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="sc-form-field">
                    Vence
                    <input className="sc-input sc-readonly" value={ISO_OK(dueDate) ? shortDate(dueDate) : ""} readOnly aria-readonly="true" />
                  </label>
                </>
              ) : (
                <>
                  <label className="sc-form-field">
                    Cuenta donde entró el dinero
                    <select className="sc-input" value={treasuryId} onChange={(e) => setTreasuryId(e.target.value)}>
                      {treasury.length === 0 && <option value="">Crea una cuenta en Tesorería</option>}
                      {treasury.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="sc-form-field">
                    Medio de pago
                    <select className="sc-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="efectivo">Efectivo</option>
                      <option value="transferencia">Transferencia</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="otro">Otro</option>
                    </select>
                  </label>
                </>
              )}
              <label className="sc-form-field">
                Lo que ya te debe este cliente
                <input className="sc-input sc-readonly" value={money(owed[terceroId] ?? 0)} readOnly aria-readonly="true" />
              </label>
              <label className="sc-chip span-all w-fit">
                <input
                  type="checkbox"
                  checked={isOpening}
                  onChange={(e) => {
                    setIsOpening(e.target.checked);
                    if (e.target.checked) setPaymentForm("credito");
                  }}
                />
                Es una factura anterior que ya está en mis saldos iniciales
                <InfoTip>
                  No crea el asiento de la venta, porque ese valor ya está en tus saldos iniciales. Solo entra a la cartera para que
                  registres su cobro.
                </InfoTip>
              </label>
            </div>
          </section>

          <section className="sc-card">
            <div className="sc-head-row mb-2">
              <h2 className="sc-h2">Productos y servicios</h2>
              <Link href={`/companies/${companyId}/productos`} className="sc-link-btn">
                Ver catálogo
              </Link>
            </div>

            {/* Escritorio: tabla */}
            <div className="sc-table-box sc-only-desktop">
              <table className="sc-items">
                <thead>
                  <tr>
                    <th className="text-left">Producto o servicio</th>
                    <th className="text-right">Cant.</th>
                    <th className="text-right">Precio</th>
                    <th className="text-right">Desc. %</th>
                    <th className="text-left">IVA</th>
                    <th className="text-right">Total</th>
                    <th>
                      <span className="sr-only">Quitar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const a = calc.lines[i];
                    return (
                      <tr key={l.key}>
                        <td className="w-full min-w-52">
                          <select className="sc-input w-full" aria-label={`Producto, línea ${i + 1}`} value={l.productId} onChange={(e) => pickProduct(l.key, e.target.value)}>
                            {productOptions}
                          </select>
                          <StockHint product={products.find((x) => x.id === l.productId)} quantity={toNumber(l.quantity)} />
                          {!l.productId && (
                            <span className="mt-1 flex gap-1">
                              <input className="sc-input" placeholder="Descripción" aria-label={`Descripción, línea ${i + 1}`} value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} />
                              <select className="sc-input w-32" aria-label={`Tipo, línea ${i + 1}`} value={l.kind} onChange={(e) => setLineKind(l.key, e.target.value as "producto" | "servicio")}>
                                <option value="producto">Producto</option>
                                <option value="servicio">Servicio</option>
                              </select>
                            </span>
                          )}
                        </td>
                        <td className="num">
                          <input className="sc-input w-16" inputMode="decimal" aria-label={`Cantidad, línea ${i + 1}`} value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} />
                        </td>
                        <td className="num">
                          <input className="sc-input w-28" inputMode="numeric" aria-label={`Precio unitario, línea ${i + 1}`} value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} />
                        </td>
                        <td className="num">
                          <input className="sc-input w-14" inputMode="decimal" aria-label={`Descuento, línea ${i + 1}`} value={l.discountPct} onChange={(e) => updateLine(l.key, { discountPct: e.target.value })} />
                        </td>
                        <td>
                          <select className="sc-input w-24" aria-label={`IVA, línea ${i + 1}`} value={l.vat} onChange={(e) => updateLine(l.key, { vat: e.target.value as VatCode })}>
                            {VAT_OPTIONS.map((o) => (
                              <option key={o.code} value={o.code}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="num">
                          <strong>{money(a?.total ?? 0)}</strong>
                        </td>
                        <td className="text-right">
                          <button type="button" className="sc-icon-btn" aria-label={`Quitar línea ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Celular: una tarjeta por línea */}
            <div className="sc-only-mobile flex flex-col gap-2">
              {lines.map((l, i) => {
                const a = calc.lines[i];
                return (
                  <div key={l.key} className="sc-item-card">
                    <header>
                      <select className="sc-input w-full" aria-label={`Producto, línea ${i + 1}`} value={l.productId} onChange={(e) => pickProduct(l.key, e.target.value)}>
                        {productOptions}
                      </select>
                      <button type="button" className="sc-icon-btn shrink-0" aria-label={`Quitar línea ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                        </svg>
                      </button>
                    </header>
                    {!l.productId && (
                      <input className="sc-input" placeholder="Descripción" aria-label={`Descripción, línea ${i + 1}`} value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} />
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      <label className="sc-form-field">
                        Cantidad
                        <input className="sc-input" inputMode="decimal" value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} />
                      </label>
                      <label className="sc-form-field">
                        Precio
                        <input className="sc-input" inputMode="numeric" value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} />
                      </label>
                      <label className="sc-form-field">
                        IVA
                        <select className="sc-input" value={l.vat} onChange={(e) => updateLine(l.key, { vat: e.target.value as VatCode })}>
                          {VAT_OPTIONS.map((o) => (
                            <option key={o.code} value={o.code}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <span className="flex items-baseline justify-between">
                      <small>{l.kind === "servicio" ? "Servicio" : "Producto"}{toNumber(l.discountPct) ? ` · desc. ${l.discountPct} %` : ""}</small>
                      <strong>{money(a?.total ?? 0)}</strong>
                    </span>
                  </div>
                );
              })}
            </div>

            <button type="button" className="sc-btn-tonal mt-3" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
              <Icon name="plus" size={18} />
              Agregar línea
            </button>
          </section>

            <section className="sc-card">
              <h2 className="sc-h2">
                Retenciones que te practica el cliente
                <InfoTip>
                  Si tu cliente es agente de retención, al pagarte se queda con este valor y lo paga a la DIAN a tu nombre. No lo pierdes: lo
                  descuentas de tu impuesto de renta.
                </InfoTip>
              </h2>
              <div className="mt-2">
                {retRows.map((r) => (
                  <label key={r.key} className="sc-checkrow">
                    <input type="checkbox" checked={effective[r.key]} onChange={(e) => toggleRet(r.key, e.target.checked)} />
                    <span>
                      {r.label}
                      <small>
                        Sobre {money(r.base)}
                        {r.min > 0 ? (r.base >= r.min ? `. Aplica desde ${money(r.min)}.` : `. No aplica: la base es menor a ${money(r.min)}.`) : "."}
                      </small>
                    </span>
                    <strong>{money(r.amount)}</strong>
                  </label>
                ))}
                {calc.vat > 0 && (
                  <label className="sc-checkrow">
                    <input type="checkbox" checked={effective.vat} onChange={(e) => toggleRet("vat", e.target.checked)} />
                    <span>
                      Retención de IVA 15 %
                      <small>Solo si el cliente es gran contribuyente o agente de retención de IVA.</small>
                    </span>
                    <strong>{money(calc.ret.vat)}</strong>
                  </label>
                )}
                <div className="sc-checkrow">
                  <input type="checkbox" aria-label="Retención de ICA" checked={effective.ica} onChange={(e) => toggleRet("ica", e.target.checked)} />
                  <span>
                    Retención de ICA
                    <small>Tarifa por mil según el municipio y tu actividad.</small>
                    {effective.ica && (
                      <span className="mt-1 flex items-center gap-2 text-sm">
                        <input className="sc-input w-24" inputMode="decimal" aria-label="Tarifa de ICA por mil" value={icaRate} onChange={(e) => setIcaRate(e.target.value)} placeholder="Ej.: 7" />
                        por mil
                      </span>
                    )}
                  </span>
                  <strong>{money(calc.ret.ica)}</strong>
                </div>
                {retRows.length === 0 && calc.vat === 0 && <p className="sc-note">Agrega productos para ver las retenciones.</p>}
              </div>
              <p className="sc-note mt-2">SimplyCount las propone con los datos del cliente y del producto; puedes cambiarlas.</p>
              <label className="sc-form-field mt-4">
                Observaciones para el cliente (opcional)
                <textarea className="sc-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: orden de compra 4521" />
              </label>
            </section>

          <section className="sc-card">
            <div className="sc-head-row">
              <h2 className="sc-h2">
                Así quedará el asiento
                <InfoTip>Se crea solo al guardar y contabilizar. No tienes que hacerlo a mano; si anulas la factura, se reversa.</InfoTip>
              </h2>
              <button type="button" className="sc-link-btn sc-only-mobile" onClick={() => setShowEntry((v) => !v)} aria-expanded={showEntry}>
                {showEntry ? "Ocultar" : "Ver"}
              </button>
            </div>
            <div className={showEntry ? "mt-2" : "mt-2 sc-hide-mobile"}>
              {isOpening ? (
                <p className="text-sm text-gray-600">Esta factura no crea asiento: su valor ya está en tus saldos iniciales.</p>
              ) : (
                <EntryTable rows={entry} />
              )}
            </div>
          </section>
        </div>

        {/* Resumen fijo a la derecha (pantallas anchas); en las demás, la barra de abajo */}
        <aside className="sc-form-aside" aria-label="Resumen de la factura">
          <section className="sc-card">
            <h2 className="sc-h2">Resumen</h2>
            <div className="mt-2">
              <TotalsBox
                rows={[
                  { label: "Subtotal", value: calc.subtotal },
                  { label: "Descuentos", value: calc.discount, negative: true },
                  ...calc.vatByRate.filter((v) => v.vat > 0).map((v) => ({ label: `IVA ${v.rate} %`, value: v.vat })),
                  { label: "Total de la factura", value: calc.total, kind: "total" as const },
                  { label: "Retenciones", value: calc.ret.total, negative: true },
                  { label: "Valor a recibir", value: calc.net, kind: "net" as const },
                ]}
              />
            </div>
            <div className="sc-from-wide mt-4 flex-col gap-2">
              <button type="button" className="sc-btn-primary sc-btn-block" disabled={saving || !loaded || taxWait} onClick={() => handleSave(true)}>
                {saving ? "Guardando..." : "Guardar y contabilizar"}
              </button>
              <button type="button" className="sc-btn sc-btn-block" disabled={saving || !loaded || taxWait} onClick={() => handleSave(false)}>
                Guardar borrador
              </button>
              {error && <p className="text-sm text-red-700">{error}</p>}
            </div>
            {taxBlock && (
              <p className="sc-alert mt-3 text-sm" data-tone="warn" role="status">
                {taxBlock}
              </p>
            )}
            <p className="sc-note mt-3">El valor a recibir es lo que queda por cobrar en la cartera.</p>
          </section>
        </aside>
      </div>

      {error && <p className="sc-below-wide text-red-700">{error}</p>}
      {taxBlock && (
        <p className="sc-below-wide sc-alert text-sm" data-tone="warn" role="status">
          {taxBlock}
        </p>
      )}

      <section className="sc-paybar sc-below-wide" aria-label="Totales de la factura">
        <div className="sc-paybar-extra">
          <small>Total de la factura</small>
          <strong>{money(calc.total)}</strong>
        </div>
        <div className="sc-paybar-extra">
          <small>Retenciones</small>
          <strong>{money(calc.ret.total)}</strong>
        </div>
        <div>
          <small>Valor a recibir</small>
          <strong>{money(calc.net)}</strong>
        </div>
        <span className="sc-paybar-actions">
          <button type="button" className="sc-btn" disabled={saving || !loaded || taxWait} onClick={() => handleSave(false)}>
            Guardar borrador
          </button>
          <button type="button" className="sc-btn-primary" disabled={saving || !loaded || taxWait} onClick={() => handleSave(true)}>
            {saving ? "Guardando..." : "Guardar y contabilizar"}
          </button>
        </span>
      </section>
    </main>
  );
}

// Cuánto hay en inventario del producto (y aviso si la factura pide más)
function StockHint({ product, quantity }: { product: Product | undefined; quantity: number }) {
  if (!product?.track_stock) return null;
  const it = Array.isArray(product.inventory_items) ? product.inventory_items[0] : product.inventory_items;
  const qty = Number(it?.quantity ?? 0);
  return (
    <small className={`mt-1 block ${quantity > qty ? "text-red-700" : "text-gray-600"}`}>
      {quantity > qty ? `Solo tienes ${qty.toLocaleString("es-CO")} en inventario: registra la compra antes de contabilizar` : `En inventario: ${qty.toLocaleString("es-CO")}`}
    </small>
  );
}

function ISO_OK(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}
