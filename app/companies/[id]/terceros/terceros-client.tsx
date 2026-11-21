"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { nitCheckDigit } from "@/lib/payroll/bank-files";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import { docText } from "@/components/ventas-ui";

export type Tercero = {
  id: string;
  person_kind: "juridica" | "natural";
  doc_type: string;
  doc_number: string;
  check_digit: number | null;
  name: string;
  trade_name: string | null;
  is_customer: boolean;
  is_supplier: boolean;
  vat_responsible: boolean;
  responsibilities: string[];
  withholds_income: boolean;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  payment_term_days: number;
};

type Form = Omit<Tercero, "id" | "check_digit" | "payment_term_days"> & { payment_term_days: string };

const EMPTY: Form = {
  person_kind: "juridica",
  doc_type: "NIT",
  doc_number: "",
  name: "",
  trade_name: "",
  is_customer: true,
  is_supplier: false,
  vat_responsible: true,
  responsibilities: ["R-99-PN"],
  withholds_income: true,
  email: "",
  phone: "",
  address: "",
  city: "",
  payment_term_days: "30",
};

const DOC_TYPES = [
  ["NIT", "NIT"],
  ["CC", "Cédula de ciudadanía"],
  ["CE", "Cédula de extranjería"],
  ["PA", "Pasaporte"],
  ["PPT", "Permiso por protección temporal"],
  ["TI", "Tarjeta de identidad"],
  ["NIT_EXT", "NIT de otro país"],
];
const RESPONSIBILITIES = [
  ["O-13", "Gran contribuyente (O-13)"],
  ["O-15", "Autorretenedor (O-15)"],
  ["O-23", "Agente de retención de IVA (O-23)"],
  ["O-47", "Régimen simple (O-47)"],
  ["R-99-PN", "Ninguna de estas (R-99-PN)"],
];
const TERMS = [
  ["0", "De contado"],
  ["8", "8 días"],
  ["15", "15 días"],
  ["30", "30 días"],
  ["45", "45 días"],
  ["60", "60 días"],
  ["90", "90 días"],
];

function taxSummary(t: Tercero) {
  if (t.responsibilities.includes("O-13")) return "Gran contribuyente";
  if (t.responsibilities.includes("O-47")) return "Régimen simple";
  return t.vat_responsible ? "Responsable de IVA" : "No responsable de IVA";
}

export default function TercerosClient({ companyId }: { companyId: string }) {
  const [terceros, setTerceros] = useState<Tercero[]>([]);
  const [owed, setOwed] = useState<Record<string, number>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<"todos" | "clientes" | "proveedores">("todos");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [ter, inv, mem] = await Promise.all([
      supabase.from("terceros").select("*").eq("company_id", companyId).order("name"),
      supabase.from("sales_invoices").select("tercero_id, net_total, paid").eq("company_id", companyId).eq("status", "posted"),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
    ]);
    return { ter, inv, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    if (res.ter.error) {
      setError(res.ter.error.message);
      return;
    }
    setTerceros((res.ter.data as Tercero[]) ?? []);
    const o: Record<string, number> = {};
    for (const i of res.inv.data ?? []) o[i.tercero_id] = (o[i.tercero_id] ?? 0) + Number(i.net_total) - Number(i.paid);
    setOwed(o);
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

  const counts = {
    todos: terceros.length,
    clientes: terceros.filter((t) => t.is_customer).length,
    proveedores: terceros.filter((t) => t.is_supplier).length,
  };
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return terceros
      .filter((t) => filter === "todos" || (filter === "clientes" ? t.is_customer : t.is_supplier))
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.doc_number.includes(q) || (t.trade_name ?? "").toLowerCase().includes(q))
      .sort((a, b) => (owed[b.id] ?? 0) - (owed[a.id] ?? 0) || a.name.localeCompare(b.name));
  }, [terceros, filter, query, owed]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dv = form.doc_type === "NIT" && /^\d{5,15}$/.test(form.doc_number) ? nitCheckDigit(form.doc_number) : null;

  function startNew() {
    setForm(EMPTY);
    setEditing("new");
    setError(null);
    setStatus(null);
  }

  function startEdit(t: Tercero) {
    setForm({
      ...t,
      trade_name: t.trade_name ?? "",
      email: t.email ?? "",
      phone: t.phone ?? "",
      address: t.address ?? "",
      city: t.city ?? "",
      payment_term_days: String(t.payment_term_days),
    });
    setEditing(t.id);
    setError(null);
    setStatus(null);
  }

  function setKind(kind: Form["person_kind"]) {
    setForm((f) => ({
      ...f,
      person_kind: kind,
      doc_type: kind === "natural" && f.doc_type === "NIT" ? "CC" : kind === "juridica" ? "NIT" : f.doc_type,
      withholds_income: kind === "juridica" ? f.withholds_income : false,
    }));
  }

  function toggleResp(code: string) {
    setForm((f) => {
      let r = f.responsibilities.includes(code) ? f.responsibilities.filter((x) => x !== code) : [...f.responsibilities, code];
      if (code === "R-99-PN" && r.includes("R-99-PN")) r = ["R-99-PN"];
      else if (code !== "R-99-PN") r = r.filter((x) => x !== "R-99-PN");
      return { ...f, responsibilities: r };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const docNumber = form.doc_number.replace(/[.\s]/g, "").trim();
    if (form.name.trim().length < 2) return setError("Escribe el nombre o la razón social");
    if (!/^[0-9A-Za-z-]{3,20}$/.test(docNumber)) return setError("Revisa el número de documento (solo números o letras, sin puntos)");
    if (!form.is_customer && !form.is_supplier) return setError("Marca si es cliente, proveedor o ambos");
    if (form.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) return setError("Revisa el correo");
    setSaving(true);
    const row = {
      company_id: companyId,
      person_kind: form.person_kind,
      doc_type: form.doc_type,
      doc_number: docNumber,
      check_digit: form.doc_type === "NIT" && /^\d+$/.test(docNumber) ? nitCheckDigit(docNumber) : null,
      name: form.name.trim(),
      trade_name: form.trade_name?.trim() || null,
      is_customer: form.is_customer,
      is_supplier: form.is_supplier,
      vat_responsible: form.vat_responsible,
      responsibilities: form.responsibilities,
      withholds_income: form.withholds_income,
      email: form.email?.trim() || null,
      phone: form.phone?.trim() || null,
      address: form.address?.trim() || null,
      city: form.city?.trim() || null,
      payment_term_days: Number(form.payment_term_days) || 0,
    };
    const supabase = createSupabaseBrowserClient();
    const res = editing === "new" ? await supabase.from("terceros").insert(row) : await supabase.from("terceros").update(row).eq("id", editing!);
    setSaving(false);
    if (res.error) {
      setError(res.error.code === "23505" ? "Ya existe un tercero con ese documento" : res.error.message);
      return;
    }
    setStatus(editing === "new" ? "Tercero creado." : "Cambios guardados.");
    setEditing(null);
    apply(await fetchAll());
  }

  async function handleDelete() {
    if (editing === null || editing === "new") return;
    if (!window.confirm(`¿Eliminar a ${form.name}?`)) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delError } = await supabase.from("terceros").delete().eq("id", editing);
    if (delError) {
      setError(delError.code === "23503" ? "No se puede eliminar: tiene facturas o cobros registrados" : delError.message);
      return;
    }
    setStatus("Tercero eliminado.");
    setEditing(null);
    apply(await fetchAll());
  }

  const list = (
    <div className="sc-card sc-table-box p-0">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left">Nombre</th>
            <th className="text-left">Tipo</th>
            <th className="text-left">Ciudad</th>
            <th className="text-left">Datos tributarios</th>
            <th className="text-right">Te debe</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((t) => (
            <tr key={t.id} className={editing === t.id ? "is-selected" : undefined}>
              <td>
                {canWrite ? (
                  <button type="button" className="sc-cell-link" onClick={() => startEdit(t)}>
                    {t.name}
                  </button>
                ) : (
                  t.name
                )}
                <span className="sc-cell-sub">{docText(t)}</span>
              </td>
              <td>
                <span className="flex flex-wrap gap-1">
                  {t.is_customer && <span className="sc-tag" data-kind="client">Cliente</span>}
                  {t.is_supplier && <span className="sc-tag" data-kind="supplier">Proveedor</span>}
                </span>
              </td>
              <td>{t.city || "—"}</td>
              <td>{taxSummary(t)}</td>
              <td className="text-right">{owed[t.id] ? money(owed[t.id]) : "—"}</td>
            </tr>
          ))}
          {visible.length === 0 && (
            <tr>
              <td colSpan={5} className="text-gray-600">
                No hay terceros con ese filtro.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  const formCard = editing !== null && (
    <form onSubmit={handleSave} className="sc-card sc-doc-aside flex flex-col gap-4" aria-label={editing === "new" ? "Nuevo tercero" : "Editar tercero"}>
      <div className="sc-head-row">
        <h2 className="sc-h2">{editing === "new" ? "Nuevo tercero" : form.name}</h2>
        <button type="button" className="sc-link-btn" onClick={() => setEditing(null)}>
          Cerrar
        </button>
      </div>

      <fieldset className="sc-fieldset">
        <legend>Identificación</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sc-form-field">
            <span>Tipo de persona</span>
            <div className="sc-seg" role="group" aria-label="Tipo de persona">
              <button type="button" aria-pressed={form.person_kind === "juridica"} onClick={() => setKind("juridica")}>
                Jurídica
              </button>
              <button type="button" aria-pressed={form.person_kind === "natural"} onClick={() => setKind("natural")}>
                Natural
              </button>
            </div>
          </div>
          <label className="sc-form-field">
            Tipo de documento
            <select className="sc-input" value={form.doc_type} onChange={(e) => set("doc_type", e.target.value)}>
              {DOC_TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="sc-form-field">
            Número
            <input className="sc-input" inputMode={form.doc_type === "NIT" || form.doc_type === "CC" ? "numeric" : "text"} value={form.doc_number} onChange={(e) => set("doc_number", e.target.value)} required />
          </label>
          {form.doc_type === "NIT" && (
            <label className="sc-form-field">
              <span>
                Dígito de verificación
                <InfoTip>Lo calculamos con el NIT, así no se te pasa un error al copiarlo.</InfoTip>
              </span>
              <input className="sc-input sc-readonly" value={dv ?? ""} readOnly aria-readonly="true" />
            </label>
          )}
          <label className="sc-form-field sm:col-span-2">
            {form.person_kind === "juridica" ? "Razón social" : "Nombres y apellidos"}
            <input className="sc-input" value={form.name} onChange={(e) => set("name", e.target.value)} required />
          </label>
          <label className="sc-form-field sm:col-span-2">
            Nombre comercial (opcional)
            <input className="sc-input" value={form.trade_name ?? ""} onChange={(e) => set("trade_name", e.target.value)} />
          </label>
        </div>
      </fieldset>

      <fieldset className="sc-fieldset">
        <legend>
          Datos tributarios
          <InfoTip>Están en la casilla 53 del RUT del tercero. Con ellos proponemos el IVA y las retenciones de cada factura.</InfoTip>
        </legend>
        <div className="flex flex-col gap-3">
          <div className="sc-form-field">
            <span>¿Es responsable de IVA?</span>
            <div className="sc-seg" role="group" aria-label="Responsable de IVA">
              <button type="button" aria-pressed={form.vat_responsible} onClick={() => set("vat_responsible", true)}>
                Sí
              </button>
              <button type="button" aria-pressed={!form.vat_responsible} onClick={() => set("vat_responsible", false)}>
                No
              </button>
            </div>
          </div>
          <div className="sc-form-field">
            <span>Responsabilidades</span>
            <div className="sc-chips">
              {RESPONSIBILITIES.map(([code, label]) => (
                <label key={code} className="sc-chip">
                  <input type="checkbox" checked={form.responsibilities.includes(code)} onChange={() => toggleResp(code)} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <label className="sc-chip w-fit">
            <input type="checkbox" checked={form.withholds_income} onChange={(e) => set("withholds_income", e.target.checked)} />
            Me practica retención en la fuente cuando me compra
          </label>
        </div>
      </fieldset>

      <fieldset className="sc-fieldset">
        <legend>Contacto</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="sc-form-field sm:col-span-2">
            Correo para enviar facturas
            <input className="sc-input" type="email" placeholder="correo@empresa.com" value={form.email ?? ""} onChange={(e) => set("email", e.target.value)} />
          </label>
          <label className="sc-form-field">
            Teléfono
            <input className="sc-input" inputMode="tel" placeholder="Ej.: 300 000 0000" value={form.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
          </label>
          <label className="sc-form-field">
            Ciudad
            <input className="sc-input" placeholder="Ej.: Barranquilla, Atlántico" value={form.city ?? ""} onChange={(e) => set("city", e.target.value)} />
          </label>
          <label className="sc-form-field sm:col-span-2">
            Dirección
            <input className="sc-input" value={form.address ?? ""} onChange={(e) => set("address", e.target.value)} />
          </label>
        </div>
      </fieldset>

      <fieldset className="sc-fieldset">
        <legend>Condiciones</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sc-form-field">
            <span>Es</span>
            <div className="sc-chips">
              <label className="sc-chip">
                <input type="checkbox" checked={form.is_customer} onChange={(e) => set("is_customer", e.target.checked)} />
                Cliente
              </label>
              <label className="sc-chip">
                <input type="checkbox" checked={form.is_supplier} onChange={(e) => set("is_supplier", e.target.checked)} />
                Proveedor
              </label>
            </div>
          </div>
          <label className="sc-form-field">
            Plazo de pago
            <select className="sc-input" value={form.payment_term_days} onChange={(e) => set("payment_term_days", e.target.value)}>
              {TERMS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="sc-btn-primary">
          {saving ? "Guardando..." : editing === "new" ? "Crear tercero" : "Guardar cambios"}
        </button>
        <button type="button" className="sc-btn" onClick={() => setEditing(null)}>
          Cancelar
        </button>
        {editing !== "new" && (
          <button type="button" className="sc-btn-warn ml-auto" onClick={handleDelete}>
            Eliminar
          </button>
        )}
      </div>
    </form>
  );

  return (
    <main className="sc-page sc-page-wide">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Terceros</h1>
        <p className="text-sm text-gray-600">
          Tus clientes y proveedores. Con sus datos tributarios, SimplyCount propone el IVA y las retenciones de cada factura.
        </p>
      </header>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      {loaded && terceros.length === 0 && editing === null ? (
        <EmptyState title="Aún no tienes terceros">
          {canWrite ? (
            <>
              Crea tus clientes para poder facturarles.{" "}
              <button type="button" className="sc-btn-primary mt-3" onClick={startNew}>
                Nuevo tercero
              </button>
            </>
          ) : (
            "Cuando el dueño o el contador los creen, aparecerán aquí."
          )}
        </EmptyState>
      ) : (
        <>
          <div className="sc-toolbar">
            <div className="sc-seg" role="group" aria-label="Filtrar terceros">
              {(["todos", "clientes", "proveedores"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === "todos" ? "Todos" : f === "clientes" ? "Clientes" : "Proveedores"} ({counts[f]})
                </button>
              ))}
            </div>
            <span className="sc-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input className="sc-input" placeholder="Buscar por nombre o NIT" aria-label="Buscar por nombre o NIT" value={query} onChange={(e) => setQuery(e.target.value)} />
            </span>
            {canWrite && (
              <button type="button" className="sc-btn-primary sm:ml-auto" onClick={startNew}>
                Nuevo tercero
              </button>
            )}
          </div>
          {editing !== null ? (
            <div className="sc-doc-cols">
              {list}
              {formCard}
            </div>
          ) : (
            list
          )}
        </>
      )}
    </main>
  );
}
