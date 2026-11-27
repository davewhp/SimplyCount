"use client";

// Inventario inicial: cuántas unidades tenía cada producto en la fecha de corte y a qué costo.
// No crea asiento, porque el valor ya está en el saldo inicial de la cuenta 1435.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { shortDate } from "@/lib/ventas/calc";

type Item = { id: string; name: string; code: string | null; unit: string; hasMoves: boolean };
const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

export default function InicialForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [cutoff, setCutoff] = useState<string | null>(null);
  const [ledger, setLedger] = useState<number | null>(null);
  const [vals, setVals] = useState<Record<string, { q: string; c: string }>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [prod, moves, comp, mem, rec] = await Promise.all([
        supabase.from("products").select("id, name, code, unit").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true).order("name"),
        supabase.from("inventory_movements").select("product_id").eq("company_id", companyId),
        supabase.from("companies").select("cutoff_date").eq("id", companyId).maybeSingle(),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.rpc("inventory_reconciliation", { p_company_id: companyId }),
      ]);
      if (!active) return;
      const moved = new Set(((moves.data as { product_id: string }[]) ?? []).map((m) => m.product_id));
      setItems(((prod.data as Omit<Item, "hasMoves">[]) ?? []).map((p) => ({ ...p, hasMoves: moved.has(p.id) })));
      setCutoff((comp.data?.cutoff_date as string | null) ?? null);
      const r = (rec.data as { ledger_value: number }[] | null)?.[0];
      setLedger(r ? Number(r.ledger_value) : null);
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const pending = items.filter((i) => !i.hasMoves);
  const parsed = pending.map((i) => {
    const v = vals[i.id] ?? { q: "", c: "" };
    const q = v.q.trim() === "" ? 0 : toNumber(v.q);
    const c = v.c.trim() === "" ? 0 : toNumber(v.c);
    return { ...i, v, q, c, total: Number.isNaN(q) || Number.isNaN(c) ? 0 : Math.round(q * c) };
  });
  const total = parsed.reduce((s, p) => s + p.total, 0);

  async function handleSave() {
    setError(null);
    if (parsed.some((p) => Number.isNaN(p.q) || Number.isNaN(p.c) || p.q < 0 || p.c < 0)) return setError("Revisa las cantidades y los costos");
    const list = parsed.filter((p) => p.q > 0);
    if (!list.length) return setError("Escribe la cantidad de al menos un producto");
    if (list.some((p) => p.c <= 0)) return setError("Cada producto con cantidad necesita su costo unitario");
    setSaving(true);
    const { error: e } = await createSupabaseBrowserClient().rpc("set_opening_stock", {
      p_company_id: companyId,
      p_items: list.map((p) => ({ product_id: p.id, quantity: p.q, unit_cost: p.c })),
    });
    setSaving(false);
    if (e) return setError(e.message);
    router.push(`/companies/${companyId}/inventario`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver el inventario, pero no registrarlo.</p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`/companies/${companyId}/inventario`} className="sc-crumb">
        ‹ Inventario
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Inventario inicial</h1>
        <p className="text-sm text-gray-600">
          Cuántas unidades tenías de cada producto {cutoff ? `el ${shortDate(cutoff)} (tu fecha de corte)` : "al empezar"} y cuánto te costó cada una.
        </p>
      </header>
      <p className="sc-alert">
        Esto no crea asiento: el valor del inventario ya debería estar en el saldo inicial de la cuenta 1435
        {ledger !== null ? ` (hoy la contabilidad muestra ${money(ledger)})` : ""}. Al terminar, la pantalla de Inventario te dice si los dos cuadran.
      </p>

      <section className="sc-card">
        <div className="sc-table-box">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Producto</th>
                <th className="text-right">Cantidad</th>
                <th className="text-right">Costo unitario</th>
                <th className="text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {parsed.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <span className="sc-cell-sub">
                      {p.code ? `Código ${p.code} · ` : ""}
                      {p.unit}
                    </span>
                  </td>
                  <td className="text-right">
                    <input className="sc-input w-28 text-right" inputMode="decimal" aria-label={`Cantidad de ${p.name}`} value={p.v.q} placeholder="0" onChange={(e) => setVals((s) => ({ ...s, [p.id]: { ...(s[p.id] ?? { q: "", c: "" }), q: e.target.value } }))} />
                  </td>
                  <td className="text-right">
                    <input className="sc-input w-36 text-right" inputMode="numeric" aria-label={`Costo unitario de ${p.name}`} value={p.v.c} placeholder="0" onChange={(e) => setVals((s) => ({ ...s, [p.id]: { ...(s[p.id] ?? { q: "", c: "" }), c: e.target.value } }))} />
                  </td>
                  <td className="text-right">{p.total ? money(p.total) : "—"}</td>
                </tr>
              ))}
              <tr className="is-total">
                <td colSpan={3}>Total</td>
                <td className="text-right">{money(total)}</td>
              </tr>
            </tbody>
          </table>
          {loaded && pending.length === 0 && (
            <p className="p-4 text-sm text-gray-600">
              {items.length ? "Todos tus productos ya tienen movimientos; corrige su existencia con un ajuste por conteo." : "Ningún producto controla inventario."}
            </p>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" className="sc-btn-primary" disabled={saving || !pending.length} onClick={handleSave}>
            {saving ? "Guardando..." : "Guardar inventario inicial"}
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      </section>
    </main>
  );
}
