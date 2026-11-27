"use client";

// Balance de prueba por periodo (saldo anterior, débitos, créditos y saldo final, por niveles del PUC) y libro mayor de cada cuenta.
import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { addDays, shortDate } from "@/lib/ventas/calc";
import { closing, debitClass, LEVELS, missingNames, natural, opening, rollup, type Node, type TbRow } from "@/lib/reports";
import type { ExcelSpec } from "@/lib/descargas";
import { ExportButton, PrintButton } from "@/components/descargas";
import { rangeLabel } from "@/lib/periodos";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { PanelHead } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import EmptyState from "@/components/empty-state";

type LedgerRow = { entry_id: string; entry_date: string; description: string; debit: number; credit: number };
const LEVEL_PAD = [0, 14, 28, 42, 56];

export default function ReportsClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const { selection, range, setSelection } = useDateFilter({ screen: "balance", companyId, today, defaultValue: { kind: "preset", key: "anio" }, capToday: true });
  const from = range.from ?? "";
  const to = range.to ?? today;
  const [level, setLevel] = useState(6);
  const [company, setCompany] = useState({ name: "", nit: "" });
  const [nodes, setNodes] = useState<Node[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<Node | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!to || (from && from > to)) return;
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [tbTo, tbBefore, comp] = await Promise.all([
        supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: to }),
        from ? supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: addDays(from, -1) }) : Promise.resolve({ data: null, error: null }),
        supabase.from("companies").select("name, nit").eq("id", companyId).maybeSingle(),
      ]);
      const rows = (tbTo.data as TbRow[] | null) ?? [];
      const need = missingNames(rows, {});
      const tpl = need.length ? await supabase.from("puc_template").select("code, name").in("code", need) : { data: [] };
      if (!active) return;
      const names = Object.fromEntries(((tpl.data as { code: string; name: string }[] | null) ?? []).map((t) => [t.code, t.name]));
      setNodes(rollup(rows, (tbBefore.data as TbRow[] | null) ?? null, names));
      setCompany({ name: (comp.data?.name as string | undefined) ?? "", nit: (comp.data?.nit as string | undefined) ?? "" });
      setError(tbTo.error?.message ?? tbBefore.error?.message ?? null);
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, from, to]);

  useEffect(() => {
    if (!selected?.accountId) return;
    let active = true;
    createSupabaseBrowserClient()
      .rpc("account_ledger", { p_company_id: companyId, p_account_id: selected.accountId })
      .then(({ data, error: e }) => {
        if (!active) return;
        if (e) setError(e.message);
        setLedger(((data as LedgerRow[] | null) ?? []).map((l) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })));
      });
    return () => {
      active = false;
    };
  }, [companyId, selected]);

  const visible = nodes.filter((n) => n.level <= level);
  const roots = nodes.filter((n) => n.level === 1);
  const totalD = roots.reduce((s, n) => s + n.d, 0);
  const totalC = roots.reduce((s, n) => s + n.c, 0);
  const balanced = Math.abs(totalD - totalC) < 0.5;

  // Libro mayor de la cuenta elegida dentro del periodo
  const book = useMemo(() => {
    if (!selected) return null;
    const sign = debitClass(selected.code) ? 1 : -1;
    const before = ledger.filter((l) => from && l.entry_date < from);
    let bal = natural(selected.code, before.reduce((s, l) => s + l.debit, 0), before.reduce((s, l) => s + l.credit, 0));
    const start = bal;
    const rows = ledger
      .filter((l) => (!from || l.entry_date >= from) && l.entry_date <= to)
      .map((l) => {
        bal = Math.round((bal + sign * (l.debit - l.credit)) * 100) / 100;
        return { ...l, balance: bal };
      });
    return { start, rows, end: bal, d: rows.reduce((s, l) => s + l.debit, 0), c: rows.reduce((s, l) => s + l.credit, 0) };
  }, [selected, ledger, from, to]);

  function exportar(): ExcelSpec {
    const periodo = rangeLabel({ from: from || null, to });
    const tb = [
      ["Cuenta", "Código", "Nivel", "Saldo anterior", "Débitos", "Créditos", "Saldo final"],
      ...visible.map((n) => [n.name, n.code, LEVELS.find((l) => l.len === n.level)?.label ?? "", opening(n), n.d, n.c, closing(n)]),
      ["Totales", "", "", "", totalD, totalC, balanced ? "Cuadra" : "No cuadra"],
    ];
    const sheets: ExcelSpec["sheets"] = [
      { name: "Balance de prueba", rows: tb, bold: [tb.length - 1, ...visible.map((n, i) => (n.level === 1 ? i + 1 : -1)).filter((i) => i > 0)] },
    ];
    if (selected && book) {
      const lm = [
        ["Fecha", "Descripción", "Débito", "Crédito", "Saldo"],
        ["", "Saldo anterior", "", "", book.start],
        ...book.rows.map((l) => [l.entry_date, l.description, l.debit || "", l.credit || "", l.balance]),
        ["", "Totales y saldo final", book.d, book.c, book.end],
      ];
      sheets.push({ name: "Libro mayor", title: `Libro mayor · ${selected.name} (${selected.code}) · ${periodo}`, rows: lm, bold: [lm.length - 1] });
    }
    return {
      module: "informes",
      title: selected && book ? "Balance de prueba y libro mayor" : "Balance de prueba",
      range: periodo,
      file: "balance de prueba",
      meta: { desde: from || null, hasta: to, nivel: level, cuenta: selected?.code ?? null },
      sheets,
    };
  }

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Balance de prueba y libro mayor"
        subtitle={`${company.name}${company.nit ? ` · NIT ${company.nit}` : ""} · ${from ? `del ${shortDate(from)}` : "desde el inicio"} al ${shortDate(to)}`}
        actions={
          <>
            <ExportButton companyId={companyId} build={exportar} disabled={!loaded || nodes.length === 0} />
            <PrintButton
              companyId={companyId}
              module="informes"
              title={selected ? `Balance de prueba y libro mayor de ${selected.name}` : "Balance de prueba"}
              detail={rangeLabel({ from: from || null, to })}
            >
              Imprimir o PDF
            </PrintButton>
          </>
        }
      />

      <DateFilter
        value={selection}
        onChange={setSelection}
        today={today}
        range={range}
        presets={["todo", "mes", "mes-anterior", "anio"]}
        label="Periodo del balance de prueba"
      />
      <section className="sc-toolbar sc-noprint">
        <label className="sc-form-field sc-form-inline">
          Mostrar hasta el nivel
          <select className="sc-input" value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            {LEVELS.map((l) => (
              <option key={l.len} value={l.len}>
                {l.label} ({l.len === 8 ? "8+" : l.len} dígito{l.len > 1 ? "s" : ""})
              </option>
            ))}
          </select>
        </label>
        <span className={`sc-chip ml-auto ${balanced ? "text-emerald-700" : "text-red-700"}`}>
          <Icon name={balanced ? "check-circle" : "warn"} size={18} />
          {balanced ? "Cuadra: débitos = créditos" : `No cuadra: diferencia ${money(totalD - totalC)}`}
        </span>
      </section>
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}

      {loaded && nodes.length === 0 ? (
        <EmptyState title="Sin movimientos en este periodo">El balance de prueba aparece cuando contabilices movimientos.</EmptyState>
      ) : (
        <section className="sc-card sc-table-box p-0">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Cuenta</th>
                <th className="text-right">
                  Saldo anterior
                  <InfoTip>
                    Saldos según la naturaleza de la clase: activos, costos y gastos = débitos − créditos; pasivos, patrimonio e ingresos = créditos −
                    débitos. Un saldo negativo es contrario a la naturaleza (por ejemplo, el deterioro de cartera).
                  </InfoTip>
                </th>
                <th className="text-right">Débitos</th>
                <th className="text-right">Créditos</th>
                <th className="text-right">Saldo final</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((n) => (
                <tr key={n.code} className={`${n.level === 1 ? "font-semibold" : n.level === 2 ? "font-medium" : ""} ${selected?.code === n.code ? "is-selected" : ""}`}>
                  <td style={{ paddingLeft: LEVEL_PAD[LEVELS.findIndex((l) => l.len === n.level)] + 12 }}>
                    {n.accountId && n.d + n.c + n.prevD + n.prevC !== 0 ? (
                      <button type="button" className="sc-cell-link text-left" onClick={() => { setLedger([]); setSelected(n); }} title="Ver libro mayor">
                        {n.name}
                      </button>
                    ) : (
                      n.name
                    )}
                    <span className="sc-code">{n.code}</span>
                  </td>
                  <td className="text-right">{money(opening(n))}</td>
                  <td className="text-right">{n.d ? money(n.d) : ""}</td>
                  <td className="text-right">{n.c ? money(n.c) : ""}</td>
                  <td className="text-right">{money(closing(n))}</td>
                </tr>
              ))}
              <tr className="is-total">
                <td>Totales del periodo</td>
                <td />
                <td className="text-right">{money(totalD)}</td>
                <td className="text-right">{money(totalC)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {selected && book && (
        <section className="sc-card">
          <div className="sc-head-row">
            <h2 className="sc-h2">
              Libro mayor · {selected.name} <span className="sc-code">{selected.code}</span>
            </h2>
            <button type="button" className="sc-link-btn sc-noprint" onClick={() => setSelected(null)}>
              Cerrar
            </button>
          </div>
          <div className="sc-table-box mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-center">Fecha</th>
                  <th className="text-left">Descripción</th>
                  <th className="text-right">Débito</th>
                  <th className="text-right">Crédito</th>
                  <th className="text-right">Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr className="text-gray-600">
                  <td className="text-center">{from ? shortDate(addDays(from, -1)) : ""}</td>
                  <td>Saldo anterior</td>
                  <td />
                  <td />
                  <td className="text-right">{money(book.start)}</td>
                </tr>
                {book.rows.map((l, i) => (
                  <tr key={`${l.entry_id}-${i}`}>
                    <td className="text-center">{shortDate(l.entry_date)}</td>
                    <td>{l.description}</td>
                    <td className="text-right">{l.debit ? money(l.debit) : ""}</td>
                    <td className="text-right">{l.credit ? money(l.credit) : ""}</td>
                    <td className="text-right">{money(l.balance)}</td>
                  </tr>
                ))}
                {book.rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-gray-600">
                      Sin movimientos en el periodo.
                    </td>
                  </tr>
                )}
                <tr className="is-total">
                  <td />
                  <td>Totales y saldo final</td>
                  <td className="text-right">{money(book.d)}</td>
                  <td className="text-right">{money(book.c)}</td>
                  <td className="text-right">{money(book.end)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
