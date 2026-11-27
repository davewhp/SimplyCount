"use client";

// Estado de situación financiera a una fecha y estado de resultados por función para un periodo, con detalle por grupo o por cuenta.
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { addDays, shortDate } from "@/lib/ventas/calc";
import { closing, incomeStatement, missingNames, rollup, type Node, type TbRow } from "@/lib/reports";
import type { Cell } from "@/lib/xlsx";
import type { ExcelSpec } from "@/lib/descargas";
import { ExportButton, PrintButton } from "@/components/descargas";
import { rangeLabel } from "@/lib/periodos";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { PanelHead, SummaryStrip } from "@/components/panel";
import { Icon } from "@/components/icons";
import InfoTip from "@/components/info-tip";

const SECTIONS = [
  { cls: "1", label: "Activo" },
  { cls: "2", label: "Pasivo" },
  { cls: "3", label: "Patrimonio" },
] as const;

export default function EstadosClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  // Un solo periodo: el estado de resultados va del inicio al final y la situación financiera es al final (fecha de corte)
  const { selection, range, setSelection } = useDateFilter({ screen: "estados", companyId, today, defaultValue: { kind: "preset", key: "anio" }, capToday: true });
  const from = range.from ?? "";
  const to = range.to ?? today;
  const at = to;
  const [detail, setDetail] = useState<2 | 4>(2);
  const [company, setCompany] = useState({ name: "", nit: "" });
  const [bal, setBal] = useState<Node[]>([]);
  const [pnlNodes, setPnlNodes] = useState<Node[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!to || (from && from > to)) return;
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const tb = (d: string) => supabase.rpc("trial_balance", { p_company_id: companyId, p_date_to: d });
      const [bAt, bTo, bBefore, comp] = await Promise.all([
        tb(at),
        tb(to),
        from ? tb(addDays(from, -1)) : Promise.resolve({ data: [] as TbRow[], error: null }),
        supabase.from("companies").select("name, nit").eq("id", companyId).maybeSingle(),
      ]);
      const rows = [...((bAt.data as TbRow[] | null) ?? []), ...((bTo.data as TbRow[] | null) ?? [])];
      const need = missingNames(rows, {});
      const tpl = need.length ? await supabase.from("puc_template").select("code, name").in("code", need) : { data: [] };
      if (!active) return;
      const names = Object.fromEntries(((tpl.data as { code: string; name: string }[] | null) ?? []).map((t) => [t.code, t.name]));
      setBal(rollup((bAt.data as TbRow[] | null) ?? [], null, names));
      setPnlNodes(rollup((bTo.data as TbRow[] | null) ?? [], (bBefore.data as TbRow[] | null) ?? [], names));
      setCompany({ name: (comp.data?.name as string | undefined) ?? "", nit: (comp.data?.nit as string | undefined) ?? "" });
      setError(bAt.error?.message ?? bTo.error?.message ?? bBefore.error?.message ?? null);
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, at, from, to]);

  // Situación financiera: las cuentas de resultado (4 a 7) sin cerrar se muestran como utilidad del ejercicio dentro del patrimonio
  const cls = (c: string) => bal.find((n) => n.code === c);
  const result = ["4", "5", "6", "7"].reduce((s, c) => {
    const n = cls(c);
    return s + (n ? (c === "4" ? closing(n) : -closing(n)) : 0);
  }, 0);
  const totals = { "1": cls("1") ? closing(cls("1")!) : 0, "2": cls("2") ? closing(cls("2")!) : 0, "3": (cls("3") ? closing(cls("3")!) : 0) + result };
  const cuadra = Math.abs(totals["1"] - totals["2"] - totals["3"]) < 0.5;
  const rowsOf = (c: string) => bal.filter((n) => n.level === detail && n.code.startsWith(c) && Math.abs(closing(n)) >= 0.5);
  const pnl = incomeStatement(pnlNodes, detail);
  const net = pnl[pnl.length - 1]?.total ?? 0;

  function exportar(): ExcelSpec {
    const esf: Cell[][] = [["Código", "Cuenta", "Valor"]];
    const bold: number[] = [];
    for (const s of SECTIONS) {
      esf.push([s.cls, s.label.toUpperCase(), ""]);
      bold.push(esf.length - 1);
      rowsOf(s.cls).forEach((n) => esf.push([n.code, n.name, closing(n)]));
      if (s.cls === "3") esf.push(["", "Utilidad (pérdida) del ejercicio", result]);
      esf.push(["", `Total ${s.label.toLowerCase()}`, totals[s.cls]]);
      bold.push(esf.length - 1);
    }
    esf.push(["", "Total pasivo y patrimonio", totals["2"] + totals["3"]]);
    bold.push(esf.length - 1);
    const er: Cell[][] = [["Código", "Concepto", "Valor"]];
    const boldEr: number[] = [];
    for (const b of pnl) {
      for (const l of b.lines) {
        er.push(["", l.line.sign > 0 ? l.line.label : `Menos: ${l.line.label.toLowerCase()}`, l.amount]);
        boldEr.push(er.length - 1);
        l.detail.forEach((n) => er.push([n.code, n.name, n.d]));
      }
      er.push(["", b.label, b.total]);
      boldEr.push(er.length - 1);
    }
    const periodo = rangeLabel({ from: from || null, to });
    return {
      module: "informes",
      title: "Estados financieros",
      range: periodo,
      meta: { desde: from || null, hasta: to },
      sheets: [
        { name: "Situación financiera", title: `Estado de situación financiera · al ${shortDate(at)}`, rows: esf, bold },
        { name: "Estado de resultados", title: `Estado de resultados · ${periodo}`, rows: er, bold: boldEr },
      ],
    };
  }

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Estados financieros"
        subtitle={`${company.name}${company.nit ? ` · NIT ${company.nit}` : ""} · solo cuentan los asientos contabilizados`}
        actions={
          <>
            <ExportButton companyId={companyId} build={exportar} disabled={!loaded} />
            <PrintButton companyId={companyId} module="informes" title="Estados financieros" detail={rangeLabel({ from: from || null, to })}>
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
        presets={["mes", "mes-anterior", "anio", "anio-anterior"]}
        label="Periodo de los estados financieros"
      />
      <section className="sc-toolbar sc-noprint">
        <p className="m-0 flex-1 text-sm text-gray-600">
          La situación financiera es al {shortDate(at)} y los resultados van {from ? `del ${shortDate(from)}` : "desde el inicio"} al {shortDate(to)}.
        </p>
        <div className="sc-form-field sc-form-inline">
          <span>Detalle</span>
          <div className="sc-seg" role="group" aria-label="Detalle">
            <button type="button" aria-pressed={detail === 2} onClick={() => setDetail(2)}>
              Por grupo
            </button>
            <button type="button" aria-pressed={detail === 4} onClick={() => setDetail(4)}>
              Por cuenta
            </button>
          </div>
        </div>
      </section>
      {error && <p className="sc-alert" data-tone="warn">{error}</p>}

      <SummaryStrip
        items={[
          { label: "Lo que tienes (activo)", value: money(totals["1"]), icon: "building", tone: "indigo" },
          { label: "Lo que debes (pasivo)", value: money(totals["2"]), icon: "file", tone: "coral" },
          { label: "Lo que es tuyo (patrimonio)", value: money(totals["3"]), icon: "pie", tone: "mint" },
          { label: "Utilidad del periodo", value: money(net), icon: "trend", tone: "lav", ...(net < 0 ? { trend: "bad" as const } : {}) },
        ]}
      />

      <section className="sc-card">
        <div className="sc-head-row">
          <h2 className="sc-h2">
            Estado de situación financiera · al {shortDate(at)}
            <InfoTip>Lo que tiene la empresa (activo) es igual a lo que debe (pasivo) más lo que es de los socios (patrimonio).</InfoTip>
          </h2>
          <span className={`sc-chip ${cuadra ? "text-emerald-700" : "text-red-700"}`}>
            <Icon name={cuadra ? "check-circle" : "warn"} size={18} />
            {cuadra ? "Activo = pasivo + patrimonio" : "No cuadra: revisa los asientos"}
          </span>
        </div>
        <div className="sc-doc-cols mt-3">
          {[["1"], ["2", "3"]].map((col) => (
            <table key={col[0]} className="w-full text-sm">
              <tbody>
                {col.map((c) => {
                  const s = SECTIONS.find((x) => x.cls === c)!;
                  return [
                    <tr key={`${c}-h`} className="font-semibold">
                      <td colSpan={2}>{s.label}</td>
                    </tr>,
                    ...rowsOf(c).map((n) => (
                      <tr key={n.code}>
                        <td>
                          {n.name}
                          <span className="sc-code">{n.code}</span>
                        </td>
                        <td className="text-right">{money(closing(n))}</td>
                      </tr>
                    )),
                    c === "3" ? (
                      <tr key="result">
                        <td>Utilidad (pérdida) del ejercicio</td>
                        <td className="text-right">{money(result)}</td>
                      </tr>
                    ) : null,
                    <tr key={`${c}-t`} className="font-semibold">
                      <td>Total {s.label.toLowerCase()}</td>
                      <td className="text-right">{money(totals[c as "1" | "2" | "3"])}</td>
                    </tr>,
                  ];
                })}
                {col.length === 2 && (
                  <tr className="font-semibold">
                    <td>Total pasivo y patrimonio</td>
                    <td className="text-right">{money(totals["2"] + totals["3"])}</td>
                  </tr>
                )}
              </tbody>
            </table>
          ))}
        </div>
      </section>

      <section className="sc-card">
        <h2 className="sc-h2">
          Estado de resultados · {from ? `del ${shortDate(from)}` : "desde el inicio"} al {shortDate(to)}
        </h2>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {pnl.map((b) => [
              ...b.lines.flatMap((l) => [
                <tr key={l.line.key} className="font-medium">
                  <td>{l.line.sign > 0 ? l.line.label : `Menos: ${l.line.label.toLowerCase()}`}</td>
                  <td className="text-right">{money(l.amount)}</td>
                </tr>,
                ...l.detail.map((n) => (
                  <tr key={`${l.line.key}-${n.code}`} className="text-gray-600">
                    <td style={{ paddingLeft: 26 }}>
                      {n.name}
                      <span className="sc-code">{n.code}</span>
                    </td>
                    <td className="text-right">{money(n.d)}</td>
                  </tr>
                )),
              ]),
              <tr key={b.label} className="font-semibold">
                <td>= {b.label}</td>
                <td className={`text-right ${b.total < 0 ? "text-red-700" : ""}`}>{money(b.total)}</td>
              </tr>,
            ])}
          </tbody>
        </table>
      </section>
    </main>
  );
}
