"use client";

// Lista de facturas de proveedor con filtros, búsqueda y exportación a Excel.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money, plural } from "@/lib/format";
import { inRange, rangeLabel } from "@/lib/periodos";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { PURCHASE_STATE, purchaseLabel, purchaseState, type PurchaseState } from "@/lib/compras/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import EmptyState from "@/components/empty-state";
import { Icon } from "@/components/icons";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { PURCHASE_COLUMNS, PurchaseTag, toPurchase, type PurchaseRow } from "../shared";

const FILTERS: { key: "todas" | "abiertas" | PurchaseState; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "abiertas", label: "Por pagar" },
  { key: "due", label: "Vencidas" },
  { key: "paid", label: "Pagadas" },
  { key: "draft", label: "Borradores" },
  { key: "void", label: "Anuladas" },
];

export default function FacturasCompraClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [company, setCompany] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("todas");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { selection, range, setSelection } = useDateFilter({ screen: "compras-facturas", companyId, today, defaultValue: { kind: "preset", key: "todo" } });

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [inv, ter, mem, comp] = await Promise.all([
        supabase.from("purchase_invoices").select(PURCHASE_COLUMNS).eq("company_id", companyId).order("issue_date", { ascending: false }).order("number", { ascending: false }),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
      ]);
      if (!active) return;
      if (inv.error) {
        setError(inv.error.message);
        return;
      }
      setRows(((inv.data as Record<string, unknown>[]) ?? []).map(toPurchase));
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      setCompany((comp.data?.name as string | undefined) ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const s = purchaseState(r, today);
      const okFilter = filter === "todas" ? s !== "void" : filter === "abiertas" ? s === "open" || s === "partial" || s === "due" : s === filter;
      const okQuery =
        !q || purchaseLabel(r.number).toLowerCase().includes(q) || r.supplier_number.toLowerCase().includes(q) || (names[r.tercero_id] ?? "").toLowerCase().includes(q);
      return okFilter && okQuery && inRange(r.issue_date, range);
    });
  }, [rows, filter, query, names, today, range]);

  const totals = visible.reduce((a, r) => ({ total: a.total + r.total, saldo: a.saldo + (r.status === "posted" ? r.net_total - r.paid : 0) }), { total: 0, saldo: 0 });
  const base = `/companies/${companyId}/compras`;

  function exportar() {
    downloadXlsx(fileName("Facturas de proveedor", company, today), [
      {
        name: "Facturas",
        rows: [
          [`Facturas de proveedor · ${rangeLabel(range)}`],
          [],
          ["Número", "Factura del proveedor", "Proveedor", "Fecha", "Vence", "Subtotal", "IVA", "Total", "Retenciones", "A pagar", "Pagado", "Saldo", "Estado"],
          ...visible.map((r) => [
            purchaseLabel(r.number),
            r.supplier_number,
            names[r.tercero_id] ?? "",
            r.issue_date,
            r.due_date,
            r.base,
            r.vat,
            r.total,
            r.total - r.net_total,
            r.net_total,
            r.paid,
            r.status === "posted" ? r.net_total - r.paid : 0,
            PURCHASE_STATE[purchaseState(r, today)].label,
          ]),
        ],
        boldRows: [0, 2],
      },
    ]);
  }

  return (
    <main className="sc-page sc-page-wide">
      <header className="sc-head-row">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Facturas de proveedor</h1>
          <p className="text-sm text-gray-600">Todo lo que te han facturado tus proveedores: mercancía, servicios y gastos.</p>
        </div>
        <span className="flex flex-wrap gap-2">
          <button type="button" className="sc-btn" onClick={exportar} disabled={!visible.length}>
            <Icon name="down" size={18} />
            Exportar a Excel
          </button>
          {canWrite && (
            <Link href={`${base}/facturas/nueva`} className="sc-btn-primary">
              <Icon name="plus" size={18} stroke={2} />
              Nueva factura
            </Link>
          )}
        </span>
      </header>
      {error && <p className="text-red-700">{error}</p>}

      <DateFilter
        value={selection}
        onChange={setSelection}
        today={today}
        presets={["todo", "mes", "mes-anterior", "anio"]}
        summary={plural(visible.length, "factura", "facturas")}
        label="Fecha de las facturas de proveedor"
      />
      <div className="sc-toolbar">
        <div className="sc-seg sc-seg-wrap" role="group" aria-label="Filtrar facturas por estado">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <span className="sc-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
          </svg>
          <input className="sc-input" placeholder="Buscar número o proveedor" aria-label="Buscar número o proveedor" value={query} onChange={(e) => setQuery(e.target.value)} />
        </span>
      </div>

      {loaded && rows.length === 0 ? (
        <EmptyState title="Aún no hay facturas de proveedor">Registra la primera con el botón «Nueva factura».</EmptyState>
      ) : (
        <>
          <div className="sc-only-mobile flex-col gap-2">
            {visible.map((r) => (
              <Link key={r.id} href={`${base}/facturas/${r.id}`} className="sc-item-card no-underline">
                <header>
                  <strong>
                    {purchaseLabel(r.number)} · {names[r.tercero_id]}
                  </strong>
                  <PurchaseTag state={purchaseState(r, today)} />
                </header>
                <small>
                  Fact. {r.supplier_number} · {shortDate(r.issue_date)}
                </small>
                <span className="flex items-baseline justify-between gap-2">
                  <small>Total {money(r.total)}</small>
                  <strong>{r.status === "posted" ? `Por pagar ${money(r.net_total - r.paid)}` : PURCHASE_STATE[purchaseState(r, today)].label}</strong>
                </span>
              </Link>
            ))}
          </div>
          <div className="sc-card sc-table-box sc-only-desktop p-0">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Número</th>
                  <th className="text-left">Proveedor</th>
                  <th className="text-center">Fecha</th>
                  <th className="text-center">Vence</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Por pagar</th>
                  <th className="text-center">Estado</th>
                  <th className="text-right">
                    <span className="sr-only">Ver</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`${base}/facturas/${r.id}`} className="sc-cell-link">
                        {purchaseLabel(r.number)}
                      </Link>
                      <span className="sc-cell-sub">Fact. {r.supplier_number}</span>
                    </td>
                    <td>{names[r.tercero_id]}</td>
                    <td className="text-center">{shortDate(r.issue_date)}</td>
                    <td className="text-center">{r.payment_form === "contado" ? "Contado" : shortDate(r.due_date)}</td>
                    <td className="text-right">{money(r.total)}</td>
                    <td className="text-right">{r.status === "posted" ? money(r.net_total - r.paid) : "—"}</td>
                    <td className="text-center">
                      <PurchaseTag state={purchaseState(r, today)} />
                    </td>
                    <td className="text-right">
                      <Link href={`${base}/facturas/${r.id}`} className="sc-btn sc-btn-sm">
                        Ver
                      </Link>
                    </td>
                  </tr>
                ))}
                {visible.length > 0 && (
                  <tr className="is-total">
                    <td colSpan={4}>Total · {plural(visible.length, "factura", "facturas")}</td>
                    <td className="text-right">{money(totals.total)}</td>
                    <td className="text-right">{money(totals.saldo)}</td>
                    <td colSpan={2} />
                  </tr>
                )}
              </tbody>
            </table>
            {visible.length === 0 && <p className="p-4 text-sm text-gray-600">Ninguna factura con estas fechas y este filtro.</p>}
          </div>
        </>
      )}
    </main>
  );
}
