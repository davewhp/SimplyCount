"use client";

// Registrar un cobro: dinero recibido + retenciones + saldo a favor usado = lo aplicado a
// facturas + lo que queda como nuevo saldo a favor del cliente. Lo que se aplica a una factura
// castigada es una recuperación: va al ingreso 425005 y la factura sigue castigada.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { allocateOldestFirst, daysBetween, shortDate, type EntryRow } from "@/lib/ventas/calc";
import InfoTip from "@/components/info-tip";
import { EntryTable, docText } from "@/components/ventas-ui";
import type { Tercero } from "../../terceros/terceros-client";

type OpenInvoice = { id: string; number: string; tercero_id: string; issue_date: string; due_date: string; net_total: number; paid: number; balance: number };
type Castigada = OpenInvoice & { writeoff_date: string; written_off: number; recovered: number };
type Treasury = { id: string; name: string };

const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const plain = (n: number) => (n ? String(Math.round(n)) : "");

export default function CobroForm({ companyId, initialCustomer, initialInvoice }: { companyId: string; initialCustomer: string | null; initialInvoice: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [customers, setCustomers] = useState<Tercero[]>([]);
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  const [castigadas, setCastigadas] = useState<Castigada[]>([]);
  const [advances, setAdvances] = useState<Record<string, number>>({});
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [terceroId, setTerceroId] = useState(initialCustomer ?? "");
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [treasuryId, setTreasuryId] = useState("");
  const [method, setMethod] = useState("transferencia");
  const [reference, setReference] = useState("");
  const [apps, setApps] = useState<Record<string, string>>({});
  const [showRets, setShowRets] = useState(false);
  const [retIncome, setRetIncome] = useState("");
  const [retVat, setRetVat] = useState("");
  const [retIca, setRetIca] = useState("");
  const [advanceUsed, setAdvanceUsed] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [cus, inv, rec, tr, mem, wo] = await Promise.all([
        supabase.from("terceros").select("*").eq("company_id", companyId).eq("is_customer", true).order("name"),
        supabase
          .from("sales_invoices")
          .select("id, number, tercero_id, issue_date, due_date, net_total, paid, status")
          .eq("company_id", companyId)
          .in("status", ["posted", "written_off"]),
        supabase.from("receipts").select("tercero_id, advance_created, advance_used").eq("company_id", companyId).eq("status", "posted"),
        supabase.from("treasury_accounts").select("id, name").eq("company_id", companyId).eq("is_active", true).order("name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("receivable_writeoffs").select("invoice_id, writeoff_date, amount, paid_before").eq("company_id", companyId).eq("status", "posted"),
      ]);
      if (!active) return;
      setCustomers((cus.data as Tercero[]) ?? []);
      const all = ((inv.data as Record<string, unknown>[]) ?? [])
        .map((i) => ({
          ...(i as unknown as OpenInvoice),
          status: String(i.status),
          net_total: Number(i.net_total),
          paid: Number(i.paid),
          balance: Number(i.net_total) - Number(i.paid),
        }))
        .filter((i) => i.balance > 0)
        .sort((a, b) => a.due_date.localeCompare(b.due_date));
      const open = all.filter((i) => i.status === "posted");
      setInvoices(open);
      const woBy = new Map(((wo.data as Record<string, unknown>[]) ?? []).map((w) => [String(w.invoice_id), w]));
      const cast: Castigada[] = all
        .filter((i) => i.status === "written_off" && woBy.has(i.id))
        .map((i) => {
          const w = woBy.get(i.id)!;
          return { ...i, writeoff_date: String(w.writeoff_date), written_off: Number(w.amount), recovered: i.paid - Number(w.paid_before) };
        });
      setCastigadas(cast);
      const adv: Record<string, number> = {};
      for (const r of rec.data ?? []) adv[r.tercero_id] = (adv[r.tercero_id] ?? 0) + Number(r.advance_created) - Number(r.advance_used);
      setAdvances(adv);
      const trs = (tr.data as Treasury[]) ?? [];
      setTreasury(trs);
      setTreasuryId(trs[0]?.id ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      if (initialInvoice) {
        const target = all.find((i) => i.id === initialInvoice);
        if (target) {
          setTerceroId(target.tercero_id);
          setApps({ [target.id]: plain(target.balance) });
          setAmount(plain(target.balance));
        }
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, initialInvoice]);

  const customer = customers.find((c) => c.id === terceroId) ?? null;
  const pending = invoices.filter((i) => i.tercero_id === terceroId);
  const recoverable = castigadas.filter((i) => i.tercero_id === terceroId);
  const targets: OpenInvoice[] = [...pending, ...recoverable];
  const available = Math.max(0, Math.round((advances[terceroId] ?? 0) * 100) / 100);
  const cash = toNumber(amount);
  const rets = { income: toNumber(retIncome), vat: toNumber(retVat), ica: toNumber(retIca) };
  const advUsed = Math.min(available, toNumber(advanceUsed));
  const sources = cash + rets.income + rets.vat + rets.ica + advUsed;
  const appliedOf = (list: OpenInvoice[]) => list.reduce((s, i) => s + Math.min(i.balance, toNumber(apps[i.id] ?? "")), 0);
  const recovered = appliedOf(recoverable);
  const applied = appliedOf(pending) + recovered;
  const diff = Math.round((sources - applied) * 100) / 100;
  const account = treasury.find((t) => t.id === treasuryId);

  const entry: EntryRow[] = [
    { code: "Caja/banco", name: account?.name ?? "Cuenta de tesorería", debit: cash, credit: 0 },
    { code: "135515", name: "Retención en la fuente", debit: rets.income, credit: 0 },
    { code: "135517", name: "IVA que te retuvieron", debit: rets.vat, credit: 0 },
    { code: "135518", name: "ICA que te retuvieron", debit: rets.ica, credit: 0 },
    { code: "280505", name: "Saldo a favor del cliente que se usa", debit: advUsed, credit: 0 },
    { code: "130505", name: `Clientes nacionales${customer ? ` · ${customer.name}` : ""}`, debit: 0, credit: applied - recovered },
    { code: "425005", name: "Recuperaciones · Deudas malas (ingreso)", debit: 0, credit: recovered },
    { code: "280505", name: "Nuevo saldo a favor del cliente", debit: 0, credit: diff > 0 ? diff : 0 },
  ].filter((r) => r.debit > 0 || r.credit > 0);

  function selectCustomer(id: string) {
    setTerceroId(id);
    setApps({});
    setAdvanceUsed("");
  }

  // Reparte lo recibido entre las facturas abiertas, de la más antigua a la más nueva
  // (lo que ya se aplicó a castigadas se respeta)
  function distribute() {
    const alloc = allocateOldestFirst(pending, Math.max(0, sources - recovered));
    setApps((a) => ({
      ...Object.fromEntries(recoverable.map((i) => [i.id, a[i.id] ?? ""])),
      ...Object.fromEntries(Object.entries(alloc).map(([k, v]) => [k, plain(v)])),
    }));
  }

  function toggle(inv: OpenInvoice, on: boolean) {
    if (!on) {
      setApps((a) => ({ ...a, [inv.id]: "" }));
      return;
    }
    const others = targets.filter((i) => i.id !== inv.id).reduce((s, i) => s + toNumber(apps[i.id] ?? ""), 0);
    const left = Math.max(0, sources - others);
    setApps((a) => ({ ...a, [inv.id]: plain(left > 0 ? Math.min(inv.balance, left) : inv.balance) }));
  }

  async function handleSave() {
    setError(null);
    if (!terceroId) return setError("Elige el cliente");
    if (cash > 0 && !treasuryId) return setError("Elige la cuenta donde entró el dinero");
    if (diff < 0) return setError("Aplicaste más de lo que recibiste");
    if (sources <= 0) return setError("Escribe el valor recibido");
    if (targets.some((i) => toNumber(apps[i.id] ?? "") > i.balance)) return setError("A una factura le aplicas más de su saldo");
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc("register_receipt", {
      p_company_id: companyId,
      p_tercero_id: terceroId,
      p_date: date,
      p_treasury_id: cash > 0 ? treasuryId : null,
      p_amount: cash,
      p_method: method,
      p_reference: reference,
      p_ret_income: rets.income,
      p_ret_vat: rets.vat,
      p_ret_ica: rets.ica,
      p_advance_used: advUsed,
      p_applications: targets
        .map((i) => ({ invoice_id: i.id, amount: Math.min(i.balance, toNumber(apps[i.id] ?? "")) }))
        .filter((a) => a.amount > 0),
    });
    setSaving(false);
    if (e) return setError(e.message);
    router.push(initialInvoice ? `/companies/${companyId}/ventas/facturas/${initialInvoice}` : `/companies/${companyId}/ventas/cobros`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver los cobros, pero no registrarlos.</p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Registrar cobro</h1>
        <p className="text-sm text-gray-600">
          {recoverable.length > 0
            ? `Este cliente tiene ${recoverable.length === 1 ? "una factura castigada" : `${recoverable.length} facturas castigadas`}: lo que te pague por ${recoverable.length === 1 ? "ella" : "ellas"} entra como recuperación.`
            : "Elige el cliente, marca las facturas que te pagó y la cuenta donde entró el dinero."}
        </p>
      </header>

      <section className="sc-card">
        <h2 className="sc-h2">Datos del cobro</h2>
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
                Te debe {money(pending.reduce((s, i) => s + i.balance, 0))} en {pending.length} factura(s)
                {pending.filter((i) => i.due_date < today).length ? ` · ${pending.filter((i) => i.due_date < today).length} vencida(s)` : ""}
                {available > 0 ? ` · tiene ${money(available)} de saldo a favor` : ""}
                {recoverable.length > 0 ? ` · ${recoverable.length} factura(s) castigada(s) por recuperar` : ""}
              </small>
            )}
          </label>
          <label className="sc-form-field">
            Fecha del cobro
            <input className="sc-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="sc-form-field">
            Valor recibido
            <input className="sc-input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
          </label>
          <label className="sc-form-field span-2">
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
              <option value="transferencia">Transferencia</option>
              <option value="consignacion">Consignación</option>
              <option value="efectivo">Efectivo</option>
              <option value="cheque">Cheque</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="otro">Otro</option>
            </select>
          </label>
          <label className="sc-form-field">
            Referencia (opcional)
            <input className="sc-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ej.: TRF 88231904" />
          </label>
          {available > 0 && (
            <label className="sc-form-field span-2">
              <span>
                Usar saldo a favor del cliente
                <InfoTip>Dinero que el cliente pagó de más antes. Puedes usarlo para pagar estas facturas.</InfoTip>
              </span>
              <input className="sc-input" inputMode="numeric" value={advanceUsed} onChange={(e) => setAdvanceUsed(e.target.value)} placeholder={`Hasta ${money(available)}`} />
            </label>
          )}
        </div>
      </section>

      <section className="sc-card">
        <div className="sc-head-row">
          <h2 className="sc-h2">{customer ? `Facturas pendientes de ${customer.name}` : "Facturas pendientes"}</h2>
          {pending.length > 0 && (
            <button type="button" className="sc-link-btn" onClick={distribute} disabled={sources <= 0}>
              Aplicar a las más antiguas
            </button>
          )}
        </div>
        <p className="sc-note mb-2 mt-1">Marca lo que te pagó. Puedes abonar una parte de una factura escribiendo el valor.</p>
        {!customer ? (
          <p className="text-sm text-gray-600">Elige un cliente para ver sus facturas.</p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-gray-600">
            Este cliente no tiene facturas pendientes.{" "}
            {recoverable.length > 0
              ? "Si el pago es por una factura castigada, aplícalo abajo."
              : "Si te pagó por adelantado, el valor queda como saldo a favor."}
          </p>
        ) : (
          <div className="sc-table-box">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th />
                  <th className="text-left">Factura</th>
                  <th className="text-left">Emitida</th>
                  <th className="text-left">Vence</th>
                  <th className="text-left">Estado</th>
                  <th className="text-right">Saldo</th>
                  <th className="text-right">Valor a aplicar</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((i) => {
                  const d = daysBetween(i.due_date, today);
                  const val = apps[i.id] ?? "";
                  return (
                    <tr key={i.id}>
                      <td>
                        <input type="checkbox" aria-label={`Aplicar a ${i.number}`} checked={toNumber(val) > 0} onChange={(e) => toggle(i, e.target.checked)} />
                      </td>
                      <td>
                        <Link href={`/companies/${companyId}/ventas/facturas/${i.id}`} className="sc-cell-link">
                          {i.number}
                        </Link>
                      </td>
                      <td>{shortDate(i.issue_date)}</td>
                      <td>{shortDate(i.due_date)}</td>
                      <td>
                        {d > 0 ? (
                          <>
                            <span className="sc-tag" data-status="due">
                              Vencida
                            </span>{" "}
                            <span className="text-xs text-gray-600">hace {d} días</span>
                          </>
                        ) : (
                          <span className="sc-tag" data-status={i.paid > 0 ? "partial" : "open"}>
                            {i.paid > 0 ? "Abono" : "Por cobrar"}
                          </span>
                        )}
                      </td>
                      <td className="text-right">{money(i.balance)}</td>
                      <td className="text-right">
                        <input
                          className="sc-input w-36 text-right"
                          inputMode="numeric"
                          aria-label={`Valor a aplicar a ${i.number}`}
                          value={val}
                          onChange={(e) => setApps((a) => ({ ...a, [i.id]: e.target.value }))}
                          placeholder="0"
                        />
                      </td>
                    </tr>
                  );
                })}
                <tr className="is-total">
                  <td />
                  <td colSpan={4}>
                    Aplicado {money(applied)} de {money(sources)}
                    {recovered > 0 ? ` (${money(recovered)} a castigadas)` : ""}
                    {diff > 0 ? ` · quedan ${money(diff)} como saldo a favor` : diff < 0 ? ` · aplicaste ${money(-diff)} de más` : " · sin diferencia"}
                  </td>
                  <td className="text-right">{money(pending.reduce((s, i) => s + i.balance, 0))}</td>
                  <td className="text-right">{money(applied - recovered)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {recoverable.length > 0 && (
        <section className="sc-card">
          <h2 className="sc-h2">Facturas castigadas por recuperar</h2>
          <p className="sc-note mb-2 mt-1">Aparecen aparte de las facturas abiertas. Lo que apliques aquí entra como ingreso y no vuelve a la cartera.</p>
          <div className="sc-table-box">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th />
                  <th className="text-left">Factura</th>
                  <th className="text-left">Castigada</th>
                  <th className="text-right">Castigado</th>
                  <th className="text-right">Recuperado</th>
                  <th className="text-right">Por recuperar</th>
                  <th className="text-right">Valor a aplicar</th>
                </tr>
              </thead>
              <tbody>
                {recoverable.map((i) => {
                  const val = apps[i.id] ?? "";
                  return (
                    <tr key={i.id}>
                      <td>
                        <input type="checkbox" aria-label={`Aplicar a ${i.number}`} checked={toNumber(val) > 0} onChange={(e) => toggle(i, e.target.checked)} />
                      </td>
                      <td>
                        <Link href={`/companies/${companyId}/ventas/facturas/${i.id}`} className="sc-cell-link">
                          {i.number}
                        </Link>
                      </td>
                      <td>
                        <span className="sc-tag" data-status="written">
                          Castigada
                        </span>{" "}
                        <span className="text-xs text-gray-600">{shortDate(i.writeoff_date)}</span>
                      </td>
                      <td className="text-right">{money(i.written_off)}</td>
                      <td className={`text-right${i.recovered ? "" : " text-gray-600"}`}>{i.recovered ? money(i.recovered) : "—"}</td>
                      <td className="text-right">{money(i.balance)}</td>
                      <td className="text-right">
                        <input
                          className="sc-input w-36 text-right"
                          inputMode="numeric"
                          aria-label={`Valor a aplicar a ${i.number}`}
                          value={val}
                          onChange={(e) => setApps((a) => ({ ...a, [i.id]: e.target.value }))}
                          placeholder="0"
                        />
                      </td>
                    </tr>
                  );
                })}
                <tr className="is-total">
                  <td />
                  <td colSpan={4}>Recuperación de {money(recovered)}</td>
                  <td className="text-right">{money(recoverable.reduce((s, i) => s + i.balance, 0))}</td>
                  <td className="text-right">{money(recovered)}</td>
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
            <InfoTip>Se crea solo al guardar el cobro. Si lo anulas, se reversa y las facturas vuelven a quedar por cobrar.</InfoTip>
          </h2>
          <div className="mt-2">{entry.length ? <EntryTable rows={entry} /> : <p className="text-sm text-gray-600">Escribe el valor recibido.</p>}</div>
        </section>
        <section className="sc-card">
          <h2 className="sc-h2">Retenciones en este cobro</h2>
          {!showRets ? (
            <>
              <p className="mb-3 mt-1 text-sm text-gray-600">
                Si el cliente te descontó retenciones al pagar y no estaban en la factura, agrégalas para que el saldo cuadre.
              </p>
              <button type="button" className="sc-btn text-sm" onClick={() => setShowRets(true)}>
                Agregar retención
              </button>
            </>
          ) : (
            <div className="mt-2 grid grid-cols-1 gap-3">
              <label className="sc-form-field">
                Retención en la fuente
                <input className="sc-input" inputMode="numeric" value={retIncome} onChange={(e) => setRetIncome(e.target.value)} placeholder="0" />
              </label>
              <label className="sc-form-field">
                Retención de IVA
                <input className="sc-input" inputMode="numeric" value={retVat} onChange={(e) => setRetVat(e.target.value)} placeholder="0" />
              </label>
              <label className="sc-form-field">
                Retención de ICA
                <input className="sc-input" inputMode="numeric" value={retIca} onChange={(e) => setRetIca(e.target.value)} placeholder="0" />
              </label>
            </div>
          )}
          <p className="sc-note mt-4">Si te pagan de más, la diferencia queda como saldo a favor del cliente para su próxima factura.</p>
        </section>
      </div>

      {error && <p className="text-red-700">{error}</p>}

      <section className="sc-paybar" aria-label="Totales del cobro">
        <div className="sc-paybar-extra">
          <small>Recibido</small>
          <strong>{money(cash)}</strong>
        </div>
        <div className="sc-paybar-extra">
          <small>{recovered > 0 ? "Aplicado (con recuperación)" : "Aplicado a facturas"}</small>
          <strong>{money(applied)}</strong>
        </div>
        <div>
          <small>Saldo del cliente después</small>
          <strong>{money(pending.reduce((s, i) => s + i.balance, 0) - (applied - recovered))}</strong>
        </div>
        <span className="sc-paybar-actions">
          <button type="button" className="sc-btn-primary" disabled={saving || !loaded} onClick={handleSave}>
            {saving ? "Guardando..." : "Guardar cobro"}
          </button>
        </span>
      </section>
    </main>
  );
}
