"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import {
  INCOME_ACCOUNTS,
  VAT_OPTIONS,
  WITHHOLDING_OPTIONS,
  lineAmounts,
  vatLabel,
  type VatCode,
  type Withholding,
} from "@/lib/ventas/calc";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";

export type Product = {
  id: string;
  kind: "producto" | "servicio";
  name: string;
  code: string | null;
  unit: string;
  price: number;
  vat: VatCode;
  withholding: Withholding;
  income_account: string;
  is_active: boolean;
};

type Form = { kind: Product["kind"]; name: string; code: string; unit: string; price: string; vat: VatCode; withholding: Withholding; income_account: string; is_active: boolean };

const EMPTY: Form = { kind: "producto", name: "", code: "", unit: "Unidad", price: "", vat: "19", withholding: "compras", income_account: "4135", is_active: true };
const UNITS = ["Unidad", "Caja", "Paquete", "Docena", "Kilo", "Litro", "Metro", "Galón", "Hora", "Servicio"];

export default function ProductosClient({ companyId }: { companyId: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<"todos" | "producto" | "servicio">("todos");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [prod, mem] = await Promise.all([
      supabase.from("products").select("*").eq("company_id", companyId).order("name"),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
    ]);
    return { prod, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    if (res.prod.error) {
      setError(res.prod.error.message);
      return;
    }
    setProducts(((res.prod.data as Product[]) ?? []).map((p) => ({ ...p, price: Number(p.price) })));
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
    todos: products.length,
    producto: products.filter((p) => p.kind === "producto").length,
    servicio: products.filter((p) => p.kind === "servicio").length,
  };
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((p) => filter === "todos" || p.kind === filter)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.code ?? "").toLowerCase().includes(q));
  }, [products, filter, query]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const priceNumber = Math.round(Number(form.price.replace(/\./g, "").replace(",", ".")) || 0);
  const withVat = lineAmounts({ quantity: 1, unitPrice: priceNumber, discountPct: 0, vat: form.vat }).total;

  function setKind(kind: Form["kind"]) {
    setForm((f) => ({
      ...f,
      kind,
      withholding: kind === "servicio" ? (f.withholding === "compras" ? "servicios" : f.withholding) : f.withholding === "servicios" ? "compras" : f.withholding,
      income_account: kind === "servicio" && f.income_account === "4135" ? "4155" : kind === "producto" && f.income_account === "4155" ? "4135" : f.income_account,
      unit: kind === "servicio" && f.unit === "Unidad" ? "Servicio" : kind === "producto" && f.unit === "Servicio" ? "Unidad" : f.unit,
    }));
  }

  function startNew() {
    setForm(EMPTY);
    setEditing("new");
    setError(null);
    setStatus(null);
  }

  function startEdit(p: Product) {
    setForm({
      kind: p.kind,
      name: p.name,
      code: p.code ?? "",
      unit: p.unit,
      price: String(Math.round(p.price)),
      vat: p.vat,
      withholding: p.withholding,
      income_account: p.income_account,
      is_active: p.is_active,
    });
    setEditing(p.id);
    setError(null);
    setStatus(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    if (form.name.trim().length < 2) return setError("Escribe el nombre");
    setSaving(true);
    const row = {
      company_id: companyId,
      kind: form.kind,
      name: form.name.trim(),
      code: form.code.trim() || null,
      unit: form.unit,
      price: priceNumber,
      vat: form.vat,
      withholding: form.withholding,
      income_account: form.income_account,
      is_active: form.is_active,
    };
    const supabase = createSupabaseBrowserClient();
    const res = editing === "new" ? await supabase.from("products").insert(row) : await supabase.from("products").update(row).eq("id", editing!);
    setSaving(false);
    if (res.error) {
      setError(res.error.code === "23505" ? "Ya existe un producto con ese código" : res.error.message);
      return;
    }
    setStatus(editing === "new" ? "Producto creado." : "Cambios guardados.");
    setEditing(null);
    apply(await fetchAll());
  }

  async function handleDelete() {
    if (editing === null || editing === "new") return;
    if (!window.confirm(`¿Eliminar «${form.name}»? Las facturas que ya lo usan no cambian.`)) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delError } = await supabase.from("products").delete().eq("id", editing);
    if (delError) return setError(delError.message);
    setStatus("Producto eliminado.");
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
            <th className="text-right">Precio sin IVA</th>
            <th className="text-right">IVA</th>
            <th className="text-left">Cuenta de ingreso</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((p) => (
            <tr key={p.id} className={editing === p.id ? "is-selected" : undefined}>
              <td>
                {canWrite ? (
                  <button type="button" className="sc-cell-link" onClick={() => startEdit(p)}>
                    {p.name}
                  </button>
                ) : (
                  p.name
                )}
                <span className="sc-cell-sub">
                  {p.code || "Sin código"}
                  {!p.is_active && " · inactivo"}
                </span>
              </td>
              <td>{p.kind === "servicio" ? "Servicio" : "Producto"}</td>
              <td className="text-right">{money(p.price)}</td>
              <td className="text-right">{vatLabel(p.vat)}</td>
              <td>{p.income_account}</td>
            </tr>
          ))}
          {visible.length === 0 && (
            <tr>
              <td colSpan={5} className="text-gray-600">
                No hay productos con ese filtro.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  const formCard = editing !== null && (
    <form onSubmit={handleSave} className="sc-card sc-doc-aside flex flex-col gap-4" aria-label={editing === "new" ? "Nuevo producto o servicio" : "Editar producto"}>
      <div className="sc-head-row">
        <h2 className="sc-h2">{editing === "new" ? "Nuevo producto o servicio" : form.name}</h2>
        <button type="button" className="sc-link-btn" onClick={() => setEditing(null)}>
          Cerrar
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sc-form-field sm:col-span-2">
          <span>Tipo</span>
          <div className="sc-seg" role="group" aria-label="Tipo">
            <button type="button" aria-pressed={form.kind === "producto"} onClick={() => setKind("producto")}>
              Producto
            </button>
            <button type="button" aria-pressed={form.kind === "servicio"} onClick={() => setKind("servicio")}>
              Servicio
            </button>
          </div>
        </div>
        <label className="sc-form-field sm:col-span-2">
          Nombre
          <input className="sc-input" value={form.name} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label className="sc-form-field">
          Código o referencia (opcional)
          <input className="sc-input" value={form.code} onChange={(e) => set("code", e.target.value)} />
        </label>
        <label className="sc-form-field">
          Unidad
          <select className="sc-input" value={form.unit} onChange={(e) => set("unit", e.target.value)}>
            {UNITS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
        <label className="sc-form-field">
          Precio de venta sin IVA
          <input className="sc-input" inputMode="numeric" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="0" />
        </label>
        <label className="sc-form-field">
          <span>
            IVA
            <InfoTip>La mayoría paga 19 %. Algunos bienes pagan 5 % (como el café tostado) y otros son exentos o excluidos. Si dudas, confírmalo con tu contador.</InfoTip>
          </span>
          <select className="sc-input" value={form.vat} onChange={(e) => set("vat", e.target.value as VatCode)}>
            {VAT_OPTIONS.map((o) => (
              <option key={o.code} value={o.code}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="sc-form-field">
          Precio con IVA
          <input className="sc-input sc-readonly" value={money(withVat)} readOnly aria-readonly="true" />
        </label>
        <label className="sc-form-field">
          <span>
            Retención que te aplican
            <InfoTip>Con esto proponemos la retención en la factura: compras para productos, servicios para servicios y honorarios para trabajos profesionales.</InfoTip>
          </span>
          <select className="sc-input" value={form.withholding} onChange={(e) => set("withholding", e.target.value as Withholding)}>
            {WITHHOLDING_OPTIONS.map((o) => (
              <option key={o.code} value={o.code}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="sc-form-field sm:col-span-2">
          Cuenta de ingreso
          <select className="sc-input" value={form.income_account} onChange={(e) => set("income_account", e.target.value)}>
            {INCOME_ACCOUNTS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="sc-chip w-fit sm:col-span-2">
          <input type="checkbox" checked={form.is_active} onChange={(e) => set("is_active", e.target.checked)} />
          Disponible para facturar
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="sc-btn-primary">
          {saving ? "Guardando..." : editing === "new" ? "Crear" : "Guardar cambios"}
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
        <h1 className="text-3xl">Productos y servicios</h1>
        <p className="text-sm text-gray-600">Lo que vendes. Al elegirlo en una factura, el precio, el IVA y la cuenta de ingreso se llenan solos.</p>
      </header>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      {loaded && products.length === 0 && editing === null ? (
        <EmptyState title="Aún no tienes productos ni servicios">
          {canWrite ? (
            <>
              Crea lo que vendes para facturar más rápido. También puedes escribir líneas libres en la factura.{" "}
              <button type="button" className="sc-btn-primary mt-3" onClick={startNew}>
                Nuevo producto o servicio
              </button>
            </>
          ) : (
            "Cuando el dueño o el contador los creen, aparecerán aquí."
          )}
        </EmptyState>
      ) : (
        <>
          <div className="sc-toolbar">
            <div className="sc-seg" role="group" aria-label="Filtrar">
              {(["todos", "producto", "servicio"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === "todos" ? "Todos" : f === "producto" ? "Productos" : "Servicios"} ({counts[f]})
                </button>
              ))}
            </div>
            <span className="sc-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input className="sc-input" placeholder="Buscar por nombre o código" aria-label="Buscar por nombre o código" value={query} onChange={(e) => setQuery(e.target.value)} />
            </span>
            {canWrite && (
              <button type="button" className="sc-btn-primary sm:ml-auto" onClick={startNew}>
                Nuevo producto o servicio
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
