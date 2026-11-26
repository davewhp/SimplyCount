"use client";

// Perfil tributario: tu empresa, tu panel (los módulos que vas a usar), lo que dice tu RUT (casilla 53) y tus
// impuestos con sus vencimientos. Es el comienzo de la configuración inicial; se puede dejar para después,
// pero hay 5 días para completarlo.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { valueOn } from "@/lib/tax/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { DEPARTMENTS, municipalitiesOf } from "@/lib/dian/geo";
import { shortDay } from "@/lib/tax/calendar";
import {
  OTHER_OPTIONS,
  RENTA_OPTIONS,
  eInvoicing,
  formatNit,
  obligations,
  profileGaps,
  type PersonType,
  type TaxProfile,
  type VatPeriod,
} from "@/lib/tax/profile";
import { PanelHead } from "@/components/panel";
import { Icon, type IconName } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import { StatusTag } from "@/components/ventas-ui";
import { ModulePicker } from "@/components/module-picker";
import { MODULES, initialSelection, normalizeModules, notifyPanelChanged, type ModuleKey } from "@/lib/modules";

type Company = {
  name: string;
  nit: string;
  person_type: PersonType;
  ciiu: string | null;
  address: string | null;
  municipality_code: string | null;
  municipality_name: string | null;
  invoice_email: string | null;
  phone: string | null;
  rut_responsibilities: string[];
  vat_period: VatPeriod;
  vat_responsible: boolean;
  withholding_agent: boolean;
  large_taxpayer: boolean;
  tax_profile_completed_at: string | null;
  tax_profile_due_at: string;
  setup_completed: boolean;
  modules: string[] | null;
};
type Form = {
  name: string;
  person_type: PersonType;
  ciiu: string;
  dept: string;
  municipality: string;
  other_code: string;
  other_name: string;
  address: string;
  invoice_email: string;
  phone: string;
  renta: string;
  iva: "" | "si" | "no";
  vat_period: "" | VatPeriod;
  others: string[];
};
type StepState = "ok" | "now" | "wait" | "warn";

const OTHER = "otro";
const STEPS: { title: string; sub: string; icon: IconName }[] = [
  { title: "Tu empresa", sub: "Nombre, NIT, actividad y municipio", icon: "building" },
  { title: "Tu panel", sub: "Los módulos que vas a usar", icon: "grid" },
  { title: "Lo que dice tu RUT", sub: "Renta, IVA y demás responsabilidades", icon: "file" },
  { title: "Tus impuestos", sub: "Qué declaras y cuándo vence", icon: "calendar" },
  { title: "Cuentas y saldos", sub: "Bancos, caja y saldos de arranque", icon: "bank" },
];
const DOT: Record<StepState, IconName> = { ok: "check", now: "pencil", wait: "clock", warn: "warn" };

// Actividades frecuentes (CIIU rev. 4 A.C.); se puede escribir cualquier otro código de 4 números
const CIIU: [string, string][] = [
  ["4711", "Supermercados, tiendas y minimercados"],
  ["4719", "Almacenes con surtido variado"],
  ["4690", "Comercio al por mayor no especializado"],
  ["4752", "Ferreterías y pinturas"],
  ["4771", "Venta de ropa y accesorios"],
  ["4773", "Droguerías y cosméticos"],
  ["5611", "Restaurantes"],
  ["5613", "Cafeterías"],
  ["5630", "Bares y venta de bebidas"],
  ["1081", "Panaderías"],
  ["4111", "Construcción de vivienda"],
  ["4923", "Transporte de carga por carretera"],
  ["5511", "Hoteles"],
  ["6201", "Desarrollo de software"],
  ["6202", "Consultoría informática"],
  ["6810", "Arriendo de inmuebles propios"],
  ["6920", "Contabilidad y asesoría tributaria"],
  ["7020", "Consultoría de gestión"],
  ["7110", "Arquitectura e ingeniería"],
  ["7310", "Publicidad"],
  ["8559", "Educación y cursos"],
  ["8621", "Consultorios médicos"],
  ["9602", "Peluquerías y salones de belleza"],
];

const IVA_CODES = ["48", "49", "53"];

function toForm(c: Company): Form {
  const rut = c.rut_responsibilities ?? [];
  const fresh = rut.length === 0;
  const code = c.municipality_code ?? "";
  const known = municipalitiesOf(code.slice(0, 2)).some(([k]) => k === code);
  return {
    name: c.name,
    person_type: c.person_type,
    ciiu: c.ciiu ?? "",
    dept: code ? code.slice(0, 2) : "08",
    municipality: code ? (known ? code : OTHER) : "",
    other_code: known ? "" : code,
    other_name: known ? "" : (c.municipality_name ?? ""),
    address: c.address ?? "",
    invoice_email: c.invoice_email ?? "",
    phone: c.phone ?? "",
    renta: RENTA_OPTIONS.map((o) => o.code as string).find((x) => rut.includes(x)) ?? (fresh ? (c.person_type === "juridica" ? "05" : "") : "none"),
    iva: rut.includes("48") ? "si" : rut.includes("49") || rut.includes("53") ? "no" : fresh ? (c.vat_responsible ? "si" : "no") : "",
    vat_period: rut.includes("48") || (fresh && c.vat_responsible) ? c.vat_period : "",
    others: fresh
      ? [...(c.withholding_agent ? ["07"] : []), ...(c.large_taxpayer ? ["13"] : [])]
      : rut.filter((x) => OTHER_OPTIONS.some((o) => o.code === x)),
  };
}

function rutOf(f: Form): string[] {
  const iva = f.iva === "si" ? "48" : f.iva === "no" ? (f.person_type === "natural" ? "49" : "53") : "";
  return [f.renta === "none" ? "" : f.renta, iva, ...f.others].filter(Boolean);
}

export default function PerfilClient({ companyId }: { companyId: string }) {
  const base = `/companies/${companyId}`;
  const today = todayBogota();
  const [co, setCo] = useState<Company | null>(null);
  const { table: taxTable } = useTaxTable();
  const [role, setRole] = useState<string | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [reload, setReload] = useState(0);
  // Módulos que va marcando en el paso «Tu panel» (null hasta que entra al paso)
  const [panel, setPanel] = useState<Set<ModuleKey> | null>(null);
  // El plazo en hora de Colombia, igual que el aviso de la barra superior
  const [due, setDue] = useState<{ day: string; passed: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [{ data: userData }, comp] = await Promise.all([
        supabase.auth.getUser(),
        supabase
          .from("companies")
          .select(
            "name, nit, person_type, ciiu, address, municipality_code, municipality_name, invoice_email, phone, rut_responsibilities, vat_period, vat_responsible, withholding_agent, large_taxpayer, tax_profile_completed_at, tax_profile_due_at, setup_completed, modules",
          )
          .eq("id", companyId)
          .single(),
      ]);
      const mem = await supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle();
      if (!active) return;
      if (comp.error) return setMsg({ tone: "warn", text: comp.error.message });
      const c = comp.data as Company;
      const dueMs = new Date(c.tax_profile_due_at).getTime();
      setDue({ day: new Date(dueMs).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }), passed: dueMs <= Date.now() });
      setCo(c);
      setF(toForm(c));
      setRole((mem.data?.role as string | undefined) ?? null);
    })();
    return () => {
      active = false;
    };
  }, [companyId, reload]);

  const profile: TaxProfile | null = useMemo(
    () => (co && co.tax_profile_completed_at ? { person_type: co.person_type, nit: co.nit, rut: co.rut_responsibilities, vat_period: co.vat_period, municipality_name: co.municipality_name } : null),
    [co],
  );
  const list = useMemo(() => (profile ? obligations(profile, today) : []), [profile, today]);

  if (!co || !f) {
    return (
      <main className="sc-page">
        {msg ? <p className="sc-alert" data-tone="warn">{msg.text}</p> : <p className="text-sm text-gray-600">Cargando…</p>}
      </main>
    );
  }

  const canEdit = role === "owner" || role === "accountant";
  const done = !!co.tax_profile_completed_at;
  const current = step ?? (done ? 3 : 0);
  // Las empresas que ya tenían el perfil quedaron con todo encendido: para ellas el panel ya está listo
  const panelReady = !!co.modules || done;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => (p ? { ...p, [k]: v } : p));
  const towns = municipalitiesOf(f.dept);
  const munCode = f.municipality === OTHER ? f.other_code.trim() : f.municipality;
  const munName = f.municipality === OTHER ? f.other_name.trim() : (towns.find(([k]) => k === f.municipality)?.[1] ?? "");
  const step1Gaps = profileGaps({ person_type: f.person_type, ciiu: f.ciiu, address: f.address, municipality_code: munCode || null, invoice_email: f.invoice_email, rut: ["48"] }).filter(
    (g) => !g.startsWith("cómo") && !g.startsWith("si cobras"),
  );
  const states: StepState[] = [
    step1Gaps.length === 0 && current !== 0 ? "ok" : current === 0 ? "now" : "wait",
    panelReady && current !== 1 ? "ok" : current === 1 ? "now" : "wait",
    done && current !== 2 ? "ok" : current === 2 ? "now" : "wait",
    done && current !== 3 ? "ok" : current === 3 ? "now" : "wait",
    co.setup_completed ? "ok" : "wait",
  ];
  const doneCount = (step1Gaps.length === 0 ? 1 : 0) + (panelReady ? 1 : 0) + (done ? 2 : 0) + (co.setup_completed ? 1 : 0);
  const natural = f.person_type === "natural";
  const picked = panel ?? new Set<ModuleKey>();
  const dueDay = due?.day ?? today;
  const overdue = !done && !!due?.passed;
  const later = co.setup_completed ? base : `${base}/setup`;

  function toggle(code: string) {
    setF((p) => (p ? { ...p, others: p.others.includes(code) ? p.others.filter((x) => x !== code) : [...p.others, code] } : p));
  }

  // Paso «Tu panel»: la persona natural nueva arranca sin nada marcado; la jurídica, con todo encendido.
  // Si vuelve al paso 1 y cambia a persona jurídica, lo básico se marca solo.
  function goPanel() {
    if (!co || !f) return;
    const person = f.person_type;
    setPanel((cur) => new Set(normalizeModules(cur ?? initialSelection(co.modules, person, !co.modules && !co.tax_profile_completed_at), person)));
    setMsg(null);
    setStep(1);
  }

  async function savePanel() {
    if (!f || !panel) return;
    setBusy(true);
    setMsg(null);
    const { data, error } = await createSupabaseBrowserClient().rpc("set_company_modules", {
      p_company_id: companyId,
      p_modules: normalizeModules(panel, f.person_type),
      p_person_type: f.person_type,
    });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setCo((c) => (c ? { ...c, modules: (data as string[] | null) ?? c.modules } : c));
    notifyPanelChanged();
    setStep(2);
  }

  // Desde «Tus impuestos»: enciende facturación electrónica si el RUT la exige y estaba apagada
  async function turnOn(key: ModuleKey) {
    if (!co || !co.modules) return;
    setBusy(true);
    const { data, error } = await createSupabaseBrowserClient().rpc("set_company_modules", {
      p_company_id: companyId,
      p_modules: normalizeModules([...co.modules, key], co.person_type),
    });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setCo((c) => (c ? { ...c, modules: (data as string[] | null) ?? c.modules } : c));
    notifyPanelChanged();
  }

  async function save() {
    if (!f) return;
    setBusy(true);
    setMsg(null);
    const { error } = await createSupabaseBrowserClient().rpc("save_tax_profile", {
      p_company_id: companyId,
      p_profile: {
        name: f.name,
        person_type: f.person_type,
        ciiu: f.ciiu,
        address: f.address,
        municipality_code: munCode,
        municipality_name: munName,
        invoice_email: f.invoice_email,
        phone: f.phone,
        vat_period: f.vat_period,
        rut: rutOf(f),
      },
    });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setStep(3);
    setReload((n) => n + 1);
  }

  const askPeriod = f.iva === "si" && f.renta !== "47" && !f.others.includes("13");
  const rentaOptions = f.person_type === "juridica" ? RENTA_OPTIONS : [...RENTA_OPTIONS.filter((o) => o.code !== "04"), { code: "none", label: "No declaro renta" }];
  const lastYear = Number(today.slice(0, 4)) - 1;
  const uvtLast = taxTable ? valueOn(taxTable, "uvt", `${lastYear}-06-30`) : null;
  const uvt92 = uvtLast ? `$${(92000 * uvtLast).toLocaleString("es-CO")} (92.000 UVT)` : "92.000 UVT";

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead title="Perfil tributario" subtitle="Cuéntanos cómo es tu empresa: con eso te decimos qué impuestos declaras y cuándo vencen." />
      {!done && (
        <p className="sc-alert" data-tone={overdue ? "warn" : undefined}>
          {overdue
            ? "El plazo para completar el perfil tributario ya pasó. Complétalo para seguir usando la empresa."
            : `Tienes hasta el ${shortDay(dueDay)} para completarlo. Mientras tanto puedes usar la app.`}
        </p>
      )}
      {!canEdit && <p className="sc-alert">Puedes ver el perfil. Lo cambian el dueño o el contador.</p>}

      <div className="sc-wizard">
        <section className="sc-card" aria-label="Avance">
          <h2 className="sc-h2">Tu avance</h2>
          <p className="text-sm text-gray-600">{doneCount} de 5 pasos listos</p>
          <div className="sc-progress" aria-hidden="true">
            <i style={{ width: `${doneCount * 20}%` }} />
          </div>
          <ol className="sc-steps">
            {STEPS.map((s, i) => {
              const tone = states[i];
              const body = (
                <>
                  <span className="sc-step-dot" data-tone={tone}>
                    <Icon name={DOT[tone]} size={16} />
                  </span>
                  <span>
                    <strong>
                      {i + 1}. {s.title}
                    </strong>
                    <small>{i === 0 && step1Gaps.length === 0 ? `NIT ${formatNit(co.nit)}${munName ? ` · ${munName}` : ""}` : s.sub}</small>
                  </span>
                </>
              );
              return (
                <li key={s.title}>
                  {i === 4 ? (
                    <Link className="sc-step" href={`${base}/setup`}>
                      {body}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="sc-step"
                      aria-current={i === current ? "step" : undefined}
                      disabled={i === 3 && !done}
                      onClick={() => (i === 1 ? goPanel() : setStep(i))}
                    >
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <div className="sc-col">
          {current === 0 && (
            <section className="sc-card" aria-labelledby="pt-1">
              <h2 className="sc-h2" id="pt-1">
                1 · Tu empresa
              </h2>
              <fieldset disabled={!canEdit || busy} className="mt-3 flex flex-col gap-4">
                <div className="sc-grid-2">
                  <label className="sc-form-field">
                    Razón social
                    <input className="sc-input" value={f.name} maxLength={200} onChange={(e) => set("name", e.target.value)} />
                    <small className="text-gray-600">Como aparece en el RUT</small>
                  </label>
                  <div className="sc-form-field">
                    <span>NIT</span>
                    <strong className="sc-input" style={{ display: "flex", alignItems: "center" }}>
                      {formatNit(co.nit)}
                    </strong>
                    <small className="text-gray-600">La app calcula el dígito de verificación</small>
                  </div>
                </div>
                <div className="sc-form-field">
                  <span>Tipo de persona</span>
                  <div className="sc-seg" role="group" aria-label="Tipo de persona">
                    {(["juridica", "natural"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={f.person_type === t}
                        onClick={() => setF((p) => (p ? { ...p, person_type: t, renta: (t === "natural" && p.renta === "04") || (t === "juridica" && p.renta === "none") ? "" : p.renta } : p))}
                      >
                        {t === "juridica" ? "Persona jurídica" : "Persona natural"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sc-grid-2">
                  <label className="sc-form-field sc-span-2">
                    Actividad económica principal (CIIU)
                    <input
                      className="sc-input"
                      list="ciiu-list"
                      inputMode="numeric"
                      maxLength={4}
                      value={f.ciiu}
                      placeholder="Ej.: 4690"
                      onChange={(e) => set("ciiu", e.target.value.replace(/\D/g, "").slice(0, 4))}
                    />
                    <datalist id="ciiu-list">
                      {CIIU.map(([k, n]) => (
                        <option key={k} value={k}>
                          {n}
                        </option>
                      ))}
                    </datalist>
                    <small className="text-gray-600">
                      {CIIU.find(([k]) => k === f.ciiu)?.[1] ?? "4 números, casilla 46 del RUT. Escribe y escoge de la lista, o el código que tengas"}
                    </small>
                  </label>
                  <label className="sc-form-field">
                    Departamento
                    <select className="sc-input" value={f.dept} onChange={(e) => setF((p) => (p ? { ...p, dept: e.target.value, municipality: "" } : p))}>
                      {DEPARTMENTS.map(([k, n]) => (
                        <option key={k} value={k}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="sc-form-field">
                    Municipio
                    <select className="sc-input" value={f.municipality} onChange={(e) => set("municipality", e.target.value)}>
                      <option value="">Escoge…</option>
                      {towns.map(([k, n]) => (
                        <option key={k} value={k}>
                          {n} · {k}
                        </option>
                      ))}
                      <option value={OTHER}>Otro municipio (escribo el código)</option>
                    </select>
                    <small className="text-gray-600">Aquí declaras el ICA</small>
                  </label>
                  {f.municipality === OTHER && (
                    <>
                      <label className="sc-form-field">
                        Código del municipio (DANE)
                        <input className="sc-input" inputMode="numeric" maxLength={5} value={f.other_code} placeholder={`${f.dept}…`} onChange={(e) => set("other_code", e.target.value.replace(/\D/g, ""))} />
                        <small className="text-gray-600">5 números; está en el RUT, casilla 40</small>
                      </label>
                      <label className="sc-form-field">
                        Nombre del municipio
                        <input className="sc-input" value={f.other_name} maxLength={80} onChange={(e) => set("other_name", e.target.value)} />
                      </label>
                    </>
                  )}
                  <label className="sc-form-field sc-span-2">
                    Dirección
                    <input className="sc-input" value={f.address} maxLength={200} placeholder="Como aparece en el RUT" onChange={(e) => set("address", e.target.value)} />
                  </label>
                  <label className="sc-form-field">
                    Correo de la empresa
                    <input className="sc-input" type="email" value={f.invoice_email} maxLength={160} onChange={(e) => set("invoice_email", e.target.value)} />
                    <small className="text-gray-600">También recibe las facturas de tus proveedores</small>
                  </label>
                  <label className="sc-form-field">
                    Teléfono (opcional)
                    <input className="sc-input" type="tel" value={f.phone} maxLength={20} onChange={(e) => set("phone", e.target.value)} />
                  </label>
                </div>
              </fieldset>
              <p className="sc-note mt-4">Copia los datos tal cual están en tu RUT. ¿No lo tienes a mano? Puedes seguir y completarlo después.</p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                {!done && !overdue ? (
                  <Link className="sc-link-btn" href={later}>
                    Lo completo después
                  </Link>
                ) : (
                  <span />
                )}
                <span className="flex flex-wrap items-center gap-3">
                  {step1Gaps.length > 0 && <small className="text-gray-600">Falta {step1Gaps.join(", ")}</small>}
                  <button type="button" className="sc-btn-primary" disabled={step1Gaps.length > 0 || f.name.trim().length < 2} onClick={goPanel}>
                    Seguir
                    <Icon name="arrow-right" size={18} stroke={2} />
                  </button>
                </span>
              </div>
            </section>
          )}

          {current === 1 && (
            <section className="sc-card" aria-labelledby="pt-panel">
              <h2 className="sc-h2" id="pt-panel">
                2 · Arma tu panel
              </h2>
              <p className="text-sm text-gray-600">{natural ? "Persona natural · nada es obligatorio" : "Persona jurídica · lo básico viene incluido"}</p>
              <p className="mt-3">
                {natural
                  ? "Marca los módulos que vas a usar. Ninguno es obligatorio: los activas o quitas cuando quieras en Empresa › Tu panel."
                  : "Como persona jurídica, tu empresa lleva contabilidad, declara impuestos y factura: eso viene incluido. Apaga lo que no necesites ver."}
              </p>
              {/* El margen va afuera: .sc-wizard fieldset lo deja en cero */}
              <div className="mt-4">
                <fieldset disabled={!canEdit || busy}>
                  <ModulePicker person={f.person_type} value={picked} onChange={setPanel} />
                </fieldset>
              </div>
              <p className="sc-note mt-4">
                {natural ? (
                  <>
                    <strong>Siempre están</strong> Inicio y Empresa (perfil tributario, usuarios y Tu panel). <strong>Terceros</strong> y{" "}
                    <strong>Productos y servicios</strong> aparecen solos cuando marcas un módulo que los usa. Apagar un módulo no borra nada: solo lo quita del menú.
                  </>
                ) : (
                  <>
                    Tu menú tendrá{" "}
                    <strong>
                      {normalizeModules(picked, "juridica").length} de {MODULES.length} módulos
                    </strong>
                    . Apagar no borra nada: solo quita el módulo del menú y de los avisos de Inicio. Si en el perfil tributario la empresa pasa a persona natural, todo queda
                    opcional.
                  </>
                )}
              </p>
              {msg && (
                <p className="sc-alert mt-4" data-tone={msg.tone} role="alert">
                  {msg.text}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button type="button" className="sc-btn" onClick={() => setStep(0)}>
                  Atrás
                </button>
                <span className="flex flex-wrap items-center gap-3">
                  {canEdit && picked.size === 0 && <small className="text-gray-600">Marca al menos un módulo</small>}
                  {canEdit ? (
                    <button type="button" className="sc-btn-primary" disabled={busy || picked.size === 0} onClick={savePanel}>
                      {busy ? "Guardando…" : "Guardar y seguir"}
                      <Icon name="arrow-right" size={18} stroke={2} />
                    </button>
                  ) : (
                    <button type="button" className="sc-btn-primary" onClick={() => setStep(2)}>
                      Seguir
                      <Icon name="arrow-right" size={18} stroke={2} />
                    </button>
                  )}
                </span>
              </div>
            </section>
          )}

          {current === 2 && (
            <section className="sc-card" aria-labelledby="pt-2">
              <h2 className="sc-h2" id="pt-2">
                3 · Lo que dice tu RUT
                <InfoTip>Tu RUT trae estos números en la casilla 53. Te preguntamos en palabras sencillas y guardamos los códigos, para que tu contador los revise de un vistazo.</InfoTip>
              </h2>
              <fieldset disabled={!canEdit || busy} className="mt-3 flex flex-col gap-5">
                <div className="sc-form-field">
                  <span>¿Cómo declaras el impuesto de renta?</span>
                  <div className="sc-seg sc-seg-wrap" role="group" aria-label="Renta">
                    {rentaOptions.map((o) => (
                      <button key={o.code} type="button" aria-pressed={f.renta === o.code} onClick={() => set("renta", o.code)}>
                        {o.label}
                        {o.code !== "none" && <small> · {o.code}</small>}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sc-form-field">
                  <span>¿Cobras IVA en tus ventas?</span>
                  <div className="sc-seg sc-seg-wrap" role="group" aria-label="IVA">
                    <button type="button" aria-pressed={f.iva === "si"} onClick={() => set("iva", "si")}>
                      Sí, soy responsable de IVA <small>· 48</small>
                    </button>
                    <button type="button" aria-pressed={f.iva === "no"} onClick={() => set("iva", "no")}>
                      No cobro IVA <small>· {f.person_type === "natural" ? "49" : "53"}</small>
                    </button>
                  </div>
                </div>
                {askPeriod && (
                  <div className="sc-form-field">
                    <span>
                      ¿Tus ingresos de {lastYear} llegaron a {uvt92}?
                    </span>
                    <div className="sc-seg sc-seg-wrap" role="group" aria-label="Periodo del IVA">
                      <button type="button" aria-pressed={f.vat_period === "bimestral"} onClick={() => set("vat_period", "bimestral")}>
                        Sí: declaro IVA cada 2 meses
                      </button>
                      <button type="button" aria-pressed={f.vat_period === "cuatrimestral"} onClick={() => set("vat_period", "cuatrimestral")}>
                        No: declaro IVA cada 4 meses
                      </button>
                    </div>
                    <small className="text-gray-600">Los grandes contribuyentes siempre declaran cada 2 meses</small>
                  </div>
                )}
                <div className="sc-form-field">
                  <span>Marca también lo que aparezca en tu RUT</span>
                  <div className="sc-grid-2">
                    {OTHER_OPTIONS.map((o) => (
                      <label key={o.code} className="sc-chip sc-chip-check">
                        <input type="checkbox" checked={f.others.includes(o.code)} onChange={() => toggle(o.code)} />
                        <span>
                          <strong>{o.label}</strong> <small className="text-gray-600">· {o.code}</small>
                          <small className="block text-gray-600">{o.hint}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </fieldset>
              {msg && (
                <p className="sc-alert mt-4" data-tone={msg.tone} role="alert">
                  {msg.text}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button type="button" className="sc-btn" onClick={goPanel}>
                  Atrás
                </button>
                {canEdit && (
                  <button type="button" className="sc-btn-primary" disabled={busy || !f.renta || !f.iva || (askPeriod && !f.vat_period)} onClick={save}>
                    {busy ? "Guardando…" : "Ver mis impuestos"}
                    <Icon name="arrow-right" size={18} stroke={2} />
                  </button>
                )}
              </div>
            </section>
          )}

          {current === 3 &&
            (profile ? (
              <Impuestos
                co={co}
                profile={profile}
                list={list}
                base={base}
                onEdit={() => setStep(0)}
                canEdit={canEdit}
                feOff={!!co.modules && !co.modules.includes("fe")}
                onTurnOnFe={() => turnOn("fe")}
                busy={busy}
              />
            ) : (
              <p className="text-sm text-gray-600">Calculando tus impuestos…</p>
            ))}
        </div>
      </div>
    </main>
  );
}

function Impuestos({
  co,
  profile,
  list,
  base,
  onEdit,
  canEdit,
  feOff,
  onTurnOnFe,
  busy,
}: {
  co: Company;
  profile: TaxProfile;
  list: ReturnType<typeof obligations>;
  base: string;
  onEdit: () => void;
  canEdit: boolean;
  feOff: boolean;
  onTurnOnFe: () => void;
  busy: boolean;
}) {
  const fe = eInvoicing(profile);
  const digit = co.nit.split("-")[0].replace(/\D/g, "").slice(-1);
  const chips = [
    co.person_type === "juridica" ? "Persona jurídica" : "Persona natural",
    ...profile.rut.filter((c) => c === "05" || c === "47" || c === "04" || IVA_CODES.includes(c)).map((c) => `${labelOf(c)} · ${c}`),
    `NIT terminado en ${digit}`,
  ];
  return (
    <>
      <section className="sc-card" aria-labelledby="pt-3">
        <h2 className="sc-h2" id="pt-3">
          4 · Tus impuestos
        </h2>
        <p className="text-sm text-gray-600">Esto declaras y así vence para tu NIT</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.map((c) => (
            <span key={c} className="sc-tag" data-status="open">
              {c}
            </span>
          ))}
        </div>
        <div className="sc-table-box mt-3">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>Impuesto</th>
                <th>Cada cuánto</th>
                <th>Lo que sigue</th>
                <th>Vence</th>
              </tr>
            </thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.key}>
                  <td>
                    <strong>{o.name}</strong>
                    <span className="sc-cell-sub">{o.form}</span>
                  </td>
                  <td>{o.every}</td>
                  <td>{o.period}</td>
                  <td>
                    {o.due ? <strong>{shortDay(o.due)}</strong> : <span className="text-gray-600">—</span>}
                    {o.detail && <span className="sc-cell-sub">{o.detail}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sc-note mt-3">
          Las fechas salen del calendario de la DIAN (Decreto 2229 de 2023: un día hábil según el último dígito del NIT) y de los festivos, y se calculan solas cada año. Si tu
          RUT cambia, actualiza este perfil.
        </p>
        {canEdit && (
          <button type="button" className="sc-btn mt-3" onClick={onEdit}>
            <Icon name="pencil" size={16} />
            Editar perfil tributario
          </button>
        )}
      </section>
      <section className="sc-card" aria-labelledby="pt-fe">
        <h2 className="sc-h2" id="pt-fe">
          Facturación electrónica
        </h2>
        <div className="mt-2">
          <StatusTag status={fe.required ? "partial" : "open"}>{fe.required ? "Obligada a facturar electrónicamente" : "No obligada"}</StatusTag>
        </div>
        <p className="mt-2 text-sm">{fe.reason}</p>
        {fe.required && feOff ? (
          <>
            <p className="sc-alert mt-3" data-tone="warn">
              En Tu panel tienes apagada la facturación electrónica. Actívala para emitir tus facturas como pide la DIAN.
            </p>
            {canEdit && (
              <button type="button" className="sc-btn-primary mt-3" disabled={busy} onClick={onTurnOnFe}>
                <Icon name="receipt" size={16} />
                {busy ? "Activando…" : "Activar facturación electrónica"}
              </button>
            )}
          </>
        ) : (
          <Link className="sc-btn mt-3" href={`${base}/facturacion-electronica`}>
            <Icon name="receipt" size={16} />
            {fe.required ? "Configurar facturación electrónica" : "Facturar electrónicamente de todas formas"}
          </Link>
        )}
      </section>
      <div className="flex justify-end">
        <Link className="sc-btn-primary" href={co.setup_completed ? base : `${base}/setup`}>
          {co.setup_completed ? "Ir a Inicio" : "Siguiente: cuentas y saldos"}
          <Icon name="arrow-right" size={18} stroke={2} />
        </Link>
      </div>
    </>
  );
}

function labelOf(code: string): string {
  return (
    {
      "04": "Renta régimen especial",
      "05": "Renta régimen ordinario",
      "47": "Régimen Simple",
      "48": "Responsable de IVA",
      "49": "No responsable de IVA",
      "53": "No responsable de IVA",
    } as Record<string, string>
  )[code] ?? code;
}
