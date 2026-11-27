"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { paramsFor } from "@/lib/payroll/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { todayBogota } from "@/lib/payroll/dates";
import EmptyState from "@/components/empty-state";
import InfoTip from "@/components/info-tip";
import { docText } from "@/components/ventas-ui";

type Employee = {
  id: string;
  first_name: string;
  last_name: string;
  doc_type: string;
  doc_number: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  hire_date: string;
  termination_date: string | null;
  contract_type: string;
  salary: number;
  integral_salary: boolean;
  transport_aid: boolean;
  arl_class: number;
  eps: string | null;
  pension_fund: string | null;
  severance_fund: string | null;
  ccf: string | null;
  bank_id: string | null;
  account_type: string | null;
  account_number: string | null;
};
type Bank = { id: string; name: string; ach_code: string | null };

type Form = Record<
  | "first_name" | "last_name" | "doc_type" | "doc_number" | "email" | "phone" | "position" | "hire_date"
  | "termination_date" | "contract_type" | "salary" | "arl_class" | "eps" | "pension_fund" | "severance_fund"
  | "ccf" | "bank_id" | "account_type" | "account_number",
  string
> & { integral_salary: boolean; transport_aid: boolean };

const EMPTY: Form = {
  first_name: "", last_name: "", doc_type: "CC", doc_number: "", email: "", phone: "", position: "",
  hire_date: "", termination_date: "", contract_type: "indefinido", salary: "", arl_class: "1", eps: "",
  pension_fund: "", severance_fund: "", ccf: "", bank_id: "", account_type: "ahorros", account_number: "",
  integral_salary: false, transport_aid: true,
};

const DOC_TYPES = [
  ["CC", "Cédula de ciudadanía"],
  ["CE", "Cédula de extranjería"],
  ["TI", "Tarjeta de identidad"],
  ["PA", "Pasaporte"],
  ["PEP", "Permiso especial de permanencia"],
  ["PPT", "Permiso por protección temporal"],
];
const ARL = [
  ["1", "Riesgo I (mínimo): oficinas, ventas"],
  ["2", "Riesgo II (bajo): algunos procesos de manufactura"],
  ["3", "Riesgo III (medio): conductores, procesos industriales"],
  ["4", "Riesgo IV (alto): transporte de carga, procesos con riesgo"],
  ["5", "Riesgo V (máximo): trabajo en alturas, minería, construcción"],
];

const fromEmployee = (e: Employee): Form => ({
  first_name: e.first_name, last_name: e.last_name, doc_type: e.doc_type, doc_number: e.doc_number,
  email: e.email ?? "", phone: e.phone ?? "", position: e.position ?? "", hire_date: e.hire_date,
  termination_date: e.termination_date ?? "", contract_type: e.contract_type, salary: String(Number(e.salary)),
  arl_class: String(e.arl_class), eps: e.eps ?? "", pension_fund: e.pension_fund ?? "",
  severance_fund: e.severance_fund ?? "", ccf: e.ccf ?? "", bank_id: e.bank_id ?? "",
  account_type: e.account_type ?? "ahorros", account_number: e.account_number ?? "",
  integral_salary: e.integral_salary, transport_aid: e.transport_aid,
});

export default function EmpleadosClient({ companyId }: { companyId: string }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [showRetired, setShowRetired] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { table: taxTable } = useTaxTable();
  const p = taxTable ? paramsFor(todayBogota(), taxTable) : null;
  const today = todayBogota();
  // Salario mínimo del año, si ya está aprobado
  const smmlv = p && !p.missing.includes("smmlv") ? p.smmlv : null;

  async function fetchAll() {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const [emp, bk, mem] = await Promise.all([
      supabase.from("employees").select("*").eq("company_id", companyId).order("last_name"),
      supabase.from("banks").select("id, name, ach_code").order("name"),
      supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle(),
    ]);
    return { emp, bk, role: (mem.data?.role as string | undefined) ?? null };
  }

  function apply(res: Awaited<ReturnType<typeof fetchAll>>) {
    if (res.emp.error) {
      setError(res.emp.error.message);
      return;
    }
    setEmployees((res.emp.data as Employee[]) ?? []);
    setBanks((res.bk.data as Bank[]) ?? []);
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

  const visible = useMemo(
    () => employees.filter((e) => showRetired || !e.termination_date || e.termination_date >= today),
    [employees, showRetired, today],
  );
  const bankName = (id: string | null) => banks.find((b) => b.id === id)?.name ?? "";

  function startNew() {
    setForm({ ...EMPTY, hire_date: today });
    setEditing("new");
    setError(null);
    setStatus(null);
  }

  function startEdit(e: Employee) {
    setForm(fromEmployee(e));
    setEditing(e.id);
    setError(null);
    setStatus(null);
  }

  const set = (key: keyof Form, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));

  async function handleSave(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setError(null);
    setStatus(null);
    const salary = Number(form.salary);
    if (!(salary > 0)) return setError("Escribe el salario mensual.");
    const account = form.account_number.replace(/\D/g, "");
    if (account && !form.bank_id) return setError("Elige el banco de la cuenta.");
    if (form.termination_date && form.termination_date < form.hire_date) {
      return setError("La fecha de retiro no puede ser anterior a la de ingreso.");
    }
    const row = {
      company_id: companyId,
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      doc_type: form.doc_type,
      doc_number: form.doc_number.replace(/[^0-9A-Za-z]/g, ""),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      position: form.position.trim() || null,
      hire_date: form.hire_date,
      termination_date: form.termination_date || null,
      contract_type: form.contract_type,
      salary,
      integral_salary: form.integral_salary,
      transport_aid: form.transport_aid,
      arl_class: Number(form.arl_class),
      eps: form.eps.trim() || null,
      pension_fund: form.pension_fund.trim() || null,
      severance_fund: form.severance_fund.trim() || null,
      ccf: form.ccf.trim() || null,
      bank_id: account ? form.bank_id : null,
      account_type: account ? form.account_type : null,
      account_number: account || null,
    };
    setSaving(true);
    const supabase = createSupabaseBrowserClient();
    const res =
      editing === "new"
        ? await supabase.from("employees").insert(row)
        : await supabase.from("employees").update(row).eq("id", editing as string);
    setSaving(false);
    if (res.error) {
      setError(
        res.error.code === "23505"
          ? "Ya existe un empleado con ese documento."
          : res.error.code === "23514"
            ? "Revisa los datos: el documento admite de 3 a 15 letras o números y la cuenta solo números."
            : res.error.message,
      );
      return;
    }
    setStatus(editing === "new" ? "Empleado creado." : "Cambios guardados.");
    setEditing(null);
    apply(await fetchAll());
  }

  async function handleDelete(e: Employee) {
    if (!window.confirm(`¿Eliminar a ${e.first_name} ${e.last_name}?`)) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delError } = await supabase.from("employees").delete().eq("id", e.id);
    if (delError) {
      setError(
        delError.code === "23503"
          ? "No se puede eliminar porque ya tiene liquidaciones. Regístrale una fecha de retiro."
          : delError.message,
      );
      return;
    }
    setEditing(null);
    setStatus("Empleado eliminado.");
    apply(await fetchAll());
  }

  const aidLimit = smmlv ? `${money(2 * smmlv)} en ${p?.year}` : null;

  return (
    <main className="sc-page gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Empleados</h1>
          <p className="text-sm text-gray-600">Las personas con contrato laboral a las que les liquidas nómina.</p>
        </div>
        {canWrite && editing === null && (
          <button type="button" onClick={startNew} className="sc-btn-primary">
            Nuevo empleado
          </button>
        )}
      </header>

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      {editing !== null && (
        <form onSubmit={handleSave} className="sc-card flex flex-col gap-5">
          <h2 className="text-xl">{editing === "new" ? "Nuevo empleado" : "Editar empleado"}</h2>

          <fieldset className="sc-fieldset">
            <legend>Datos personales</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sc-field-label">
                Nombres
                <input required value={form.first_name} onChange={(e) => set("first_name", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Apellidos
                <input required value={form.last_name} onChange={(e) => set("last_name", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Tipo de documento
                <select value={form.doc_type} onChange={(e) => set("doc_type", e.target.value)} className="sc-input">
                  {DOC_TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field-label">
                Número de documento
                <input required inputMode="numeric" value={form.doc_number} onChange={(e) => set("doc_number", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Correo (opcional)
                <input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Teléfono (opcional)
                <input value={form.phone} onChange={(e) => set("phone", e.target.value)} className="sc-input" />
              </label>
            </div>
          </fieldset>

          <fieldset className="sc-fieldset">
            <legend>Contrato</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sc-field-label">
                Cargo
                <input value={form.position} onChange={(e) => set("position", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Fecha de ingreso
                <input type="date" required value={form.hire_date} onChange={(e) => set("hire_date", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Tipo de contrato
                <select value={form.contract_type} onChange={(e) => set("contract_type", e.target.value)} className="sc-input">
                  <option value="indefinido">Término indefinido</option>
                  <option value="fijo">Término fijo</option>
                  <option value="obra_labor">Obra o labor</option>
                </select>
              </label>
              <div className="sc-field-label">
                <span className="flex items-center">
                  <label htmlFor="emp-salary">Salario mensual</label>
                  <InfoTip>
                    El salario pactado por mes, sin auxilio de transporte.{smmlv ? ` En ${p?.year} el mínimo es ${money(smmlv)}.` : ""}
                  </InfoTip>
                </span>
                <input id="emp-salary" type="number" min="0" step="1" required value={form.salary} onChange={(e) => set("salary", e.target.value)} className="sc-input" />
              </div>
              <div className="sc-field-label">
                <span className="flex items-center">
                  <label htmlFor="emp-arl">Clase de riesgo (ARL)</label>
                  <InfoTip>Depende del trabajo que hace la persona. Define el porcentaje que la empresa paga a riesgos laborales, de 0,522 % (riesgo I) a 6,96 % (riesgo V).</InfoTip>
                </span>
                <select id="emp-arl" value={form.arl_class} onChange={(e) => set("arl_class", e.target.value)} className="sc-input">
                  {ARL.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col justify-end gap-2 text-sm">
                <span className="flex items-center">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.transport_aid} onChange={(e) => set("transport_aid", e.target.checked)} />
                    Tiene derecho a auxilio de transporte
                  </label>
                  <InfoTip>
                    Se paga solo a quien gana hasta 2 salarios mínimos{aidLimit ? ` (${aidLimit})` : ""}; el sistema lo calcula solo. Desmárcalo si no aplica, por ejemplo si la empresa le da el transporte.
                  </InfoTip>
                </span>
                <span className="flex items-center">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.integral_salary} onChange={(e) => set("integral_salary", e.target.checked)} />
                    Salario integral
                  </label>
                  <InfoTip>
                    Salario de al menos 13 mínimos que ya incluye las prestaciones (cesantías, intereses y prima). Cotiza sobre el 70 % y solo causa vacaciones.
                  </InfoTip>
                </span>
              </div>
            </div>
          </fieldset>

          <fieldset className="sc-fieldset">
            <legend>Seguridad social (opcional)</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sc-field-label">
                EPS
                <input value={form.eps} onChange={(e) => set("eps", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Fondo de pensiones
                <input value={form.pension_fund} onChange={(e) => set("pension_fund", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Fondo de cesantías
                <input value={form.severance_fund} onChange={(e) => set("severance_fund", e.target.value)} className="sc-input" />
              </label>
              <label className="sc-field-label">
                Caja de compensación
                <input value={form.ccf} onChange={(e) => set("ccf", e.target.value)} className="sc-input" />
              </label>
            </div>
          </fieldset>

          <fieldset className="sc-fieldset">
            <legend className="flex items-center">
              Cuenta para el pago
              <InfoTip>Se usa en el archivo plano del banco. Si la persona no tiene cuenta, déjalo vacío: queda para pago en efectivo.</InfoTip>
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="sc-field-label">
                Banco
                <select value={form.bank_id} onChange={(e) => set("bank_id", e.target.value)} className="sc-input">
                  <option value="">Sin cuenta (efectivo)</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field-label">
                Tipo de cuenta
                <select value={form.account_type} onChange={(e) => set("account_type", e.target.value)} className="sc-input">
                  <option value="ahorros">Ahorros</option>
                  <option value="corriente">Corriente</option>
                </select>
              </label>
              <label className="sc-field-label">
                Número de cuenta
                <input inputMode="numeric" value={form.account_number} onChange={(e) => set("account_number", e.target.value)} className="sc-input" />
              </label>
            </div>
          </fieldset>

          {editing !== "new" && (
            <fieldset className="sc-fieldset">
              <legend className="flex items-center">
                Retiro
                <InfoTip>Si la persona deja la empresa, registra el último día trabajado. Se liquida hasta esa fecha y deja de aparecer en las nóminas siguientes.</InfoTip>
              </legend>
              <label className="sc-field-label sm:w-1/2">
                Fecha de retiro
                <input type="date" value={form.termination_date} onChange={(e) => set("termination_date", e.target.value)} className="sc-input" />
              </label>
            </fieldset>
          )}

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving} className="sc-btn-primary">
              {saving ? "Guardando..." : "Guardar"}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="sc-btn">
              Cancelar
            </button>
            {editing !== "new" && (
              <button
                type="button"
                onClick={() => {
                  const e = employees.find((x) => x.id === editing);
                  if (e) handleDelete(e);
                }}
                className="sc-btn ml-auto"
              >
                Eliminar
              </button>
            )}
          </div>
        </form>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl">Equipo</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} />
            Mostrar retirados
          </label>
        </div>
        {loaded && visible.length === 0 ? (
          <EmptyState title="Aún no tienes empleados">
            {canWrite ? "Crea el primero con el botón «Nuevo empleado»." : "Cuando el dueño o el contador los creen, aparecerán aquí."}
          </EmptyState>
        ) : (
          <div className="sc-card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Nombre</th>
                  <th className="text-left">Documento</th>
                  <th className="text-right">Salario</th>
                  <th className="text-left">Pago</th>
                  <th className="text-left">Estado</th>
                  {canWrite && <th />}
                </tr>
              </thead>
              <tbody>
                {visible.map((e) => {
                  const retired = !!e.termination_date && e.termination_date < today;
                  return (
                    <tr key={e.id}>
                      <td>
                        {canWrite ? (
                          <button type="button" className="sc-cell-link" onClick={() => startEdit(e)}>
                            {e.first_name} {e.last_name}
                          </button>
                        ) : (
                          <>
                            {e.first_name} {e.last_name}
                          </>
                        )}
                        {e.position && <span className="sc-effect">{e.position}</span>}
                      </td>
                      <td>
                        {docText({ doc_type: e.doc_type, doc_number: e.doc_number, check_digit: null })}
                      </td>
                      <td className="text-right">
                        {money(Number(e.salary))}
                        {e.integral_salary && <span className="sc-effect">integral</span>}
                      </td>
                      <td>
                        {e.account_number ? `${bankName(e.bank_id)} ····${e.account_number.slice(-4)}` : "Efectivo"}
                      </td>
                      <td>
                        <span className="sc-tag" data-status={retired ? "reversed" : "posted"}>
                          {retired ? "Retirado" : "Activo"}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="text-right">
                          <button type="button" onClick={() => startEdit(e)} className="sc-btn text-sm">
                            Editar
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
