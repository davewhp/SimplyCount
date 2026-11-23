"use client";

// Asistente de facturación electrónica: datos fiscales, certificado digital, inscripción del software en la DIAN
// (factura y nómina), pruebas y numeración. Todavía no envía nada a la DIAN: deja todo listo para conectarla.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { formatNit } from "@/lib/tax/profile";
import { isUuid, RESPONSIBILITIES, daysUntil, profileMissing, remainingNumbers, stepStates, type Overview, type StepState } from "@/lib/dian/profile";
import { PanelHead } from "@/components/panel";
import { Icon, type IconName } from "@/components/icons";
import InfoTip from "@/components/info-tip";
import { StatusTag } from "@/components/ventas-ui";
import { uploadCertificate } from "./actions";

const STEPS: { title: string; icon: IconName }[] = [
  { title: "Datos de la empresa", icon: "building" },
  { title: "Certificado digital", icon: "shield" },
  { title: "Inscripción en la DIAN", icon: "flag" },
  { title: "Pruebas con la DIAN", icon: "clock" },
  { title: "Numeración", icon: "receipt" },
];
const DOT: Record<StepState, IconName> = { ok: "check", now: "pencil", wait: "clock", warn: "warn" };

type Msg = { tone: "ok" | "warn"; text: string } | null;

export default function FeClient({ companyId }: { companyId: string }) {
  const today = todayBogota();
  const [ov, setOv] = useState<Overview | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    createSupabaseBrowserClient()
      .rpc("dian_overview", { p_company_id: companyId })
      .then(({ data, error: e }) => {
        if (!active) return;
        if (e) setError(e.message);
        else setOv(data as Overview);
      });
    return () => {
      active = false;
    };
  }, [companyId, reload]);

  const summary = useMemo(() => (ov ? stepStates(ov, today) : null), [ov, today]);
  const current = step ?? summary?.first ?? 0;
  const refresh = () => setReload((n) => n + 1);

  if (error && !ov) return <main className="sc-page"><p className="sc-alert" data-tone="warn">{error}</p></main>;
  if (!ov || !summary) return <main className="sc-page"><p className="text-sm text-gray-600">Cargando…</p></main>;

  const owner = ov.role === "owner";

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Facturación electrónica"
        subtitle="Configúrala una vez y SimplyCount enviará tus facturas y tu nómina a la DIAN."
        actions={
          <span className="sc-tag" data-status="partial">
            <Icon name="info" size={14} />
            Aún no se envía nada a la DIAN
          </span>
        }
      />
      {!owner && (
        <p className="sc-alert">
          {ov.role === "accountant"
            ? "Como contador puedes completar los datos de la empresa y ver el avance. El certificado, la inscripción y la numeración los hace el dueño."
            : "Puedes ver el avance. Los cambios los hacen el dueño y el contador."}
        </p>
      )}

      <div className="sc-wizard">
        <section className="sc-card" aria-label="Avance">
          <h2 className="sc-h2">Tu avance</h2>
          <p className="text-sm text-gray-600">{summary.done} de 5 pasos listos</p>
          <div className="sc-progress" aria-hidden="true">
            <i style={{ width: `${summary.done * 20}%` }} />
          </div>
          <ol className="sc-steps">
            {STEPS.map((s, i) => {
              const tone: StepState = summary.states[i] === "ok" ? "ok" : i === current ? "now" : summary.states[i];
              return (
                <li key={s.title}>
                  <button type="button" className="sc-step" aria-current={i === current ? "step" : undefined} onClick={() => setStep(i)}>
                    <span className="sc-step-dot" data-tone={tone}>
                      <Icon name={DOT[tone]} size={16} />
                    </span>
                    <span>
                      <strong>
                        {i + 1}. {s.title}
                      </strong>
                      <small>{summary.detail[i]}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="sc-col">
          {current === 0 && <ProfileStep ov={ov} companyId={companyId} />}
          {current === 1 && <CertificateStep ov={ov} companyId={companyId} canEdit={owner} onSaved={refresh} />}
          {current === 2 && <RegistrationStep ov={ov} companyId={companyId} canEdit={owner} onSaved={refresh} />}
          {current === 3 && <TestsStep ov={ov} />}
          {current === 4 && <NumberingStep ov={ov} companyId={companyId} canEdit={owner} today={today} onSaved={refresh} />}
          <History ov={ov} />
        </div>
      </div>
    </main>
  );
}

function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p className="sc-alert" data-tone={msg.tone} role={msg.tone === "warn" ? "alert" : "status"}>
      {msg.text}
    </p>
  );
}

// ---------------------------------------------------------------- 1. Datos de la empresa (salen del perfil tributario)
function ProfileStep({ ov, companyId }: { ov: Overview; companyId: string }) {
  const c = ov.company;
  const missing = profileMissing(c);
  const resp = c.fiscal_responsibilities.map((code) => RESPONSIBILITIES.find((r) => r.code === code)?.label ?? code).join(", ");
  const rows: [string, string][] = [
    ["NIT", formatNit(c.nit)],
    ["Razón social", c.name],
    ["Tipo de persona", c.person_type === "juridica" ? "Persona jurídica" : "Persona natural"],
    ["Responsabilidades para la factura", resp],
    ["Actividad económica (CIIU)", c.ciiu ?? "Falta"],
    ["Dirección", c.address ?? "Falta"],
    ["Municipio", c.municipality_name ? `${c.municipality_name} · ${c.municipality_code}` : "Falta"],
    ["Correo", c.invoice_email ?? "Falta"],
    ["Responsable de IVA", c.vat_responsible ? "Sí" : "No"],
  ];
  return (
    <section className="sc-card" aria-labelledby="fe-1">
      <h2 className="sc-h2" id="fe-1">
        1 · Datos de la empresa
        <InfoTip>Salen del perfil tributario: así aparecerá tu empresa en cada factura electrónica y en la nómina electrónica.</InfoTip>
      </h2>
      <dl className="sc-dl mt-3">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {missing.length > 0 && (
        <p className="sc-alert mt-4" data-tone="warn">
          Falta {missing.join(", ")}. Complétalo en el perfil tributario.
        </p>
      )}
      <Link className="sc-btn mt-4" href={`/companies/${companyId}/perfil-tributario`}>
        <Icon name="pencil" size={16} />
        {missing.length > 0 ? "Completar en Perfil tributario" : "Editar en Perfil tributario"}
      </Link>
    </section>
  );
}

// ---------------------------------------------------------------- 2. Certificado digital
function CertificateStep({ ov, companyId, canEdit, onSaved }: { ov: Overview; companyId: string; canEdit: boolean; onSaved: () => void }) {
  const cert = ov.certificate;
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const days = cert ? daysUntil(cert.valid_to) : null;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const form = e.currentTarget;
    const r = await uploadCertificate(companyId, new FormData(form));
    setBusy(false);
    if (r.error) return setMsg({ tone: "warn", text: r.error });
    form.reset();
    setReplacing(false);
    setMsg(r.warning ? { tone: "warn", text: r.warning } : { tone: "ok", text: "Certificado validado y guardado." });
    onSaved();
  }
  async function remove() {
    if (!window.confirm("¿Quitar el certificado? Mientras no subas otro, la app no podrá firmar tus documentos.")) return;
    setBusy(true);
    const { error } = await createSupabaseBrowserClient().rpc("dian_delete_certificate", { p_company_id: companyId });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setMsg({ tone: "ok", text: "Certificado eliminado." });
    onSaved();
  }

  return (
    <>
      <section className="sc-card" aria-labelledby="fe-2">
        <h2 className="sc-h2" id="fe-2">
          2 · Certificado digital
          <InfoTip>Con él la app firma tus facturas y tu nómina. El archivo y su clave quedan cifrados: nadie puede descargarlos, ni siquiera tú. Solo se usan para firmar.</InfoTip>
        </h2>
        {cert && !replacing && (
          <>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusTag status={days! < 0 ? "due" : days! <= 30 ? "partial" : "paid"}>{days! < 0 ? "Vencido" : "Certificado válido"}</StatusTag>
              <StatusTag status="open">{days! < 0 ? `Venció el ${shortDate(cert.valid_to.slice(0, 10))}` : `Vence en ${days} días`}</StatusTag>
              {!cert.nit_matches && <StatusTag status="partial">El NIT no aparece en el certificado</StatusTag>}
            </div>
            <dl className="sc-dl mt-4">
              <div>
                <dt>Titular</dt>
                <dd>{/CN=([^,]+)/.exec(cert.subject)?.[1] ?? cert.subject}</dd>
              </div>
              <div>
                <dt>NIT del certificado</dt>
                <dd>{cert.nit_in_cert ? `${cert.nit_in_cert}${cert.nit_matches ? " · coincide con la empresa" : ""}` : "No aparece"}</dd>
              </div>
              <div>
                <dt>Emitido por</dt>
                <dd>{/CN=([^,]+)/.exec(cert.issuer)?.[1] ?? cert.issuer}</dd>
              </div>
              <div>
                <dt>Vigencia</dt>
                <dd>
                  {shortDate(cert.valid_from.slice(0, 10))} al {shortDate(cert.valid_to.slice(0, 10))}
                </dd>
              </div>
              <div>
                <dt>Tipo de llave</dt>
                <dd>{cert.key_type ?? "—"}</dd>
              </div>
              <div>
                <dt>Subido por</dt>
                <dd>
                  {cert.uploaded_by ?? "—"} · {shortDate(cert.uploaded_at.slice(0, 10))}
                </dd>
              </div>
            </dl>
            {canEdit && (
              <div className="mt-4 flex gap-2">
                <button type="button" className="sc-btn" onClick={() => setReplacing(true)}>
                  Reemplazar certificado
                </button>
                <button type="button" className="sc-btn" disabled={busy} onClick={remove}>
                  <Icon name="trash" size={16} />
                  Quitar
                </button>
              </div>
            )}
          </>
        )}
        {(!cert || replacing) &&
          (canEdit ? (
            <form className="mt-3 flex flex-col gap-3" onSubmit={submit}>
              <label className="sc-drop">
                <Icon name="down" size={22} />
                <strong className="mt-2 block">Escoge el archivo del certificado</strong>
                <span className="text-sm text-gray-600">Archivo .p12 o .pfx · la entidad te lo envía por correo</span>
                <input className="mt-3 block w-full text-sm" type="file" name="file" accept=".p12,.pfx,application/x-pkcs12" required />
              </label>
              <div className="sc-grid-2">
                <label className="sc-form-field">
                  Clave del certificado
                  <input className="sc-input" type="password" name="password" autoComplete="off" required />
                  <small className="text-gray-600">La que creaste al descargarlo</small>
                </label>
                <div className="sc-form-field justify-end">
                  <button type="submit" className="sc-btn-primary sc-btn-block" disabled={busy}>
                    {busy ? "Validando…" : "Validar y guardar"}
                  </button>
                </div>
              </div>
              <p className="sc-note">La app revisa que la clave abra el archivo, que el certificado esté vigente y que sea de esta empresa.</p>
              {replacing && (
                <button type="button" className="sc-link-btn self-start" onClick={() => setReplacing(false)}>
                  Cancelar
                </button>
              )}
            </form>
          ) : (
            <p className="mt-3 text-sm text-gray-600">Todavía no hay certificado. Lo sube el dueño de la empresa.</p>
          ))}
        <Notice msg={msg} />
      </section>
      <section className="sc-panel-card">
        <header className="sc-panel-card-head">
          <div>
            <h3>¿Dónde lo compro?</h3>
            <p>En una entidad de certificación acreditada por la ONAC</p>
          </div>
        </header>
        <ul className="sc-tl">
          <li>
            <span>
              Pide «certificado de firma digital para facturación electrónica, de persona jurídica»
              <small>A nombre de la empresa, con su mismo NIT</small>
            </span>
          </li>
          <li>
            <span>
              En token virtual (archivo .p12)
              <small>No en token físico (USB): de un USB no se puede sacar la llave para firmar</small>
            </span>
          </li>
          <li>
            <span>
              Te avisamos antes de que venza
              <small>Un mes antes, aquí y en el menú</small>
            </span>
          </li>
        </ul>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- 3. Inscripción en la DIAN
const PORTAL_STEPS: Record<"factura" | "nomina", string[]> = {
  factura: [
    "Entra a dian.gov.co › Factura electrónica › Habilitación como representante legal. La DIAN te envía el enlace de acceso al correo del RUT.",
    "Ve a Participantes › Facturador y toca «Configurar modos de operación».",
    "Escoge «Software propio», escribe el nombre «SimplyCount» y crea un PIN. Toca «Agregar».",
    "Abre el detalle del software y copia aquí el ID del software y el código del set de pruebas (TestSetId).",
  ],
  nomina: [
    "En el mismo portal de Habilitación, ve a Registro y habilitación › Documentos electrónicos › Nómina electrónica y Nómina de ajuste.",
    "Toca «Configurar modos de operación», escoge «Software propio», escribe «SimplyCount» y crea un PIN. Toca «Asociar».",
    "Abre el set de pruebas y copia aquí el ID del software y el código del set de pruebas (TestSetId).",
  ],
};

function RegistrationStep({ ov, companyId, canEdit, onSaved }: { ov: Overview; companyId: string; canEdit: boolean; onSaved: () => void }) {
  const [doc, setDoc] = useState<"factura" | "nomina">("factura");
  return (
    <section className="sc-card" aria-labelledby="fe-3">
      <h2 className="sc-h2" id="fe-3">
        3 · Inscripción en la DIAN
        <InfoTip>Es el único paso que se hace fuera de la app: en el portal de la DIAN registras a SimplyCount como el software de tu empresa.</InfoTip>
      </h2>
      <div className="sc-seg mt-3" role="group" aria-label="Documento">
        <button type="button" aria-pressed={doc === "factura"} onClick={() => setDoc("factura")}>
          Factura electrónica
        </button>
        <button type="button" aria-pressed={doc === "nomina"} onClick={() => setDoc("nomina")}>
          Nómina electrónica
        </button>
      </div>
      <SoftwareForm key={doc} doc={doc} ov={ov} companyId={companyId} canEdit={canEdit} onSaved={onSaved} />
    </section>
  );
}

function SoftwareForm({ doc, ov, companyId, canEdit, onSaved }: { doc: "factura" | "nomina"; ov: Overview; companyId: string; canEdit: boolean; onSaved: () => void }) {
  const row = ov.software.find((s) => s.doc_type === doc);
  const [sid, setSid] = useState(row?.software_id ?? "");
  const [pin, setPin] = useState("");
  const [testSet, setTestSet] = useState(row?.test_set_id ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const sidBad = sid.trim() !== "" && !isUuid(sid);
  const setBad = testSet.trim() !== "" && !isUuid(testSet);

  async function save() {
    setBusy(true);
    setMsg(null);
    const { error } = await createSupabaseBrowserClient().rpc("dian_save_software", {
      p_company_id: companyId,
      p_doc_type: doc,
      p_software_id: sid,
      p_pin: pin,
      p_test_set_id: testSet,
    });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setPin("");
    setMsg({ tone: "ok", text: `Inscripción de ${doc === "factura" ? "factura" : "nómina"} electrónica guardada.` });
    onSaved();
  }

  return (
    <>
      <ol className="sc-portal-steps">
        {PORTAL_STEPS[doc].map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ol>
      <fieldset disabled={!canEdit || busy} className="sc-grid-2 mt-4">
        <label className="sc-form-field sc-span-2">
          ID del software
          <input className="sc-input" value={sid} spellCheck={false} placeholder="00000000-0000-0000-0000-000000000000" onChange={(e) => setSid(e.target.value.trim())} aria-invalid={sidBad} />
          <small className={sidBad ? "text-red-700" : "text-gray-600"}>{sidBad ? "Debe tener el formato 8-4-4-4-12, como lo muestra la DIAN" : "Lo da la DIAN al agregar el software"}</small>
        </label>
        <label className="sc-form-field">
          PIN del software
          <input className="sc-input" type="password" value={pin} autoComplete="off" placeholder={row?.has_pin ? "••••• (guardado)" : ""} onChange={(e) => setPin(e.target.value.trim())} />
          <small className="text-gray-600">{row?.has_pin ? "Déjalo vacío para conservar el que ya está" : "El que creaste en el portal"}</small>
        </label>
        <label className="sc-form-field">
          Código del set de pruebas (TestSetId)
          <input className="sc-input" value={testSet} spellCheck={false} onChange={(e) => setTestSet(e.target.value.trim())} aria-invalid={setBad} />
          {setBad && <small className="text-red-700">Debe tener el formato 8-4-4-4-12</small>}
        </label>
      </fieldset>
      <Notice msg={msg} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {row ? <StatusTag status="paid">{doc === "factura" ? "Factura" : "Nómina"}: inscrita</StatusTag> : <StatusTag status="draft">Sin inscribir</StatusTag>}
        {canEdit && (
          <button type="button" className="sc-btn-primary" disabled={busy || sidBad || setBad || !sid || (!pin && !row?.has_pin)} onClick={save}>
            <Icon name="check" size={18} stroke={2} />
            {busy ? "Guardando…" : "Guardar"}
          </button>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- 4. Pruebas
function TestsStep({ ov }: { ov: Overview }) {
  const f = ov.software.find((s) => s.doc_type === "factura");
  const n = ov.software.find((s) => s.doc_type === "nomina");
  const label = (s: typeof f) => (!s ? "pendiente de inscripción" : s.status === "habilitado" ? "habilitada" : "pendiente de conexión");
  return (
    <section className="sc-card" aria-labelledby="fe-4">
      <h2 className="sc-h2" id="fe-4">
        4 · Pruebas con la DIAN
      </h2>
      <p className="sc-alert mt-3" data-tone="warn">
        Cuando conectemos SimplyCount con la DIAN, aquí enviarás las pruebas con un clic: las facturas y notas que pida el portal, y 4 nóminas con 4 notas de ajuste para la
        nómina. Mientras tanto, la app sigue facturando como hoy, sin enviar nada.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <StatusTag status={f?.status === "habilitado" ? "paid" : "partial"}>Factura: {label(f)}</StatusTag>
        <StatusTag status={n?.status === "habilitado" ? "paid" : "draft"}>Nómina: {label(n)}</StatusTag>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 5. Numeración
function NumberingStep({ ov, companyId, canEdit, today, onSaved }: { ov: Overview; companyId: string; canEdit: boolean; today: string; onSaved: () => void }) {
  const cur = ov.numbering;
  const [editing, setEditing] = useState(!cur);
  const [f, setF] = useState({ prefix: "", resolution_number: "", resolution_date: "", technical_key: "", range_from: "1", range_to: "", valid_from: "", valid_to: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  async function save() {
    setBusy(true);
    setMsg(null);
    const { error } = await createSupabaseBrowserClient().rpc("dian_save_numbering", {
      p_company_id: companyId,
      p_numbering: { ...f, range_from: Number(f.range_from), range_to: Number(f.range_to) },
    });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    setEditing(false);
    setMsg({ tone: "ok", text: "Numeración guardada." });
    onSaved();
  }

  const expiresIn = cur ? daysUntil(`${cur.valid_to}T23:59:59-05:00`) : null;
  return (
    <section className="sc-card" aria-labelledby="fe-5">
      <h2 className="sc-h2" id="fe-5">
        5 · Numeración
        <InfoTip>Es el rango de números que la DIAN te autoriza para las facturas. Se pide en el MUISCA (Numeración de facturación) y se asocia al software SimplyCount en el portal.</InfoTip>
      </h2>
      {cur && !editing && (
        <>
          <dl className="sc-dl mt-3">
            <div>
              <dt>Prefijo</dt>
              <dd>{cur.prefix || "Sin prefijo"}</dd>
            </div>
            <div>
              <dt>Resolución</dt>
              <dd>
                {cur.resolution_number} del {shortDate(cur.resolution_date)}
              </dd>
            </div>
            <div>
              <dt>Rango</dt>
              <dd>
                Del {cur.range_from.toLocaleString("es-CO")} al {cur.range_to.toLocaleString("es-CO")} · quedan {remainingNumbers(cur).toLocaleString("es-CO")}
              </dd>
            </div>
            <div>
              <dt>Vigencia</dt>
              <dd>
                {shortDate(cur.valid_from)} al {shortDate(cur.valid_to)}
                {cur.valid_to < today ? " · vencida" : ` · vence en ${expiresIn} días`}
              </dd>
            </div>
            <div>
              <dt>Clave técnica</dt>
              <dd>{cur.has_technical_key ? "Guardada (cifrada)" : "Falta"}</dd>
            </div>
          </dl>
          {canEdit && (
            <button type="button" className="sc-btn mt-4" onClick={() => setEditing(true)}>
              Registrar una nueva numeración
            </button>
          )}
        </>
      )}
      {editing &&
        (canEdit ? (
          <>
            <fieldset disabled={busy} className="sc-grid-4 mt-3">
              <label className="sc-form-field">
                Prefijo
                <input className="sc-input" value={f.prefix} maxLength={4} onChange={(e) => set("prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
                <small className="text-gray-600">Hasta 4 letras o números</small>
              </label>
              <label className="sc-form-field">
                Número de la resolución
                <input className="sc-input" inputMode="numeric" value={f.resolution_number} onChange={(e) => set("resolution_number", e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="sc-form-field">
                Fecha de la resolución
                <input className="sc-input" type="date" value={f.resolution_date} max={today} onChange={(e) => set("resolution_date", e.target.value)} />
              </label>
              <label className="sc-form-field">
                Clave técnica
                <input className="sc-input" type="password" autoComplete="off" value={f.technical_key} onChange={(e) => set("technical_key", e.target.value.trim())} />
                <small className="text-gray-600">Está en el portal, junto al rango</small>
              </label>
              <label className="sc-form-field">
                Desde el número
                <input className="sc-input" inputMode="numeric" value={f.range_from} onChange={(e) => set("range_from", e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="sc-form-field">
                Hasta el número
                <input className="sc-input" inputMode="numeric" value={f.range_to} onChange={(e) => set("range_to", e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="sc-form-field">
                Vigente desde
                <input className="sc-input" type="date" value={f.valid_from} onChange={(e) => set("valid_from", e.target.value)} />
              </label>
              <label className="sc-form-field">
                Vigente hasta
                <input className="sc-input" type="date" value={f.valid_to} min={f.valid_from || undefined} onChange={(e) => set("valid_to", e.target.value)} />
              </label>
            </fieldset>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              {cur && (
                <button type="button" className="sc-link-btn" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
              )}
              <button
                type="button"
                className="sc-btn-primary"
                disabled={busy || !f.resolution_number || !f.resolution_date || !f.range_to || !f.valid_from || !f.valid_to || !f.technical_key}
                onClick={save}
              >
                <Icon name="check" size={18} stroke={2} />
                {busy ? "Guardando…" : "Guardar numeración"}
              </button>
            </div>
            {cur && <p className="sc-note mt-3">La nueva numeración reemplaza a la actual; la anterior queda en el historial.</p>}
          </>
        ) : (
          <p className="mt-3 text-sm text-gray-600">Todavía no hay numeración. La registra el dueño de la empresa.</p>
        ))}
      <Notice msg={msg} />
      <p className="sc-note mt-3">Cuando la app se conecte con la DIAN, traerá la numeración sola desde el portal.</p>
    </section>
  );
}

// ---------------------------------------------------------------- Historial
function History({ ov }: { ov: Overview }) {
  if (ov.audit.length === 0) return null;
  return (
    <section className="sc-panel-card">
      <header className="sc-panel-card-head">
        <div>
          <h3>Historial</h3>
          <p>Quién cambió qué en la facturación electrónica</p>
        </div>
      </header>
      <ul className="sc-tl">
        {ov.audit.map((a, i) => (
          <li key={`${a.at}-${i}`}>
            <span>
              {a.detail}
              <small>
                {a.by ?? "Usuario"} · {new Date(a.at).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" })}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

