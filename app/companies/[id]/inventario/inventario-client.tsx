"use client";

// Inventario · existencias: cantidad, costo promedio y valor de cada producto, alerta de stock bajo,
// cuadre con la cuenta 1435 y exportación a Excel.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import { DateChip, PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import { StatusTag } from "@/components/ventas-ui";

type Item = { id: string; name: string; code: string | null; unit: string; price: number; min: number; qty: number; value: number; avg: number };

export default function InventarioClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const month = today.slice(0, 7);
  const [items, setItems] = useState<Item[]>([]);
  const [untracked, setUntracked] = useState(0);
  const [recon, setRecon] = useState<{ kardex: number; ledger: number } | null>(null);
  const [monthCost, setMonthCost] = useState(0);
  const [monthSales, setMonthSales] = useState(0);
  const [company, setCompany] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [prod, other, rec, cost, mem, comp] = await Promise.all([
        supabase.from("products").select("id, name, code, unit, price, min_stock, inventory_items(quantity, value, avg_cost)").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true).order("name"),
        supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("kind", "producto").eq("track_stock", false).eq("is_active", true),
        supabase.rpc("inventory_reconciliation", { p_company_id: companyId }),
        supabase.from("sales_invoices").select("cost_total, sales_invoice_lines(base, products(track_stock))").eq("company_id", companyId).eq("status", "posted").gte("issue_date", `${month}-01`).lte("issue_date", today),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
      ]);
      if (!active) return;
      if (prod.error) {
        setError(prod.error.message);
        return;
      }
      setItems(
        ((prod.data as Record<string, unknown>[]) ?? []).map((p) => {
          const it = (Array.isArray(p.inventory_items) ? p.inventory_items[0] : p.inventory_items) as { quantity: number; value: number; avg_cost: number } | null;
          return {
            id: String(p.id),
            name: String(p.name),
            code: (p.code as string | null) ?? null,
            unit: String(p.unit),
            price: Number(p.price),
            min: Number(p.min_stock),
            qty: Number(it?.quantity ?? 0),
            value: Number(it?.value ?? 0),
            avg: Number(it?.avg_cost ?? 0),
          };
        }),
      );
      setUntracked(other.count ?? 0);
      const r = (rec.data as { kardex_value: number; ledger_value: number }[] | null)?.[0];
      setRecon(r ? { kardex: Number(r.kardex_value), ledger: Number(r.ledger_value) } : null);
      const inv = (cost.data as { cost_total: number; sales_invoice_lines: { base: number; products: { track_stock: boolean } | null }[] }[] | null) ?? [];
      setMonthCost(inv.reduce((s, i) => s + Number(i.cost_total), 0));
      setMonthSales(inv.reduce((s, i) => s + i.sales_invoice_lines.filter((l) => l.products?.track_stock).reduce((t, l) => t + Number(l.base), 0), 0));
      setCompany((comp.data?.name as string | undefined) ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, month, today]);

  const base = `/companies/${companyId}/inventario`;
  const total = items.reduce((s, i) => s + i.value, 0);
  const low = items.filter((i) => i.min > 0 && i.qty <= i.min);
  const q = query.trim().toLowerCase();
  const visible = items.filter((i) => (!onlyLow || (i.min > 0 && i.qty <= i.min)) && (!q || i.name.toLowerCase().includes(q) || (i.code ?? "").toLowerCase().includes(q)));
  const margin = monthSales > 0 ? ((monthSales - monthCost) / monthSales) * 100 : null;
  const diff = recon ? Math.round((recon.ledger - recon.kardex) * 100) / 100 : 0;

  function exportar() {
    downloadXlsx(fileName("Inventario", company, today), [
      {
        name: "Existencias",
        rows: [
          ["Código", "Producto", "Unidad", "Cantidad", "Mínimo", "Costo promedio", "Valor", "Precio de venta", "Estado"],
          ...items.map((i) => [i.code ?? "", i.name, i.unit, i.qty, i.min, Math.round(i.avg * 100) / 100, i.value, i.price, i.min > 0 && i.qty <= i.min ? "Stock bajo" : "Al día"]),
          ["", "Total", "", "", "", "", total, "", ""],
        ],
        boldRows: [0, items.length + 1],
      },
    ]);
  }

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Inventario"
        subtitle="Cuánto tienes de cada producto, cuánto te costó y cuándo reponer."
        actions={
          <>
            <DateChip>Al {shortDate(today)}</DateChip>
            {canWrite && (
              <>
                <Link href={`${base}/ajuste`} className="sc-btn">
                  <Icon name="sliders" size={18} />
                  Ajuste por conteo
                </Link>
                <Link href={`/companies/${companyId}/compras/facturas/nueva`} className="sc-btn-primary">
                  <Icon name="plus" size={18} stroke={2} />
                  Registrar compra
                </Link>
              </>
            )}
          </>
        }
      />
      {error && <p className="text-red-700">{error}</p>}

      {loaded && items.length === 0 ? (
        <EmptyState title="Ningún producto controla inventario todavía">
          En <Link href={`/companies/${companyId}/productos`} className="sc-link-btn">Productos y servicios</Link>, edita un producto y marca
          «Controlar inventario». Luego registra su inventario inicial o una compra: desde ahí cada venta descuenta las unidades y la app
          calcula el costo de ventas sola.
          {untracked > 0 && ` Tienes ${untracked} producto(s) sin controlar.`}
        </EmptyState>
      ) : (
        <>
          <SummaryStrip
            items={[
              { label: "Valor del inventario", value: money(total), icon: "box", tone: "indigo", hint: "Al costo promedio" },
              {
                label: "Productos con stock bajo",
                value: String(low.length),
                icon: "warn",
                tone: "coral",
                hint: low.length ? "En el mínimo o por debajo" : "Todo por encima del mínimo",
                ...(low.length ? { trend: "bad" as const } : {}),
              },
              { label: "Costo de ventas del mes", value: money(monthCost), icon: "trend", tone: "lav", hint: "Lo calcula la app en cada venta" },
              { label: "Margen bruto del mes", value: margin === null ? "—" : `${margin.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`, icon: "pie", tone: "mint", hint: "Ventas menos costo, de estos productos" },
            ]}
          />

          {recon && (
            <p className="sc-alert" data-tone={Math.abs(diff) < 1 ? "ok" : "warn"}>
              {Math.abs(diff) < 1 ? (
                <>
                  <strong>Cuadra con la contabilidad.</strong> El valor del inventario ({money(recon.kardex)}) es igual al saldo de la cuenta 1435
                  Mercancías. Cada compra, venta y ajuste mueve los dos al tiempo.
                </>
              ) : (
                <>
                  <strong>El inventario no cuadra con la cuenta 1435.</strong> El kardex vale {money(recon.kardex)} y la contabilidad dice{" "}
                  {money(recon.ledger)} (diferencia {money(diff)}). Suele pasar cuando el inventario inicial no coincide con el saldo inicial de la 1435
                  o cuando se registran asientos manuales a esa cuenta.
                </>
              )}
            </p>
          )}

          <section className="flex flex-col gap-3">
            <div className="sc-toolbar">
              <h2 className="sc-h2 flex-1">
                Existencias
                <InfoTip>El costo promedio mezcla lo que tenías con cada compra nueva. Cada venta sale a ese costo.</InfoTip>
              </h2>
              <label className="sc-chip">
                <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
                Solo stock bajo
              </label>
              <span className="sc-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
                </svg>
                <input className="sc-input" placeholder="Buscar producto o código" aria-label="Buscar producto o código" value={query} onChange={(e) => setQuery(e.target.value)} />
              </span>
              <button type="button" className="sc-btn" onClick={exportar} disabled={!items.length}>
                <Icon name="down" size={18} />
                Exportar a Excel
              </button>
            </div>
            <div className="sc-card sc-table-box p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">Producto</th>
                    <th className="text-right">Cantidad</th>
                    <th className="text-right">Mínimo</th>
                    <th className="text-right">Costo promedio</th>
                    <th className="text-right">Valor</th>
                    <th className="text-right">Margen</th>
                    <th className="text-left">Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((i) => {
                    const isLow = i.min > 0 && i.qty <= i.min;
                    const m = i.price > 0 && i.avg > 0 ? ((i.price - i.avg) / i.price) * 100 : null;
                    return (
                      <tr key={i.id}>
                        <td>
                          <Link href={`${base}/${i.id}`} className="sc-cell-link">
                            {i.name}
                          </Link>
                          <span className="sc-cell-sub">
                            {i.code ? `Código ${i.code} · ` : ""}
                            {i.unit}
                          </span>
                        </td>
                        <td className="text-right">{i.qty.toLocaleString("es-CO")}</td>
                        <td className="text-right text-gray-600">{i.min ? i.min.toLocaleString("es-CO") : "—"}</td>
                        <td className="text-right">{money(i.avg)}</td>
                        <td className="text-right">
                          <strong>{money(i.value)}</strong>
                        </td>
                        <td className="text-right">{m === null ? "—" : `${Math.round(m)} %`}</td>
                        <td>{isLow ? <StatusTag status="due">Stock bajo</StatusTag> : i.qty === 0 ? <StatusTag status="draft">Sin existencias</StatusTag> : <StatusTag status="paid">Al día</StatusTag>}</td>
                        <td className="text-right">
                          <Link href={`${base}/${i.id}`} className="sc-btn sc-btn-sm">
                            Kardex
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="is-total">
                    <td colSpan={4}>{visible.length} producto(s)</td>
                    <td className="text-right">{money(visible.reduce((s, i) => s + i.value, 0))}</td>
                    <td colSpan={3} />
                  </tr>
                </tbody>
              </table>
            </div>
            {untracked > 0 && (
              <p className="sc-note">
                Tienes {untracked} producto(s) que no controlan inventario. Puedes activarlo en{" "}
                <Link href={`/companies/${companyId}/productos`} className="sc-link-btn">
                  Productos y servicios
                </Link>
                .
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
