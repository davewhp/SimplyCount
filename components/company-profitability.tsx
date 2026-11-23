"use client";

// Mis empresas · Rentabilidad de tus empresas: ventas, utilidad neta, margen, mes a mes, lo que más pesa y si
// gana o pierde, para todas las empresas a las que tiene acceso (le sirve al contador que lleva varias).
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { money } from "@/lib/format";
import { companyStatus, fillMonths, firstActiveMonth, monthsBetween, periodRange, pl, toMonthRow, type MonthRow, type PeriodKey } from "@/lib/rentabilidad";
import { StatusTag } from "@/components/ventas-ui";
import { MarginBar, PeriodPicker, Sparkline } from "@/components/rentabilidad-ui";

type Company = { id: string; name: string; nit: string };
const ROLE: Record<string, string> = { owner: "Propietario", accountant: "Contador", viewer: "Consulta" };
const STATE = {
  ok: { tag: "paid", label: "Con utilidad" },
  low: { tag: "partial", label: "Margen bajo" },
  loss: { tag: "due", label: "En pérdida" },
  empty: { tag: "draft", label: "Sin movimientos" },
} as const;

// La fecha de hoy solo en el navegador: Mis empresas se prerenderiza y no puede llevar la fecha del build
const noSubscribe = () => () => {};

export default function CompanyProfitability({ companies }: { companies: Company[] }) {
  const [period, setPeriod] = useState<PeriodKey>("anio");
  const today = useSyncExternalStore(noSubscribe, todayBogota, () => "");
  const { from, to } = today ? periodRange(period, today) : { from: "", to: "" };
  const ids = companies.map((c) => c.id).join(",");
  const [state, setState] = useState<{ key: string; rows: MonthRow[]; roles: Record<string, string>; error: string | null } | null>(null);

  useEffect(() => {
    if (!ids || !from) return;
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const [mon, mem] = await Promise.all([
        supabase.rpc("profitability_months", { p_company_ids: ids.split(","), p_from: from, p_to: to }),
        supabase.from("memberships").select("company_id, role").eq("user_id", userData.user?.id ?? ""),
      ]);
      if (!active) return;
      setState({
        key: `${ids}|${from}|${to}`,
        rows: ((mon.data as Record<string, unknown>[] | null) ?? []).map(toMonthRow),
        roles: Object.fromEntries(((mem.data as { company_id: string; role: string }[] | null) ?? []).map((m) => [m.company_id, m.role])),
        error: mon.error?.message ?? null,
      });
    })();
    return () => {
      active = false;
    };
  }, [ids, from, to]);

  if (companies.length === 0 || !today) return null;
  return (
    <CompanyProfitabilityView
      companies={companies}
      rows={state?.rows ?? null}
      roles={state?.roles ?? {}}
      error={state?.error ?? null}
      loading={state?.key !== `${ids}|${from}|${to}`}
      period={period}
      onPeriod={setPeriod}
      from={from}
      to={to}
    />
  );
}

export function CompanyProfitabilityView({
  companies,
  rows,
  roles,
  error,
  loading,
  period,
  onPeriod,
  from,
  to,
}: {
  companies: Company[];
  rows: MonthRow[] | null;
  roles: Record<string, string>;
  error: string | null;
  loading: boolean;
  period: PeriodKey;
  onPeriod: (k: PeriodKey) => void;
  from: string;
  to: string;
}) {
  const months = monthsBetween(from, to);
  const items = companies.map((c) => {
    const all = fillMonths(rows ?? [], months, c.id);
    const first = firstActiveMonth(all);
    const shown = first ? all.filter((m) => m.month >= first) : [];
    const p = pl(shown);
    return { c, p, spark: shown.map((m) => pl([m]).net), ...companyStatus(p) };
  });
  const withData = items.filter((i) => i.status !== "empty");
  const losing = items.filter((i) => i.status === "loss").length;
  const order = { loss: 0, low: 1, ok: 2, empty: 3 } as const;
  const sorted = [...items].sort((a, b) => order[a.status] - order[b.status] || b.p.sales - a.p.sales);

  return (
    <section className="sc-panel-card" aria-busy={loading}>
      <header className="sc-panel-card-head">
        <div>
          <h3>Rentabilidad de tus empresas</h3>
          <p>Cuál gana, cuál pierde y qué se lleva la plata en cada una</p>
        </div>
      </header>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <PeriodPicker value={period} onChange={onPeriod} only={["mes", "anio", "12m"]} />
        {rows && !loading && withData.length > 0 && (
          <span className="text-sm text-gray-600">
            {withData.length - losing} de {withData.length} con utilidad
            {losing > 0 ? ` · ${losing} en pérdida` : ""}
          </span>
        )}
      </div>
      {error && (
        <p className="sc-alert" data-tone="warn">
          {error}
        </p>
      )}
      {!rows ? (
        <p className="text-sm text-gray-600">Cargando…</p>
      ) : (
        <div className={loading ? "sc-table-box opacity-60" : "sc-table-box"}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Empresa</th>
                <th className="text-right">Ventas</th>
                <th className="text-right">Utilidad neta</th>
                <th className="text-right">Margen neto</th>
                <th className="text-left">Mes a mes</th>
                <th className="text-left">Lo que más pesa</th>
                <th className="text-left">Estado</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ c, p, spark, status, weight }) => (
                <tr key={c.id}>
                  <td>
                    <Link className="sc-cell-link" href={`/companies/${c.id}/rentabilidad`}>
                      {c.name}
                    </Link>
                    <span className="sc-cell-sub">
                      NIT {c.nit}
                      {roles[c.id] ? ` · ${ROLE[roles[c.id]] ?? roles[c.id]}` : ""}
                    </span>
                  </td>
                  <td className="text-right">{money(p.sales)}</td>
                  <td className={p.net < 0 ? "text-right sc-neg" : "text-right"}>
                    <strong>{money(p.net)}</strong>
                  </td>
                  <td className="text-right">{status === "empty" ? <span className="sc-muted">—</span> : <MarginBar value={p.netMargin} />}</td>
                  <td>
                    <Sparkline values={spark} label={`Utilidad neta mes a mes de ${c.name}`} />
                  </td>
                  <td>
                    {weight ? (
                      <>
                        {weight.label}
                        <span className="sc-cell-sub">{weight.per100} de cada $ 100 que vende</span>
                      </>
                    ) : (
                      <span className="sc-muted">—</span>
                    )}
                  </td>
                  <td>
                    <StatusTag status={STATE[status].tag}>{STATE[status].label}</StatusTag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sc-note mt-3">
        Aparecen todas las empresas a las que tienes acceso, como dueño o como contador. Las cifras salen de la contabilidad de cada una; el mes que va en curso puede cambiar.
      </p>
    </section>
  );
}
