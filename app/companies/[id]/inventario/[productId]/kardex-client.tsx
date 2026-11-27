"use client";

// Kardex de un producto: cada entrada y salida en el orden en que se registró, con lo que queda,
// el costo promedio y el valor. Filtra por fechas y se exporta a Excel.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money, plural } from "@/lib/format";
import { inRange, rangeLabel } from "@/lib/periodos";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { purchaseLabel } from "@/lib/compras/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import { SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import DateFilter, { useDateFilter } from "@/components/date-filter";

type Mov = {
  id: string;
  seq: number;
  movement_date: string;
  kind: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  balance_qty: number;
  balance_value: number;
  note: string | null;
  sales_invoice_id: string | null;
  purchase_invoice_id: string | null;
  sales_invoices: { number: string; terceros: { name: string } | null } | null;
  purchase_invoices: { number: number; terceros: { name: string } | null } | null;
  inventory_adjustments: { number: number; reason: string } | null;
};

const KIND: Record<string, string> = {
  inicial: "Inventario inicial",
  compra: "Compra",
  venta: "Venta",
  ajuste: "Ajuste por conteo",
  anulacion_venta: "Anulación de venta",
  anulacion_compra: "Anulación de compra",
};

export default function KardexClient({ companyId, productId }: { companyId: string; productId: string }) {
  const today = todayBogota();
  const [product, setProduct] = useState<{ name: string; code: string | null; unit: string; price: number; min: number; track: boolean } | null>(null);
  const [movs, setMovs] = useState<Mov[]>([]);
  const [stock, setStock] = useState({ qty: 0, value: 0, avg: 0 });
  const [company, setCompany] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { selection, range, setSelection } = useDateFilter({ screen: "kardex", companyId, today, defaultValue: { kind: "preset", key: "anio" } });

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [p, m, it, mem, comp] = await Promise.all([
        supabase.from("products").select("name, code, unit, price, min_stock, track_stock").eq("id", productId).maybeSingle(),
        supabase
          .from("inventory_movements")
          .select(
            "id, seq, movement_date, kind, quantity, unit_cost, total_cost, balance_qty, balance_value, note, sales_invoice_id, purchase_invoice_id, sales_invoices(number, terceros(name)), purchase_invoices(number, terceros(name)), inventory_adjustments(number, reason)",
          )
          .eq("product_id", productId)
          .order("seq"),
        supabase.from("inventory_items").select("quantity, value, avg_cost").eq("product_id", productId).maybeSingle(),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
      ]);
      if (!active) return;
      if (p.data) {
        setProduct({ name: String(p.data.name), code: (p.data.code as string | null) ?? null, unit: String(p.data.unit), price: Number(p.data.price), min: Number(p.data.min_stock), track: Boolean(p.data.track_stock) });
      }
      setMovs(
        ((m.data as unknown as Mov[]) ?? []).map((x) => ({
          ...x,
          seq: Number(x.seq),
          quantity: Number(x.quantity),
          unit_cost: Number(x.unit_cost),
          total_cost: Number(x.total_cost),
          balance_qty: Number(x.balance_qty),
          balance_value: Number(x.balance_value),
        })),
      );
      if (it.data) setStock({ qty: Number(it.data.quantity), value: Number(it.data.value), avg: Number(it.data.avg_cost) });
      setCompany((comp.data?.name as string | undefined) ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, productId]);

  const base = `/companies/${companyId}`;
  const before = range.from ? movs.filter((m) => m.movement_date < range.from!) : [];
  const opening = before.length ? before[before.length - 1] : null;
  const shown = movs.filter((m) => inRange(m.movement_date, range));
  const ins = shown.filter((m) => m.quantity > 0).reduce((s, m) => s + m.quantity, 0);
  const outs = shown.filter((m) => m.quantity < 0).reduce((s, m) => s - m.quantity, 0);
  const detail = (m: Mov) => {
    if (m.sales_invoices) return { text: `${m.sales_invoices.number} · ${m.sales_invoices.terceros?.name ?? ""}`, href: `${base}/ventas/facturas/${m.sales_invoice_id}` };
    if (m.purchase_invoices) return { text: `${purchaseLabel(m.purchase_invoices.number)} · ${m.purchase_invoices.terceros?.name ?? ""}`, href: `${base}/compras/facturas/${m.purchase_invoice_id}` };
    if (m.inventory_adjustments) return { text: `AJ-${String(m.inventory_adjustments.number).padStart(4, "0")} · ${m.inventory_adjustments.reason}`, href: null };
    return { text: m.note ?? "", href: null };
  };

  function exportar() {
    if (!product) return;
    downloadXlsx(fileName("Kardex", product.name, company, today), [
      {
        name: "Kardex",
        rows: [
          [`Kardex · ${product.name}${product.code ? ` (${product.code})` : ""} · ${rangeLabel(range)}`],
          [],
          ["Fecha", "Movimiento", "Detalle", "Entra", "Sale", "Costo unitario", "Valor del movimiento", "Queda", "Valor"],
          ...(opening ? [["", "Saldo anterior", "", "", "", "", "", opening.balance_qty, opening.balance_value]] : []),
          ...shown.map((m) => [
            m.movement_date,
            KIND[m.kind] ?? m.kind,
            detail(m).text,
            m.quantity > 0 ? m.quantity : "",
            m.quantity < 0 ? -m.quantity : "",
            Math.round(m.unit_cost * 100) / 100,
            m.total_cost,
            m.balance_qty,
            m.balance_value,
          ]),
        ],
        boldRows: [0, 2],
      },
    ]);
  }

  if (loaded && !product) {
    return (
      <main className="sc-page sc-page-wide">
        <p className="sc-alert">No encontramos este producto.</p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide">
      <Link href={`${base}/inventario`} className="sc-crumb">
        ‹ Inventario
      </Link>
      <header className="sc-head-row items-start">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Kardex · {product?.name ?? ""}</h1>
          <p className="text-sm text-gray-600">
            {product?.code ? `Código ${product.code} · ` : ""}
            {product?.unit}
            {product?.min ? ` · mínimo ${product.min.toLocaleString("es-CO")}` : ""} · método de costo promedio ponderado
          </p>
        </div>
        <span className="flex flex-wrap gap-2">
          <button type="button" className="sc-btn" onClick={exportar} disabled={!movs.length}>
            <Icon name="down" size={18} />
            Exportar a Excel
          </button>
          {canWrite && (
            <Link href={`${base}/inventario/ajuste?producto=${productId}`} className="sc-btn">
              <Icon name="sliders" size={18} />
              Ajuste por conteo
            </Link>
          )}
        </span>
      </header>
      {product && !product.track && <p className="sc-alert">Este producto ya no controla inventario; abajo queda su historia.</p>}

      <SummaryStrip
        items={[
          { label: "Quedan", value: stock.qty.toLocaleString("es-CO"), icon: "box", tone: "indigo", hint: product ? `${product.unit}(s) en bodega` : undefined },
          { label: "Costo promedio", value: money(stock.avg), icon: "coins", tone: "lav", hint: "Por unidad" },
          { label: "Valor", value: money(stock.value), icon: "pie", tone: "mint", hint: "Al costo" },
          {
            label: "Precio de venta",
            value: money(product?.price ?? 0),
            icon: "trend",
            tone: "indigo",
            hint: product && product.price > 0 && stock.avg > 0 ? `Margen ${Math.round(((product.price - stock.avg) / product.price) * 100)} %` : undefined,
          },
        ]}
      />

      <p className="sc-alert">
        <strong>¿Cómo se calcula el costo promedio?</strong> Cada vez que compras, la app mezcla lo que ya tenías con lo nuevo: (valor que tenías +
        valor de la compra) ÷ (unidades que tenías + unidades compradas). Cada venta sale a ese costo y la app registra el costo de ventas sola.
      </p>

      <DateFilter
        value={selection}
        onChange={setSelection}
        today={today}
        presets={["todo", "mes", "mes-anterior", "anio"]}
        summary={plural(shown.length, "movimiento", "movimientos")}
        label="Fechas de los movimientos"
      />
      <section className="sc-card">
        <div className="sc-toolbar">
          <h2 className="sc-h2 flex-1">
            Movimientos
            <InfoTip>En el orden en que se registraron. Entradas: compras, inventario inicial y anulaciones de ventas. Salidas: ventas y faltantes.</InfoTip>
          </h2>
        </div>
        <div className="sc-table-box mt-3">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-center">Fecha</th>
                <th className="text-left">Movimiento</th>
                <th className="text-right">Entra</th>
                <th className="text-right">Sale</th>
                <th className="text-right">Costo unitario</th>
                <th className="text-right">Queda</th>
                <th className="text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {opening && (
                <tr>
                  <td className="text-center">{range.from ? shortDate(range.from) : ""}</td>
                  <td>Saldo anterior</td>
                  <td />
                  <td />
                  <td />
                  <td className="text-right">{opening.balance_qty.toLocaleString("es-CO")}</td>
                  <td className="text-right">{money(opening.balance_value)}</td>
                </tr>
              )}
              {shown.map((m) => {
                const d = detail(m);
                return (
                  <tr key={m.id}>
                    <td className="text-center">{shortDate(m.movement_date)}</td>
                    <td>
                      {KIND[m.kind] ?? m.kind}
                      <span className="sc-cell-sub">
                        {d.href ? (
                          <Link href={d.href} className="sc-cell-link">
                            {d.text}
                          </Link>
                        ) : (
                          d.text
                        )}
                      </span>
                    </td>
                    <td className="text-right">{m.quantity > 0 ? m.quantity.toLocaleString("es-CO") : ""}</td>
                    <td className="text-right">{m.quantity < 0 ? (-m.quantity).toLocaleString("es-CO") : ""}</td>
                    <td className="text-right">{money(m.unit_cost)}</td>
                    <td className="text-right">{m.balance_qty.toLocaleString("es-CO")}</td>
                    <td className="text-right">
                      <strong>{money(m.balance_value)}</strong>
                    </td>
                  </tr>
                );
              })}
              {shown.length > 0 && (
                <tr className="is-total">
                  <td colSpan={2}>Totales del periodo</td>
                  <td className="text-right">{ins.toLocaleString("es-CO")}</td>
                  <td className="text-right">{outs.toLocaleString("es-CO")}</td>
                  <td colSpan={3} />
                </tr>
              )}
            </tbody>
          </table>
          {loaded && shown.length === 0 && <p className="p-4 text-sm text-gray-600">No hay movimientos en estas fechas.</p>}
        </div>
      </section>
    </main>
  );
}
