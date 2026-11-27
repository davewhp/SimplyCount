"use client";

// Formulario de factura de proveedor (nueva o borrador). Cada línea es mercancía para vender (entra al
// inventario) o un gasto (se elige en qué se fue). Calcula IVA, retenciones y el asiento mientras se
// escribe; la base de datos vuelve a calcular todo al guardar.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { NO_TAX, missingMessage, ratePct, retentionOn } from "@/lib/tax/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { todayBogota } from "@/lib/payroll/dates";
import { VAT_OPTIONS, addDays, shortDate, type VatCode } from "@/lib/ventas/calc";
import {
  EXPENSE_CATEGORIES,
  NO_PURCHASE_RET,
  PURCHASE_WITHHOLDING_OPTIONS,
  calculatePurchase,
  expenseName,
  purchaseEntry,
  suggestPurchaseRetentions,
  validAccount,
  type PurchaseLineInput,
  type PurchaseLineType,
  type PurchaseRetChoice,
  type PurchaseWithholding,
} from "@/lib/compras/calc";
import InfoTip from "@/components/info-tip";
import { EntryTable, TotalsBox } from "@/components/ventas-ui";
import { Icon } from "@/components/icons";
import { PAY_METHODS, type Treasury } from "./shared";

type Supplier = { id: string; name: string; responsibilities: string[]; vat_responsible: boolean; payment_term_days: number };
type StockProduct = { id: string; name: string; code: string | null; unit: string; vat: VatCode; qty: number; avg: number };
type EditLine = {
  key: string;
  lineType: PurchaseLineType;
  productId: string;
  category: string; // código de la categoría de gasto, "otra" o ""
  accountCode: string;
  accountName: string;
  description: string;
  withholding: PurchaseWithholding;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  vat: VatCode;
};

let seq = 0;
const newKey = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;
const emptyLine = (lineType: PurchaseLineType = "inventario"): EditLine => ({
  key: newKey(),
  lineType,
  productId: "",
  category: "",
  accountCode: lineType === "inventario" ? "1435" : "",
  accountName: "",
  description: "",
  withholding: lineType === "inventario" ? "compras" : "servicios",
  quantity: "1",
  unitPrice: "",
  discountPct: "0",
  vat: "19",
});
const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const ISO_OK = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const TERMS = [0, 8, 15, 30, 45, 60, 90];
const GROUPS = [...new Set(EXPENSE_CATEGORIES.map((c) => c.group))];

export default function CompraForm({ companyId, invoiceId }: { companyId: string; invoiceId: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [owed, setOwed] = useState<Record<string, number>>({});
  const [tax, setTax] = useState({ vatResponsible: true, withholdingAgent: true, largeTaxpayer: false });
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);

  const [supplierId, setSupplierId] = useState("");
  const [supplierNumber, setSupplierNumber] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [paymentForm, setPaymentForm] = useState<"credito" | "contado">("credito");
  const [termDays, setTermDays] = useState(30);
  const [treasuryId, setTreasuryId] = useState("");
  const [method, setMethod] = useState("transferencia");
  const [isOpening, setIsOpening] = useState(false);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<EditLine[]>([emptyLine()]);
  const [choice, setChoice] = useState<PurchaseRetChoice>(NO_PURCHASE_RET);
  const [touched, setTouched] = useState(false);
  const [icaRate, setIcaRate] = useState("");
  const [showEntry, setShowEntry] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { table: taxTable, error: taxError } = useTaxTable();

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [sup, prod, tr, inv, mem, comp, cur, curLines] = await Promise.all([
        supabase.from("terceros").select("id, name, responsibilities, vat_responsible, payment_term_days").eq("company_id", companyId).eq("is_supplier", true).order("name"),
        supabase.from("products").select("id, name, code, unit, vat, inventory_items(quantity, avg_cost)").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true).order("name"),
        supabase.from("treasury_accounts").select("id, name, kind").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("purchase_invoices").select("tercero_id, net_total, paid").eq("company_id", companyId).eq("status", "posted"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("vat_responsible, withholding_agent, large_taxpayer").eq("id", companyId).maybeSingle(),
        invoiceId ? supabase.from("purchase_invoices").select("*").eq("id", invoiceId).maybeSingle() : Promise.resolve({ data: null, error: null }),
        invoiceId ? supabase.from("purchase_invoice_lines").select("*").eq("invoice_id", invoiceId).order("position") : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      setSuppliers(((sup.data as Supplier[]) ?? []).map((s) => ({ ...s, responsibilities: s.responsibilities ?? [] })));
      setProducts(
        ((prod.data as Record<string, unknown>[]) ?? []).map((p) => {
          const it = (Array.isArray(p.inventory_items) ? p.inventory_items[0] : p.inventory_items) as { quantity: number; avg_cost: number } | null;
          return { id: String(p.id), name: String(p.name), code: (p.code as string | null) ?? null, unit: String(p.unit), vat: p.vat as VatCode, qty: Number(it?.quantity ?? 0), avg: Number(it?.avg_cost ?? 0) };
        }),
      );
      const trs = (tr.data as Treasury[]) ?? [];
      setTreasury(trs);
      setTreasuryId((prev) => prev || trs.find((t) => t.kind !== "caja")?.id || trs[0]?.id || "");
      const o: Record<string, number> = {};
      for (const i of inv.data ?? []) o[i.tercero_id] = (o[i.tercero_id] ?? 0) + Number(i.net_total) - Number(i.paid);
      setOwed(o);
      if (comp.data) {
        setTax({ vatResponsible: comp.data.vat_responsible !== false, withholdingAgent: comp.data.withholding_agent !== false, largeTaxpayer: !!comp.data.large_taxpayer });
      }
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      const c = cur.data as Record<string, unknown> | null;
      if (invoiceId && c) {
        if (c.status !== "draft") setLocked("Esta factura ya está contabilizada. Para cambiarla, anúlala y regístrala de nuevo.");
        setSupplierId(String(c.tercero_id));
        setSupplierNumber(String(c.supplier_number));
        setIssueDate(String(c.issue_date));
        setPaymentForm(c.payment_form as "credito" | "contado");
        setTermDays(Number(c.term_days));
        setIsOpening(Boolean(c.is_opening));
        setNotes(String(c.notes ?? ""));
        setChoice({
          goods: Number(c.ret_goods) > 0,
          services: Number(c.ret_services) > 0,
          fees: Number(c.ret_fees) > 0,
          rent: Number(c.ret_rent) > 0,
          vat: Number(c.ret_vat) > 0,
          ica: Number(c.ret_ica) > 0,
          icaRate: Number(c.ica_rate) || 0,
        });
        setIcaRate(Number(c.ica_rate) ? String(Number(c.ica_rate)) : "");
        setTouched(true);
        const ls = ((curLines.data as Record<string, unknown>[]) ?? []).map((l) => {
          const code = String(l.account_code);
          const known = EXPENSE_CATEGORIES.some((x) => x.code === code);
          return {
            key: newKey(),
            lineType: l.line_type as PurchaseLineType,
            productId: (l.product_id as string | null) ?? "",
            category: l.line_type === "gasto" ? (known ? code : "otra") : "",
            accountCode: code,
            accountName: String(l.account_name),
            description: String(l.description),
            withholding: l.withholding as PurchaseWithholding,
            quantity: String(Number(l.quantity)),
            unitPrice: String(Math.round(Number(l.unit_price))),
            discountPct: String(Number(l.discount_pct)),
            vat: l.vat as VatCode,
          };
        });
        if (ls.length) setLines(ls);
      } else if (invoiceId) {
        setLocked("No encontramos esta factura.");
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, invoiceId]);

  const supplier = suppliers.find((s) => s.id === supplierId) ?? null;
  // Bases y tarifas de retención vigentes en la fecha de la factura (parámetros tributarios)
  const ret = taxTable ? retentionOn(taxTable, ISO_OK(issueDate) ? issueDate : today) : null;
  const taxRules = ret?.tax ?? NO_TAX;
  const parsed: PurchaseLineInput[] = lines.map((l) => ({
    lineType: l.lineType,
    productId: l.lineType === "inventario" ? l.productId || null : null,
    accountCode: l.lineType === "inventario" ? "1435" : l.accountCode,
    accountName: l.lineType === "inventario" ? "Mercancías no fabricadas por la empresa" : l.accountName || expenseName(l.accountCode),
    description: l.description,
    withholding: l.withholding,
    quantity: toNumber(l.quantity),
    unitPrice: toNumber(l.unitPrice),
    discountPct: toNumber(l.discountPct),
    vat: l.vat,
  }));
  const pre = calculatePurchase(parsed, NO_PURCHASE_RET, taxRules, tax.vatResponsible);
  const icaNumber = toNumber(icaRate);
  const effective: PurchaseRetChoice = touched
    ? { ...choice, icaRate: icaNumber }
    : suggestPurchaseRetentions(supplier ? { responsibilities: supplier.responsibilities, vatResponsible: supplier.vat_responsible } : null, tax, pre.bases, pre.vat, taxRules, icaNumber);
  const calc = calculatePurchase(parsed, effective, taxRules, tax.vatResponsible);
  // Freno: sin la UVT o las reglas de la fecha no se guarda una compra con retención en la fuente
  const taxBlock = taxError
    ? `${taxError}. Vuelve a cargar la página.`
    : ret && ret.missing.length > 0 && (effective.goods || effective.services || effective.fees || effective.rent)
      ? `${missingMessage(ret.missing, ret.year)} Las compras sin retención sí se pueden guardar.`
      : null;
  const taxWait = !taxTable || !!taxBlock;
  const dueDate = paymentForm === "contado" || !ISO_OK(issueDate) ? issueDate : addDays(issueDate, termDays);
  const entry = purchaseEntry(calc, supplier?.name ?? "proveedor");

  function selectSupplier(id: string) {
    setSupplierId(id);
    const s = suppliers.find((x) => x.id === id);
    if (s && !isOpening) {
      setPaymentForm(s.payment_term_days > 0 ? "credito" : "contado");
      setTermDays(s.payment_term_days > 0 ? s.payment_term_days : 30);
    }
    setTouched(false);
  }
  function updateLine(key: string, patch: Partial<EditLine>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function setLineType(key: string, lineType: PurchaseLineType) {
    updateLine(key, { ...emptyLine(lineType), key });
  }
  function pickProduct(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    updateLine(key, p ? { productId: p.id, description: p.name, vat: p.vat, withholding: "compras" } : { productId: "", description: "" });
  }
  function pickCategory(key: string, code: string) {
    if (code === "otra") return updateLine(key, { category: "otra", accountCode: "", accountName: "" });
    const c = EXPENSE_CATEGORIES.find((x) => x.code === code);
    updateLine(key, c ? { category: c.code, accountCode: c.code, accountName: c.name, withholding: c.withholding, description: "" } : { category: "", accountCode: "", accountName: "" });
  }
  function toggleRet(k: keyof Omit<PurchaseRetChoice, "icaRate">, v: boolean) {
    setChoice({ ...effective, [k]: v });
    setTouched(true);
  }

  async function handleSave(post: boolean) {
    setError(null);
    if (!supplierId) return setError("Elige el proveedor");
    if (!supplierNumber.trim()) return setError("Escribe el número de la factura del proveedor");
    if (!ISO_OK(issueDate)) return setError("Revisa la fecha");
    for (const [i, l] of lines.entries()) {
      if (l.lineType === "inventario" && !l.productId) return setError(`En la línea ${i + 1} elige el producto que compraste`);
      if (l.lineType === "gasto" && !validAccount(l.accountCode)) return setError(`En la línea ${i + 1} elige en qué se fue el gasto`);
      if (toNumber(l.quantity) <= 0) return setError(`Revisa la cantidad de la línea ${i + 1}`);
    }
    if (calc.total <= 0) return setError("La factura no tiene valor");
    if (post && paymentForm === "contado" && !isOpening && !treasuryId) return setError("Elige la cuenta de donde salió el dinero");
    if (taxBlock) return setError(taxBlock);
    if (!taxTable) return setError("Espera un momento: estamos cargando los valores tributarios");
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { data: id, error: e } = await supabase.rpc("save_purchase_invoice", {
      p_company_id: companyId,
      p_invoice_id: invoiceId,
      p_header: {
        tercero_id: supplierId,
        supplier_number: supplierNumber.trim(),
        issue_date: issueDate,
        due_date: dueDate,
        payment_form: isOpening ? "credito" : paymentForm,
        term_days: paymentForm === "contado" ? 0 : termDays,
        is_opening: isOpening,
        notes,
        ica_rate: icaNumber,
        ret_goods: calc.ret.goods,
        ret_services: calc.ret.services,
        ret_fees: calc.ret.fees,
        ret_rent: calc.ret.rent,
        ret_vat: calc.ret.vat,
        ret_ica: calc.ret.ica,
      },
      p_lines: parsed.map((l) => ({
        line_type: l.lineType,
        product_id: l.productId,
        account_code: l.accountCode,
        account_name: l.accountName,
        description: l.description.trim() || l.accountName,
        withholding: l.withholding,
        quantity: l.quantity,
        unit_price: l.unitPrice,
        discount_pct: l.discountPct,
        vat: l.vat,
      })),
    });
    if (e || !id) {
      setSaving(false);
      setError(e?.message ?? "No se pudo guardar");
      return;
    }
    const savedId = String(id);
    if (post) {
      const { error: pe } = await supabase.rpc("post_purchase_invoice", {
        p_invoice_id: savedId,
        p_treasury_id: paymentForm === "contado" && !isOpening ? treasuryId : null,
        p_method: method,
      });
      if (pe) {
        router.push(`/companies/${companyId}/compras/facturas/${savedId}?aviso=${encodeURIComponent(pe.message)}`);
        return;
      }
    }
    router.push(`/companies/${companyId}/compras/facturas/${savedId}`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver las compras, pero no registrar facturas.</p>
      </main>
    );
  }
  if (locked) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">{locked}</p>
        {invoiceId && (
          <Link href={`/companies/${companyId}/compras/facturas/${invoiceId}`} className="sc-btn w-fit">
            Ver la factura
          </Link>
        )}
      </main>
    );
  }

  const retRows = (
    [
      { key: "goods", base: calc.bases.goods, min: calc.thresholds.goods, label: `Retención en la fuente · compras ${ratePct(taxRules.rules.compras)}`, amount: calc.ret.goods },
      { key: "services", base: calc.bases.services, min: calc.thresholds.services, label: `Retención en la fuente · servicios ${ratePct(taxRules.rules.servicios)}`, amount: calc.ret.services },
      { key: "fees", base: calc.bases.fees, min: calc.thresholds.fees, label: `Retención en la fuente · honorarios ${ratePct(taxRules.rules.honorarios)}`, amount: calc.ret.fees },
      { key: "rent", base: calc.bases.rent, min: calc.thresholds.rent, label: `Retención en la fuente · arrendamientos ${ratePct(taxRules.rules.arrendamientos)}`, amount: calc.ret.rent },
    ] as const
  ).filter((r) => r.base > 0);

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`/companies/${companyId}/compras`} className="sc-crumb">
        ‹ Compras
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">{invoiceId ? "Editar factura de proveedor" : "Nueva factura de proveedor"}</h1>
        <p className="text-sm text-gray-600">Registra lo que compraste: la app actualiza el inventario, lo que debes y los impuestos.</p>
      </header>
      {!tax.vatResponsible && (
        <p className="sc-alert text-sm">
          Tu empresa no es responsable de IVA: el IVA de las compras se suma al costo del producto o del gasto (no se descuenta).
        </p>
      )}

      <div className="sc-form-layout">
        <div className="sc-form-main">
          <section className="sc-card">
            <h2 className="sc-h2">Datos de la factura</h2>
            <div className="sc-form-grid mt-3">
              <label className="sc-form-field span-2">
                Proveedor
                <select className="sc-input" value={supplierId} onChange={(e) => selectSupplier(e.target.value)}>
                  <option value="">Elige el proveedor</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {loaded && suppliers.length === 0 && (
                  <small className="font-normal text-gray-600">
                    No tienes proveedores.{" "}
                    <Link href={`/companies/${companyId}/terceros`} className="sc-link-btn">
                      Crea uno en Terceros
                    </Link>{" "}
                    (marca «Es proveedor»).
                  </small>
                )}
              </label>
              <label className="sc-form-field">
                <span>
                  Número de la factura del proveedor
                  <InfoTip>El número que aparece en la factura que te mandó el proveedor. La app no deja registrar la misma factura dos veces.</InfoTip>
                </span>
                <input className="sc-input" value={supplierNumber} onChange={(e) => setSupplierNumber(e.target.value)} placeholder="Ej.: PN-88231" />
              </label>
              <label className="sc-form-field">
                Fecha de la factura
                <input className="sc-input" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </label>
              <div className="sc-form-field span-2">
                Forma de pago
                <div className="sc-seg" role="group" aria-label="Forma de pago">
                  <button type="button" aria-pressed={paymentForm === "credito"} disabled={isOpening} onClick={() => setPaymentForm("credito")}>
                    A crédito
                  </button>
                  <button type="button" aria-pressed={paymentForm === "contado"} disabled={isOpening} onClick={() => setPaymentForm("contado")}>
                    De contado
                  </button>
                </div>
              </div>
              {paymentForm === "credito" || isOpening ? (
                <>
                  <label className="sc-form-field">
                    Plazo
                    <select className="sc-input" value={termDays} onChange={(e) => setTermDays(Number(e.target.value))}>
                      {[...new Set([...TERMS, termDays])].sort((a, b) => a - b).map((t) => (
                        <option key={t} value={t}>
                          {t === 0 ? "Mismo día" : `${t} días`}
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
                    Pagaste desde
                    <select className="sc-input" value={treasuryId} onChange={(e) => setTreasuryId(e.target.value)}>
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
                      {PAY_METHODS.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label className="sc-form-field">
                Le debes hoy
                <input className="sc-input sc-readonly" value={money(owed[supplierId] ?? 0)} readOnly aria-readonly="true" />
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
                Es una factura anterior a mi fecha de corte (ya está en los saldos iniciales)
                <InfoTip>No crea asiento ni mueve el inventario: solo queda como deuda con el proveedor para poder pagarla.</InfoTip>
              </label>
            </div>
          </section>

          <section className="sc-card">
            <div className="sc-head-row mb-2">
              <h2 className="sc-h2">
                ¿Qué compraste?
                <InfoTip>
                  «Mercancía para vender» entra a tu inventario con su costo y actualiza el costo promedio. «Gasto o servicio» va a la
                  cuenta del gasto que elijas (arriendo, servicios, honorarios…).
                </InfoTip>
              </h2>
              <Link href={`/companies/${companyId}/productos`} className="sc-link-btn">
                Productos
              </Link>
            </div>
            <div className="sc-plines">
              {lines.map((l, i) => {
                const p = products.find((x) => x.id === l.productId);
                const amounts = calc.lines[i];
                return (
                  <div key={l.key} className="sc-pline">
                    <label>
                      Tipo
                      <select className="sc-input" aria-label={`Tipo, línea ${i + 1}`} value={l.lineType} onChange={(e) => setLineType(l.key, e.target.value as PurchaseLineType)}>
                        <option value="inventario">Mercancía para vender</option>
                        <option value="gasto">Gasto o servicio</option>
                      </select>
                    </label>
                    {l.lineType === "inventario" ? (
                      <label className="sc-pline-wide">
                        Producto
                        <select className="sc-input" aria-label={`Producto, línea ${i + 1}`} value={l.productId} onChange={(e) => pickProduct(l.key, e.target.value)}>
                          <option value="">{products.length ? "Elige el producto" : "No tienes productos con inventario"}</option>
                          {products.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                              {x.code ? ` · ${x.code}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label className="sc-pline-wide">
                        En qué se fue
                        <select className="sc-input" aria-label={`Categoría del gasto, línea ${i + 1}`} value={l.category} onChange={(e) => pickCategory(l.key, e.target.value)}>
                          <option value="">Elige la categoría</option>
                          {GROUPS.map((g) => (
                            <optgroup key={g} label={g}>
                              {EXPENSE_CATEGORIES.filter((c) => c.group === g).map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                          <option value="otra">Otra cuenta del PUC (para contadores)</option>
                        </select>
                      </label>
                    )}
                    {l.lineType === "gasto" && l.category === "otra" ? (
                      <div className="sc-pline-wide">
                        Cuenta del PUC
                        <span className="flex gap-2">
                          <input className="sc-input w-28" inputMode="numeric" placeholder="Ej.: 513595" aria-label={`Código de la cuenta, línea ${i + 1}`} value={l.accountCode} onChange={(e) => updateLine(l.key, { accountCode: e.target.value.replace(/\D/g, "").slice(0, 8) })} />
                          <input className="sc-input" placeholder="Nombre de la cuenta" aria-label={`Nombre de la cuenta, línea ${i + 1}`} value={l.accountName} onChange={(e) => updateLine(l.key, { accountName: e.target.value })} />
                        </span>
                      </div>
                    ) : (
                      <label className="sc-pline-wide">
                        Descripción
                        <input className="sc-input" placeholder="Opcional" aria-label={`Descripción, línea ${i + 1}`} value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} />
                      </label>
                    )}
                    <label>
                      Cantidad
                      <input className="sc-input" inputMode="decimal" aria-label={`Cantidad, línea ${i + 1}`} value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} />
                    </label>
                    <label>
                      Costo unitario
                      <input className="sc-input" inputMode="numeric" aria-label={`Costo unitario, línea ${i + 1}`} value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} placeholder="0" />
                    </label>
                    <label>
                      Desc. %
                      <input className="sc-input" inputMode="decimal" aria-label={`Descuento, línea ${i + 1}`} value={l.discountPct} onChange={(e) => updateLine(l.key, { discountPct: e.target.value })} />
                    </label>
                    <label>
                      IVA
                      <select className="sc-input" aria-label={`IVA, línea ${i + 1}`} value={l.vat} onChange={(e) => updateLine(l.key, { vat: e.target.value as VatCode })}>
                        {VAT_OPTIONS.map((v) => (
                          <option key={v.code} value={v.code}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Retención
                      <select className="sc-input" aria-label={`Retención, línea ${i + 1}`} value={l.withholding} onChange={(e) => updateLine(l.key, { withholding: e.target.value as PurchaseWithholding })}>
                        {PURCHASE_WITHHOLDING_OPTIONS.map((w) => (
                          <option key={w.code} value={w.code}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div>
                      Total
                      <span className="sc-pline-total">{money(amounts?.total ?? 0)}</span>
                    </div>
                    <div>
                      <span className="sr-only">Quitar</span>
                      <button type="button" className="sc-icon-btn" aria-label={`Quitar línea ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        <Icon name="x" size={18} />
                      </button>
                    </div>
                    {l.lineType === "inventario" && p && (
                      <p className="sc-pline-hint">
                        Tienes {p.qty.toLocaleString("es-CO")} {p.unit.toLowerCase()}(s) a un costo promedio de {money(p.avg)}.
                        {amounts && amounts.quantity > 0 && amounts.cost > 0 && p.qty > 0
                          ? ` Con esta compra el costo promedio queda en ${money(Math.round((p.qty * p.avg + amounts.cost) / (p.qty + amounts.quantity)))}.`
                          : ""}
                      </p>
                    )}
                    {l.lineType === "gasto" && l.accountCode && validAccount(l.accountCode) && (
                      <p className="sc-pline-hint">Cuenta: {l.accountName || expenseName(l.accountCode)} · {l.accountCode}</p>
                    )}
                  </div>
                );
              })}
            </div>
            <span className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="sc-btn-tonal" onClick={() => setLines((ls) => [...ls, emptyLine("inventario")])}>
                <Icon name="plus" size={18} stroke={2} />
                Mercancía
              </button>
              <button type="button" className="sc-btn-tonal" onClick={() => setLines((ls) => [...ls, emptyLine("gasto")])}>
                <Icon name="plus" size={18} stroke={2} />
                Gasto o servicio
              </button>
            </span>
          </section>

          <section className="sc-card">
            <h2 className="sc-h2">
              Retenciones que tú practicas
              <InfoTip>
                Es plata que le descuentas al proveedor y le pagas a la DIAN (formulario 350). La app las propone según el proveedor y las
                bases mínimas; puedes cambiarlas.
              </InfoTip>
            </h2>
            <div className="mt-2">
              {!tax.withholdingAgent && <p className="sc-note">Tu empresa no está marcada como agente de retención (puedes cambiarlo en Impuestos).</p>}
              {retRows.map((r) => (
                <label key={r.key} className="sc-checkrow">
                  <input type="checkbox" checked={effective[r.key]} onChange={(e) => toggleRet(r.key, e.target.checked)} />
                  <span>
                    {r.label}
                    <small className="block text-gray-600">
                      Base {money(r.base)}
                      {r.min > 0 && r.base < r.min ? ` · menos que la base mínima (${money(r.min)})` : ""}
                    </small>
                  </span>
                  <strong>{money(r.amount)}</strong>
                </label>
              ))}
              {calc.vat > 0 && (
                <label className="sc-checkrow">
                  <input type="checkbox" checked={effective.vat} onChange={(e) => toggleRet("vat", e.target.checked)} />
                  <span>
                    ReteIVA (15 % del IVA)
                    <small className="block text-gray-600">Normalmente solo la practican los grandes contribuyentes</small>
                  </span>
                  <strong>{money(calc.ret.vat)}</strong>
                </label>
              )}
              <div className="sc-checkrow">
                <input type="checkbox" checked={effective.ica} aria-label="Practicar reteICA" onChange={(e) => toggleRet("ica", e.target.checked)} />
                <span>
                  ReteICA (según tu municipio)
                  {effective.ica && (
                    <span className="mt-1 flex items-center gap-2">
                      <input className="sc-input w-24" inputMode="decimal" aria-label="Tarifa de ICA por mil" value={icaRate} onChange={(e) => setIcaRate(e.target.value)} placeholder="Ej.: 7" />
                      <small className="text-gray-600">por mil</small>
                    </span>
                  )}
                </span>
                <strong>{money(calc.ret.ica)}</strong>
              </div>
              {retRows.length === 0 && calc.vat === 0 && <p className="sc-note">Agrega líneas para ver las retenciones.</p>}
            </div>
          </section>

          <section className="sc-card">
            <label className="sc-form-field">
              Notas (opcional)
              <textarea className="sc-input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </label>
          </section>

          <section className="sc-card">
            <div className="sc-head-row">
              <h2 className="sc-h2">
                Así quedará el asiento
                <InfoTip>Lo crea la app al contabilizar. Si anulas la factura, se reversa.</InfoTip>
              </h2>
              <button type="button" className="sc-link-btn sc-only-mobile" onClick={() => setShowEntry((v) => !v)} aria-expanded={showEntry}>
                {showEntry ? "Ocultar" : "Ver"}
              </button>
            </div>
            <div className={showEntry ? "mt-2" : "mt-2 sc-hide-mobile"}>
              {isOpening ? (
                <p className="text-sm text-gray-600">Esta factura no crea asiento: su valor ya está en tus saldos iniciales.</p>
              ) : entry.length ? (
                <EntryTable rows={entry} />
              ) : (
                <p className="text-sm text-gray-600">Agrega líneas para ver el asiento.</p>
              )}
            </div>
          </section>
        </div>

        <aside className="sc-form-aside" aria-label="Resumen de la factura">
          <section className="sc-card">
            <h2 className="sc-h2">Resumen</h2>
            <div className="mt-2">
              <TotalsBox
                rows={[
                  { label: "Subtotal", value: calc.subtotal },
                  { label: "Descuentos", value: calc.discount, negative: true },
                  { label: tax.vatResponsible ? "IVA descontable" : "IVA (va al costo)", value: calc.vat },
                  { label: "Total de la factura", value: calc.total, kind: "total" },
                  { label: "Retenciones", value: calc.ret.total, negative: true },
                  { label: "Le debes al proveedor", value: calc.net, kind: "net" },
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
            {calc.stock > 0 && <p className="sc-note mt-3">Entran {money(calc.stock)} a tu inventario.</p>}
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
          <small>Le debes</small>
          <strong>{money(calc.net)}</strong>
        </div>
        <span className="sc-paybar-actions">
          <button type="button" className="sc-btn" disabled={saving || !loaded || taxWait} onClick={() => handleSave(false)}>
            Borrador
          </button>
          <button type="button" className="sc-btn-primary" disabled={saving || !loaded || taxWait} onClick={() => handleSave(true)}>
            {saving ? "Guardando..." : "Contabilizar"}
          </button>
        </span>
      </section>
    </main>
  );
}
