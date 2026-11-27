"use client";

// Pagos a proveedores (comprobantes de egreso): lista, anulación y exportación.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money, plural } from "@/lib/format";
import { inRange, rangeLabel } from "@/lib/periodos";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { paymentLabel } from "@/lib/compras/calc";
import { downloadXlsx, fileName } from "@/lib/xlsx";
import EmptyState from "@/components/empty-state";
import { Icon } from "@/components/icons";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { METHOD_LABEL, StatusTag } from "@/components/ventas-ui";

type Pay = {
  id: string;
  number: number;
  tercero_id: string;
  payment_date: string;
  amount: number;
  method: string;
  reference: string | null;
  status: "posted" | "voided";
  treasury_accounts: { name: string } | null;
};

export default function PagosClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [rows, setRows] = useState<Pay[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [company, setCompany] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const { selection, range, setSelection } = useDateFilter({ screen: "compras-pagos", companyId, today, defaultValue: { kind: "preset", key: "todo" } });
  const shown = rows.filter((p) => inRange(p.payment_date, range));

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [pay, ter, mem, comp] = await Promise.all([
        supabase
          .from("supplier_payments")
          .select("id, number, tercero_id, payment_date, amount, method, reference, status, treasury_accounts(name)")
          .eq("company_id", companyId)
          .order("payment_date", { ascending: false })
          .order("number", { ascending: false }),
        supabase.from("terceros").select("id, name").eq("company_id", companyId),
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
      ]);
      if (!active) return;
      if (pay.error) {
        setError(pay.error.message);
        return;
      }
      setRows(((pay.data as unknown as Pay[]) ?? []).map((p) => ({ ...p, amount: Number(p.amount), number: Number(p.number) })));
      setNames(Object.fromEntries(((ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
      setCompany((comp.data?.name as string | undefined) ?? "");
      const role = mem.data?.role as string | undefined;
      setCanWrite(role === "owner" || role === "accountant");
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, reload]);

  async function anular(p: Pay) {
    if (!window.confirm(`¿Anular el pago ${paymentLabel(p.number)} por ${money(p.amount)}? Se crea el asiento inverso y la factura vuelve a quedar por pagar.`)) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createSupabaseBrowserClient().rpc("void_supplier_payment", { p_payment_id: p.id, p_date: today });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(`Pago ${paymentLabel(p.number)} anulado.`);
    setReload((n) => n + 1);
  }

  function exportar() {
    downloadXlsx(fileName("Pagos a proveedores", company, today), [
      {
        name: "Pagos",
        rows: [
          [`Pagos a proveedores · ${rangeLabel(range)}`],
          [],
          ["Comprobante", "Fecha", "Proveedor", "Cuenta", "Medio", "Referencia", "Valor", "Estado"],
          ...shown.map((p) => [paymentLabel(p.number), p.payment_date, names[p.tercero_id] ?? "", p.treasury_accounts?.name ?? "", METHOD_LABEL[p.method] ?? p.method, p.reference ?? "", p.amount, p.status === "voided" ? "Anulado" : "Registrado"]),
        ],
        boldRows: [0, 2],
      },
    ]);
  }

  const posted = shown.filter((p) => p.status === "posted");
  return (
    <main className="sc-page sc-page-wide">
      <header className="sc-head-row">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Pagos a proveedores</h1>
          <p className="text-sm text-gray-600">Cada pago descuenta lo que le debes al proveedor y sale de tu banco o caja.</p>
        </div>
        <span className="flex flex-wrap gap-2">
          <button type="button" className="sc-btn" onClick={exportar} disabled={!shown.length}>
            <Icon name="down" size={18} />
            Exportar a Excel
          </button>
          {canWrite && (
            <Link href={`/companies/${companyId}/compras/pagos/nuevo`} className="sc-btn-primary">
              <Icon name="plus" size={18} stroke={2} />
              Registrar pago
            </Link>
          )}
        </span>
      </header>
      {status && <p className="sc-alert" data-tone="ok">{status}</p>}
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}
      {loaded && rows.length === 0 ? (
        <EmptyState title="Todavía no has registrado pagos">Cuando le pagues a un proveedor, regístralo aquí para que la deuda baje.</EmptyState>
      ) : (
        <>
        <DateFilter
          value={selection}
          onChange={setSelection}
          today={today}
          presets={["todo", "mes", "mes-anterior", "anio"]}
          summary={plural(shown.length, "pago", "pagos")}
          label="Fecha de los pagos"
        />
        <div className="sc-card sc-table-box p-0">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Comprobante</th>
                <th className="text-center">Fecha</th>
                <th className="text-left">Proveedor</th>
                <th className="text-left">Salió de</th>
                <th className="text-right">Valor</th>
                <th className="text-center">Estado</th>
                <th className="text-right">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{paymentLabel(p.number)}</strong>
                    {p.reference && <span className="sc-cell-sub">{p.reference}</span>}
                  </td>
                  <td className="text-center">{shortDate(p.payment_date)}</td>
                  <td>{names[p.tercero_id]}</td>
                  <td>
                    {p.treasury_accounts?.name}
                    <span className="sc-cell-sub">{METHOD_LABEL[p.method] ?? p.method}</span>
                  </td>
                  <td className="text-right">{money(p.amount)}</td>
                  <td className="text-center">{p.status === "voided" ? <StatusTag status="reversed">Anulado</StatusTag> : <StatusTag status="posted">Registrado</StatusTag>}</td>
                  <td className="text-right">
                    {canWrite && p.status === "posted" && (
                      <button type="button" className="sc-btn sc-btn-sm" disabled={busy} onClick={() => anular(p)}>
                        Anular
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-gray-600">
                    No hay pagos en estas fechas.
                  </td>
                </tr>
              ) : (
                <tr className="is-total">
                  <td colSpan={4}>Total vigentes · {plural(posted.length, "pago", "pagos")}</td>
                  <td className="text-right">{money(posted.reduce((s, p) => s + p.amount, 0))}</td>
                  <td colSpan={2} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </>
      )}
    </main>
  );
}
