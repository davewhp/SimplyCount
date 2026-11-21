"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { receiptLabel, shortDate } from "@/lib/ventas/calc";
import EmptyState from "@/components/empty-state";
import { METHOD_LABEL, VentasNav } from "@/components/ventas-ui";

type Receipt = {
  id: string;
  number: number;
  receipt_date: string;
  tercero_id: string;
  treasury_account_id: string | null;
  amount: number;
  method: string;
  reference: string | null;
  ret_income: number;
  ret_vat: number;
  ret_ica: number;
  advance_used: number;
  advance_created: number;
  applied: number;
  status: "posted" | "voided";
};

export default function CobrosClient({ companyId }: { companyId: string }) {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [accounts, setAccounts] = useState<Record<string, string>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [rec, ter, tr, mem] = await Promise.all([
      supabase.from("receipts").select("*").eq("company_id", companyId).order("number", { ascending: false }),
      supabase.from("terceros").select("id, name").eq("company_id", companyId),
      supabase.from("treasury_accounts").select("id, name").eq("company_id", companyId),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
    ]);
    return { rec, ter, tr, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    if (res.rec.error) {
      setError(res.rec.error.message);
      return;
    }
    const num = (v: unknown) => Number(v);
    setReceipts(
      ((res.rec.data as Record<string, unknown>[]) ?? []).map((r) => ({
        ...(r as unknown as Receipt),
        amount: num(r.amount),
        ret_income: num(r.ret_income),
        ret_vat: num(r.ret_vat),
        ret_ica: num(r.ret_ica),
        advance_used: num(r.advance_used),
        advance_created: num(r.advance_created),
        applied: num(r.applied),
      })),
    );
    setNames(Object.fromEntries(((res.ter.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
    setAccounts(Object.fromEntries(((res.tr.data as { id: string; name: string }[]) ?? []).map((t) => [t.id, t.name])));
    setCanWrite(res.role === "owner" || res.role === "accountant");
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
  }, [companyId]);

  async function handleVoid(r: Receipt) {
    if (!window.confirm(`¿Anular el cobro ${receiptLabel(r.number)}? Las facturas vuelven a quedar por cobrar.`)) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.rpc("void_receipt", { p_receipt_id: r.id, p_date: todayBogota() });
    setBusy(false);
    if (e) return setError(e.message);
    setStatus(`Cobro ${receiptLabel(r.number)} anulado con su asiento inverso.`);
    apply(await fetchAll());
  }

  const base = `/companies/${companyId}/ventas`;
  return (
    <main className="sc-page sc-page-wide">
      <VentasNav companyId={companyId} />
      <header className="sc-head-row">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Cobros</h1>
          <p className="text-sm text-gray-600">El dinero que te pagan tus clientes y las facturas a las que se aplicó.</p>
        </div>
        {canWrite && (
          <Link href={`${base}/cobros/nuevo`} className="sc-btn-primary">
            Registrar cobro
          </Link>
        )}
      </header>
      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      {loaded && receipts.length === 0 ? (
        <EmptyState title="Aún no tienes cobros">Cuando un cliente te pague, regístralo aquí y su factura baja de la cartera.</EmptyState>
      ) : (
        <div className="sc-card sc-table-box p-0">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Cobro</th>
                <th className="text-left">Fecha</th>
                <th className="text-left">Cliente</th>
                <th className="text-left">Entró a</th>
                <th className="text-right">Recibido</th>
                <th className="text-right">Retenciones</th>
                <th className="text-right">Aplicado</th>
                <th className="text-right">Saldo a favor</th>
                <th className="text-left">Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{receiptLabel(r.number)}</strong>
                    <span className="sc-cell-sub">
                      {METHOD_LABEL[r.method] ?? r.method}
                      {r.reference ? ` · ${r.reference}` : ""}
                    </span>
                  </td>
                  <td>{shortDate(r.receipt_date)}</td>
                  <td>{names[r.tercero_id]}</td>
                  <td>{r.treasury_account_id ? accounts[r.treasury_account_id] : r.advance_used ? "Saldo a favor" : "—"}</td>
                  <td className="text-right">{money(r.amount)}</td>
                  <td className="text-right">{money(r.ret_income + r.ret_vat + r.ret_ica)}</td>
                  <td className="text-right">{money(r.applied)}</td>
                  <td className="text-right">{r.advance_created ? money(r.advance_created) : r.advance_used ? `usó ${money(r.advance_used)}` : "—"}</td>
                  <td>
                    <span className="sc-tag" data-status={r.status === "voided" ? "reversed" : "posted"}>
                      {r.status === "voided" ? "Anulado" : "Vigente"}
                    </span>
                  </td>
                  <td className="text-right">
                    {canWrite && r.status === "posted" && (
                      <button type="button" className="sc-link-btn" disabled={busy} onClick={() => handleVoid(r)}>
                        Anular
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
