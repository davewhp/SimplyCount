"use client";

// Registrar un pago a proveedor: se eligen las facturas que se pagan (o se reparte de la más antigua
// a la más nueva) y la cuenta de donde sale el dinero.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { daysBetween, shortDate, type EntryRow } from "@/lib/ventas/calc";
import { purchaseLabel } from "@/lib/compras/calc";
import InfoTip from "@/components/info-tip";
import { EntryTable } from "@/components/ventas-ui";
import { PAY_METHODS, type Treasury } from "../shared";

type Open = { id: string; number: number; supplier_number: string; tercero_id: string; due_date: string; balance: number; payable_account: string };
const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export default function PagoForm({ companyId, initialSupplier, initialInvoice }: { companyId: string; initialSupplier: string | null; initialInvoice: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [open, setOpen] = useState<Open[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [supplierId, setSupplierId] = useState(initialSupplier ?? "");
  const [date, setDate] = useState(today);
  const [treasuryId, setTreasuryId] = useState("");
  const [method, setMethod] = useState("transferencia");
  const [reference, setReference] = useState("");
  const [apps, setApps] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, tr, mem] = await Promise.all([
        supabase.from("purchase_invoices").select("id, number, supplier_number, tercero_id, due_date, net_total, paid, payable_account").eq("company_id", companyId).eq("status", "posted"),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("treasury_accounts").select("id, name, kind, accounts(code)").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      const rows = ((inv.data as Record<string, unknown>[]) ?? [])
        .map((i) => ({
          id: String(i.id),
          number: Number(i.number),
          supplier_number: String(i.supplier_number),
          tercero_id: String(i.tercero_id),
          due_date: String(i.due_date),
          balance: Number(i.net_total) - Number(i.paid),
          payable_account: String(i.payable_account),
        }))
        .filter((i) => i.balance > 0)
        .sort((a, b) => a.due_date.localeCompare(b.due_date));
      setOpen(rows);
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      const trs = (tr.data as unknown as Treasury[]) ?? [];
      setTreasury(trs);
      setTreasuryId((prev) => prev || trs.find((t) => t.kind !== "caja")?.id || trs[0]?.id || "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      if (initialInvoice) {
        const target = rows.find((r) => r.id === initialInvoice);
        if (target) {
          setSupplierId(target.tercero_id);
          setApps({ [target.id]: String(target.balance) });
        }
      } else if (initialSupplier) {
        setApps(Object.fromEntries(rows.filter((r) => r.tercero_id === initialSupplier).map((r) => [r.id, String(r.balance)])));
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, initialSupplier, initialInvoice]);

  const suppliers = [...new Set(open.map((o) => o.tercero_id))].map((id) => ({ id, name: names[id] ?? "", owed: open.filter((o) => o.tercero_id === id).reduce((s, o) => s + o.balance, 0) })).sort((a, b) => a.name.localeCompare(b.name));
  const pending = open.filter((o) => o.tercero_id === supplierId);
  const applied = pending.reduce((s, i) => s + Math.min(i.balance, toNumber(apps[i.id] ?? "")), 0);
  const bank = treasury.find((t) => t.id === treasuryId);
  const byAccount = new Map<string, number>();
  for (const i of pending) {
    const v = Math.min(i.balance, toNumber(apps[i.id] ?? ""));
    if (v > 0) byAccount.set(i.payable_account, (byAccount.get(i.payable_account) ?? 0) + v);
  }
  const entry: EntryRow[] = [
    ...[...byAccount.entries()].map(([code, v]) => ({ code, name: `${code === "220505" ? "Proveedores nacionales" : "Costos y gastos por pagar"} · ${names[supplierId] ?? ""}`, debit: v, credit: 0 })),
    { code: bank?.accounts?.code ?? "Banco", name: bank?.name ?? "Cuenta de tesorería", debit: 0, credit: applied },
  ].filter((r) => r.debit > 0 || r.credit > 0);

  function selectSupplier(id: string) {
    setSupplierId(id);
    setApps(Object.fromEntries(open.filter((r) => r.tercero_id === id).map((r) => [r.id, String(r.balance)])));
  }

  async function handleSave() {
    setError(null);
    if (!supplierId) return setError("Elige el proveedor");
    if (!treasuryId) return setError("Elige la cuenta de donde salió el dinero");
    if (pending.some((i) => toNumber(apps[i.id] ?? "") > i.balance)) return setError("A una factura le aplicas más de lo que debes");
    if (applied <= 0) return setError("Elige al menos una factura y el valor que pagas");
    setSaving(true);
    const { error: e } = await createSupabaseBrowserClient().rpc("register_supplier_payment", {
      p_company_id: companyId,
      p_tercero_id: supplierId,
      p_date: date,
      p_treasury_id: treasuryId,
      p_method: method,
      p_reference: reference,
      p_applications: pending
        .map((i) => ({ invoice_id: i.id, amount: Math.min(i.balance, toNumber(apps[i.id] ?? "")) }))
        .filter((a) => a.amount > 0),
    });
    setSaving(false);
    if (e) return setError(e.message);
    router.push(initialInvoice ? `/companies/${companyId}/compras/facturas/${initialInvoice}` : `/companies/${companyId}/compras/pagos`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver los pagos, pero no registrarlos.</p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`/companies/${companyId}/compras`} className="sc-crumb">
        ‹ Compras
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Registrar pago a proveedor</h1>
        <p className="text-sm text-gray-600">Elige el proveedor, marca lo que le pagaste y de qué cuenta salió el dinero.</p>
      </header>

      <section className="sc-card">
        <div className="sc-form-grid">
          <label className="sc-form-field span-2">
            Proveedor
            <select className="sc-input" value={supplierId} onChange={(e) => selectSupplier(e.target.value)}>
              <option value="">Elige el proveedor</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · le debes {money(s.owed)}
                </option>
              ))}
            </select>
            {loaded && suppliers.length === 0 && <small className="font-normal text-gray-600">No le debes nada a ningún proveedor.</small>}
          </label>
          <label className="sc-form-field">
            Fecha del pago
            <input className="sc-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="sc-form-field">
            Salió de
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
          <label className="sc-form-field">
            Referencia (opcional)
            <input className="sc-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ej.: transferencia 4512" maxLength={120} />
          </label>
        </div>
      </section>

      {supplierId && (
        <section className="sc-card">
          <h2 className="sc-h2">Facturas por pagar de {names[supplierId]}</h2>
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th />
                  <th className="text-left">Factura</th>
                  <th className="text-left">Vence</th>
                  <th className="text-right">Saldo</th>
                  <th className="text-right">Valor a pagar</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((i) => {
                  const d = daysBetween(i.due_date, today);
                  const val = apps[i.id] ?? "";
                  return (
                    <tr key={i.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Pagar ${purchaseLabel(i.number)}`}
                          checked={toNumber(val) > 0}
                          onChange={(e) => setApps((a) => ({ ...a, [i.id]: e.target.checked ? String(i.balance) : "" }))}
                        />
                      </td>
                      <td>
                        {purchaseLabel(i.number)}
                        <span className="sc-cell-sub">Fact. {i.supplier_number}</span>
                      </td>
                      <td className={d > 0 ? "is-warn" : ""}>
                        {shortDate(i.due_date)}
                        {d > 0 && <span className="sc-cell-sub">Venció hace {d} días</span>}
                      </td>
                      <td className="text-right">{money(i.balance)}</td>
                      <td className="text-right">
                        <input className="sc-input w-36 text-right" inputMode="numeric" aria-label={`Valor a pagar de ${purchaseLabel(i.number)}`} value={val} placeholder="0" onChange={(e) => setApps((a) => ({ ...a, [i.id]: e.target.value }))} />
                      </td>
                    </tr>
                  );
                })}
                <tr className="is-total">
                  <td />
                  <td colSpan={2}>Total a pagar</td>
                  <td className="text-right">{money(pending.reduce((s, i) => s + i.balance, 0))}</td>
                  <td className="text-right">{money(applied)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="sc-doc-cols">
        <section className="sc-card">
          <h2 className="sc-h2">
            Así quedará el asiento
            <InfoTip>Baja lo que le debes al proveedor (débito) y sale el dinero de la cuenta que elegiste (crédito).</InfoTip>
          </h2>
          <div className="mt-2">{entry.length ? <EntryTable rows={entry} /> : <p className="text-sm text-gray-600">Elige el proveedor y lo que pagas.</p>}</div>
        </section>
        <section className="sc-card">
          <h2 className="sc-h2">Resumen</h2>
          <p className="mt-2 text-3xl font-semibold">{money(applied)}</p>
          <p className="text-sm text-gray-600">sale de {bank?.name ?? "la cuenta elegida"}</p>
          <button type="button" className="sc-btn-primary sc-btn-block mt-4" disabled={saving || !loaded || applied <= 0} onClick={handleSave}>
            {saving ? "Guardando..." : "Registrar pago"}
          </button>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </section>
      </div>
    </main>
  );
}
