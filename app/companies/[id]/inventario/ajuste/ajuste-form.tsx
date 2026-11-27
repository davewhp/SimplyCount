"use client";

// Ajuste por conteo físico: escribes lo que contaste y la app deja el inventario en esa cantidad.
// La diferencia se valora al costo promedio y va al costo de ventas (faltante o sobrante).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { type EntryRow } from "@/lib/ventas/calc";
import InfoTip from "@/components/info-tip";
import { EntryTable } from "@/components/ventas-ui";

type Item = { id: string; name: string; code: string | null; unit: string; qty: number; avg: number };
const toNumber = (s: string) => {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const REASONS = ["Conteo físico de fin de mes", "Mercancía dañada o vencida", "Pérdida o robo", "Corrección de un error de registro"];

export default function AjusteForm({ companyId, initialProduct }: { companyId: string; initialProduct: string | null }) {
  const router = useRouter();
  const today = todayBogota();
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState(REASONS[0]);
  const [query, setQuery] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [prod, mem] = await Promise.all([
        supabase.from("products").select("id, name, code, unit, inventory_items(quantity, avg_cost)").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true).order("name"),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
      ]);
      if (!active) return;
      setItems(
        ((prod.data as Record<string, unknown>[]) ?? []).map((p) => {
          const it = (Array.isArray(p.inventory_items) ? p.inventory_items[0] : p.inventory_items) as { quantity: number; avg_cost: number } | null;
          return { id: String(p.id), name: String(p.name), code: (p.code as string | null) ?? null, unit: String(p.unit), qty: Number(it?.quantity ?? 0), avg: Number(it?.avg_cost ?? 0) };
        }),
      );
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const rows = items.map((i) => {
    const raw = counts[i.id] ?? "";
    const counted = raw.trim() === "" ? null : toNumber(raw);
    const diff = counted === null || Number.isNaN(counted) ? 0 : counted - i.qty;
    return { ...i, raw, counted, diff, value: Math.round(diff * i.avg) };
  });
  const changed = rows.filter((r) => r.counted !== null && !Number.isNaN(r.counted) && r.diff !== 0);
  const valueIn = changed.filter((r) => r.diff > 0).reduce((s, r) => s + r.value, 0);
  const valueOut = changed.filter((r) => r.diff < 0).reduce((s, r) => s - r.value, 0);
  const net = valueIn - valueOut;
  const entry: EntryRow[] = net === 0 ? [] : net > 0
    ? [{ code: "1435", name: "Mercancías (sobrante)", debit: net, credit: 0 }, { code: "6135", name: "Costo de ventas · ajuste de inventario", debit: 0, credit: net }]
    : [{ code: "6135", name: "Costo de ventas · ajuste de inventario (faltante)", debit: -net, credit: 0 }, { code: "1435", name: "Mercancías", debit: 0, credit: -net }];
  const q = query.trim().toLowerCase();
  const first = initialProduct ? rows.filter((r) => r.id === initialProduct) : [];
  const visible = [...first, ...rows.filter((r) => r.id !== initialProduct && (!q || r.name.toLowerCase().includes(q) || (r.code ?? "").toLowerCase().includes(q)))];

  async function handleSave() {
    setError(null);
    if (rows.some((r) => r.counted !== null && (Number.isNaN(r.counted) || r.counted < 0))) return setError("Revisa las cantidades contadas: deben ser números de 0 en adelante");
    if (changed.some((r) => r.diff > 0 && r.avg === 0)) return setError("Un producto con sobrante no tiene costo todavía: registra su inventario inicial o una compra");
    if (!changed.length) return setError("Escribe al menos una cantidad contada distinta de la que hay en el sistema");
    setSaving(true);
    const { error: e } = await createSupabaseBrowserClient().rpc("adjust_inventory", {
      p_company_id: companyId,
      p_date: date,
      p_reason: reason,
      p_items: changed.map((r) => ({ product_id: r.id, counted: r.counted })),
    });
    setSaving(false);
    if (e) return setError(e.message);
    router.push(initialProduct ? `/companies/${companyId}/inventario/${initialProduct}` : `/companies/${companyId}/inventario`);
  }

  if (loaded && !canWrite) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">Tu usuario puede ver el inventario, pero no ajustarlo.</p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`/companies/${companyId}/inventario`} className="sc-crumb">
        ‹ Inventario
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Ajuste por conteo físico</h1>
        <p className="text-sm text-gray-600">Escribe lo que contaste en la bodega. Solo se ajustan los productos donde escribas una cantidad.</p>
      </header>

      <section className="sc-card">
        <div className="sc-form-grid">
          <label className="sc-form-field">
            Fecha del conteo
            <input className="sc-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="sc-form-field span-2">
            Motivo
            <input className="sc-input" list="motivos-ajuste" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            <datalist id="motivos-ajuste">
              {REASONS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </label>
          <label className="sc-form-field">
            Buscar
            <input className="sc-input" placeholder="Producto o código" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="sc-card">
        <h2 className="sc-h2">
          Productos
          <InfoTip>La diferencia se valora al costo promedio de cada producto. Lo que falta va al costo de ventas; lo que sobra lo disminuye.</InfoTip>
        </h2>
        <div className="sc-table-box mt-2">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Producto</th>
                <th className="text-right">En el sistema</th>
                <th className="text-right">Contaste</th>
                <th className="text-right">Diferencia</th>
                <th className="text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.name}
                    <span className="sc-cell-sub">
                      {r.code ? `Código ${r.code} · ` : ""}
                      costo promedio {money(r.avg)}
                    </span>
                  </td>
                  <td className="text-right">{r.qty.toLocaleString("es-CO")}</td>
                  <td className="text-right">
                    <input className="sc-input w-28 text-right" inputMode="decimal" aria-label={`Cantidad contada de ${r.name}`} placeholder="—" value={r.raw} onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))} />
                  </td>
                  <td className={`text-right${r.diff < 0 ? " is-warn" : ""}`}>{r.diff ? `${r.diff > 0 ? "+" : ""}${r.diff.toLocaleString("es-CO")}` : "—"}</td>
                  <td className="text-right">{r.diff ? money(r.value) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {loaded && items.length === 0 && <p className="p-4 text-sm text-gray-600">Ningún producto controla inventario.</p>}
        </div>
      </section>

      <div className="sc-doc-cols">
        <section className="sc-card">
          <h2 className="sc-h2">Así quedará el asiento</h2>
          <div className="mt-2">{entry.length ? <EntryTable rows={entry} /> : <p className="text-sm text-gray-600">Escribe las cantidades contadas para ver el asiento.</p>}</div>
        </section>
        <section className="sc-card">
          <h2 className="sc-h2">Resumen</h2>
          <p className="mt-2 text-sm text-gray-600">
            {changed.length} producto(s) con diferencia · faltantes {money(valueOut)} · sobrantes {money(valueIn)}
          </p>
          <button type="button" className="sc-btn-primary sc-btn-block mt-4" disabled={saving || !changed.length} onClick={handleSave}>
            {saving ? "Guardando..." : "Registrar ajuste"}
          </button>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </section>
      </div>
    </main>
  );
}
