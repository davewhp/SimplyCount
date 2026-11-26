"use client";

// Cuenta personal › todas las facturas electrónicas del año: filtro por tipo, y la persona puede decir
// si una es ingreso, compra o no es suya (descartada), cambiar la categoría o quitarla.
import Link from "next/link";
import { useMemo, useState } from "react";
import { YearSelect, counterpart, dayShort, invoiceValue } from "@/components/personal-ui";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { CATEGORIES, CATEGORY_KEYS, DOC_TYPES } from "@/lib/personal/catalog";
import type { Category } from "@/lib/personal/einvoice";
import { rentaYear, yearTotals } from "@/lib/personal/renta";
import { usePersonal, yearOptions, type PersonalInvoice, type StoredKind } from "@/lib/personal/use-personal";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Filter = "todas" | "compra" | "ingreso" | "revisar" | "descartada";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "compra", label: "Compras" },
  { key: "ingreso", label: "Ingresos" },
  { key: "revisar", label: "Por revisar" },
  { key: "descartada", label: "No son mías" },
];
const KIND_LABEL: Record<StoredKind, string> = { compra: "Compra", ingreso: "Ingreso", revisar: "Por revisar", descartada: "No es mía" };

export default function FacturasPersonalesClient({
  companyId,
  initialYear,
  initialFilter,
}: {
  companyId: string;
  initialYear: number | null;
  initialFilter: string | null;
}) {
  const today = todayBogota();
  const [year, setYear] = useState(() => initialYear ?? rentaYear(today));
  const [filter, setFilter] = useState<Filter>(() => (FILTERS.some((f) => f.key === initialFilter) ? (initialFilter as Filter) : "todas"));
  const { data, error, reload } = usePersonal(companyId, year);
  const [edits, setEdits] = useState<Record<string, Partial<PersonalInvoice>>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const base = `/companies/${companyId}`;
  const canEdit = data?.role === "owner" || data?.role === "accountant";
  const invoices = useMemo(() => (data?.invoices ?? []).map((i) => ({ ...i, ...edits[i.id] })), [data, edits]);
  const totals = useMemo(() => yearTotals([], invoices, year), [invoices, year]);
  const count = (f: Filter) => (f === "todas" ? invoices.filter((i) => i.kind !== "descartada").length : invoices.filter((i) => i.kind === f).length);
  const shown = invoices.filter((i) => (filter === "todas" ? i.kind !== "descartada" : i.kind === filter));

  async function change(inv: PersonalInvoice, patch: Partial<Pick<PersonalInvoice, "kind" | "category">>) {
    setMsg(null);
    setEdits((e) => ({ ...e, [inv.id]: { ...e[inv.id], ...patch } }));
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.from("personal_invoices").update(patch).eq("id", inv.id);
    if (e) {
      setEdits((x) => {
        const next = { ...x };
        delete next[inv.id];
        return next;
      });
      setMsg(e.message);
    }
  }

  async function remove(inv: PersonalInvoice) {
    setMsg(null);
    setConfirmDelete(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.from("personal_invoices").delete().eq("id", inv.id);
    if (e) return setMsg(e.message);
    reload();
  }

  const nit = data?.company.nit ?? "";

  return (
    <main className="sc-page sc-page-wide gap-6">
      <header className="sc-panel-header sc-panel-head">
        <div>
          <p className="sc-eyebrow">
            Contabilidad personal · <YearSelect value={year} options={yearOptions(today)} onChange={setYear} />
          </p>
          <h1>Tus facturas electrónicas</h1>
        </div>
        <div className="sc-head-actions">
          <Link href={`${base}/personal#facturas`} className="sc-btn">
            Subir más facturas
          </Link>
        </div>
      </header>

      {(error || msg) && (
        <p className="sc-alert" data-tone="warn" role="alert">
          {error ?? msg}
        </p>
      )}

      {!data ? (
        !error && <p className="text-sm text-gray-600">Cargando…</p>
      ) : (
        <section className="sc-panel-card">
          <div className="sc-panel-card-head">
            <div className="sc-seg sc-seg-wrap" role="group" aria-label="Qué facturas ver">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label} ({count(f.key)})
                </button>
              ))}
            </div>
            <p className="text-sm text-gray-600">
              Ingresos facturados <strong>{money(totals.facturado)}</strong> · Compras <strong>{money(totals.compras)}</strong>
            </p>
          </div>

          {filter === "revisar" && count("revisar") > 0 && (
            <p className="sc-pnote mb-3">
              En estas facturas no aparece tu documento ({nit}) ni como quien la emite ni como quien la recibe, o vienen en otra moneda. Dinos si es un ingreso, una
              compra o si no es tuya.
            </p>
          )}

          {shown.length === 0 ? (
            <p className="text-sm text-gray-600">No hay facturas aquí.</p>
          ) : (
            <div className="sc-scroll-x">
              <table className="sc-ptable">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>De o para</th>
                    <th>Tipo</th>
                    <th>Categoría</th>
                    <th className="num">Valor</th>
                    {canEdit && <th aria-label="Quitar" />}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        {dayShort(inv.issue_date)}
                        <small>{[inv.doc_type !== "factura" ? DOC_TYPES[inv.doc_type] : null, inv.number].filter(Boolean).join(" · ")}</small>
                      </td>
                      <td>
                        {counterpart(inv)}
                        {inv.kind === "revisar" && (
                          <small>
                            Emite {inv.issuer_id ?? "sin documento"} · recibe {inv.customer_id ?? "sin documento"}
                            {inv.currency !== "COP" ? ` · en ${inv.currency}` : ""}
                          </small>
                        )}
                        {inv.kind !== "revisar" && inv.description && <small>{inv.description.slice(0, 80)}</small>}
                      </td>
                      <td>
                        {canEdit ? (
                          <select aria-label="Tipo" value={inv.kind} onChange={(e) => change(inv, { kind: e.target.value as StoredKind })}>
                            {(Object.keys(KIND_LABEL) as StoredKind[]).map((k) => (
                              <option key={k} value={k}>
                                {KIND_LABEL[k]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          KIND_LABEL[inv.kind]
                        )}
                      </td>
                      <td>
                        {inv.kind === "compra" ? (
                          canEdit ? (
                            <select aria-label="Categoría" value={inv.category} onChange={(e) => change(inv, { category: e.target.value as Category })}>
                              {CATEGORY_KEYS.map((c) => (
                                <option key={c} value={c}>
                                  {CATEGORIES[c]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            CATEGORIES[inv.category]
                          )
                        ) : (
                          <span className="text-gray-500">—</span>
                        )}
                      </td>
                      <td className="num">
                        {money(invoiceValue(inv))}
                        {inv.kind === "ingreso" && inv.taxes > 0 && <small>sin IVA</small>}
                      </td>
                      {canEdit && (
                        <td className="num">
                          {confirmDelete === inv.id ? (
                            <span className="inline-flex gap-1">
                              <button type="button" className="sc-btn-warn sc-btn-sm" onClick={() => remove(inv)}>
                                Quitar
                              </button>
                              <button type="button" className="sc-btn sc-btn-sm" onClick={() => setConfirmDelete(null)}>
                                No
                              </button>
                            </span>
                          ) : (
                            <button type="button" className="sc-btn-ghost sc-btn-sm" aria-label={`Quitar la factura de ${counterpart(inv)}`} onClick={() => setConfirmDelete(inv.id)}>
                              Quitar
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="sc-pnote">
            Los ingresos cuentan sin IVA y las compras con todo lo que pagaste. Las notas crédito restan. Quitar una factura la borra de SimplyCount; la puedes volver a
            subir.
          </p>
        </section>
      )}
    </main>
  );
}
