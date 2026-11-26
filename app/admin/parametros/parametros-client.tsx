"use client";

// Administración de los parámetros tributarios de SimplyCount: valores vigentes con su norma,
// proyectos por aprobar, cambios que detectó la tarea diaria y fuentes que vigila.
// Cada cambio pasa por las funciones de la base, que verifican que quien lo hace es administrador.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { shortDate } from "@/lib/ventas/calc";
import { PanelHead } from "@/components/panel";
import { StatusTag } from "@/components/ventas-ui";
import { forgetTaxTable } from "@/lib/tax/use-tax-table";
import { TAX_KEYS, TAX_PARAMS, YEARLY_KEYS, formatTaxValue, type TaxGroup, type TaxKey } from "@/lib/tax/params";

type Status = "proyecto" | "vigente" | "anulado";
type Param = {
  id: string;
  key: TaxKey;
  valid_from: string;
  valid_to: string | null;
  value: number;
  status: Status;
  source_title: string;
  source_url: string | null;
  note: string | null;
};
type Alert = {
  id: string;
  kind: "fuente" | "recordatorio";
  title: string;
  url: string | null;
  detail: string | null;
  status: "nuevo" | "revisado" | "descartado";
  detected_at: string;
  source_id: string | null;
};
type Source = {
  id: string;
  name: string;
  url: string;
  keywords: string[];
  active: boolean;
  last_checked_at: string | null;
  last_ok: boolean | null;
  last_error: string | null;
};
type Form = {
  key: TaxKey;
  from: string;
  to: string;
  value: string;
  status: "vigente" | "proyecto";
  title: string;
  url: string;
  note: string;
  confirmed: boolean;
};
type Msg = { tone: "ok" | "warn"; text: string } | null;

const GROUPS: TaxGroup[] = ["Valores del año", "Retención en la fuente", "Renta de personas naturales"];
const STATUS_TAG: Record<Status, { tag: string; label: string }> = {
  vigente: { tag: "posted", label: "Vigente" },
  proyecto: { tag: "open", label: "En trámite" },
  anulado: { tag: "reversed", label: "Anulado" },
};

// «55.673» en pesos es cincuenta y cinco mil; «2,5» en tarifas es dos y medio
function parseValue(key: TaxKey, raw: string): number {
  const t = raw.trim().replace(/[$\s]/g, "");
  const n = TAX_PARAMS[key].unit === "pesos" ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

const covers = (p: Param, date: string) => p.valid_from <= date && (p.valid_to === null || date < p.valid_to);
const dayBefore = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const until = (to: string | null) => (to ? `hasta el ${shortDate(dayBefore(to))}` : "sin fecha final");

function emptyForm(today: string, key: TaxKey = "uvt"): Form {
  const y = Number(today.slice(0, 4));
  // De octubre en adelante lo normal es cargar los valores del año siguiente
  const year = today.slice(5) >= "10-01" ? y + 1 : y;
  const yearly = TAX_PARAMS[key].yearly;
  return {
    key,
    from: yearly ? `${year}-01-01` : today,
    to: yearly ? `${year + 1}-01-01` : "",
    value: "",
    status: "vigente",
    title: "",
    url: "",
    note: "",
    confirmed: false,
  };
}

// La fecha de hoy solo en el navegador: la página se prerenderiza y no puede llevar la fecha del build
const noSubscribe = () => () => {};

export default function ParametrosClient() {
  const router = useRouter();
  const today = useSyncExternalStore(noSubscribe, todayBogota, () => "");
  const [state, setState] = useState<"cargando" | "sin-permiso" | "listo">("cargando");
  const [params, setParams] = useState<Param[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [approve, setApprove] = useState<{ id: string; value: string; title: string; url: string; confirmed: boolean } | null>(null);
  const [voiding, setVoiding] = useState<{ id: string; note: string } | null>(null);
  const [newSource, setNewSource] = useState<{ name: string; url: string; keywords: string } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) {
        router.replace("/login");
        return;
      }
      const { data: isAdmin } = await supabase.rpc("is_platform_admin");
      if (!active) return;
      if (!isAdmin) {
        setState("sin-permiso");
        return;
      }
      const [pr, ar, sr] = await Promise.all([
        supabase
          .from("tax_parameters")
          .select("id, key, valid_from, valid_to, value, status, source_title, source_url, note")
          .order("key")
          .order("valid_from", { ascending: false }),
        supabase
          .from("tax_change_alerts")
          .select("id, kind, title, url, detail, status, detected_at, source_id")
          .order("detected_at", { ascending: false })
          .limit(60),
        supabase.from("tax_watch_sources").select("id, name, url, keywords, active, last_checked_at, last_ok, last_error").order("created_at"),
      ]);
      if (!active) return;
      const err = pr.error ?? ar.error ?? sr.error;
      if (err) {
        setMsg({ tone: "warn", text: err.message });
        return;
      }
      setParams(((pr.data ?? []) as Param[]).map((p) => ({ ...p, value: Number(p.value) })));
      setAlerts((ar.data ?? []) as Alert[]);
      setSources((sr.data ?? []) as Source[]);
      setState("listo");
    })();
    return () => {
      active = false;
    };
  }, [router, reload]);

  const sourceName = useMemo(() => new Map(sources.map((s) => [s.id, s.name])), [sources]);
  const nextYear = Number(today.slice(0, 4)) + 1;

  // Lo vigente hoy y el próximo cambio conocido (vigente o en trámite) de cada parámetro
  const rows = useMemo(
    () =>
      TAX_KEYS.map((key) => {
        const mine = params.filter((p) => p.key === key);
        const now = mine.find((p) => p.status === "vigente" && covers(p, today)) ?? null;
        const next =
          mine
            .filter((p) => p.status !== "anulado" && p.valid_from > today)
            .sort((a, b) => a.valid_from.localeCompare(b.valid_from))[0] ?? null;
        return { key, now, next };
      }),
    [params, today],
  );

  const forNextYear = YEARLY_KEYS.map((key) => {
    const jan1 = `${nextYear}-01-01`;
    const mine = params.filter((p) => p.key === key && p.status !== "anulado" && covers(p, jan1));
    return { key, vigente: mine.find((p) => p.status === "vigente") ?? null, proyecto: mine.find((p) => p.status === "proyecto") ?? null };
  });

  const newAlerts = alerts.filter((a) => a.status === "nuevo");
  const oldAlerts = alerts.filter((a) => a.status !== "nuevo").slice(0, 15);
  const proyectos = params.filter((p) => p.status === "proyecto");

  async function run(done: string, call: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setMsg(null);
    const { error } = await call();
    setBusy(false);
    if (error) {
      setMsg({ tone: "warn", text: error.message });
      return false;
    }
    forgetTaxTable();
    setMsg({ tone: "ok", text: done });
    setReload((n) => n + 1);
    return true;
  }

  // Vista previa del cambio frente al valor del día anterior
  const preview = (() => {
    if (!form) return null;
    const value = parseValue(form.key, form.value);
    if (!form.value.trim() || !Number.isFinite(value) || !form.from) return null;
    const prev = params.find((p) => p.key === form.key && p.status === "vigente" && covers(p, dayBefore(form.from)));
    if (!prev) return { text: `Nuevo valor: ${formatTaxValue(form.key, value)}.`, big: false };
    const pct = prev.value > 0 ? ((value - prev.value) / prev.value) * 100 : 0;
    const sign = pct > 0 ? "+" : "";
    return {
      text: `Antes ${formatTaxValue(form.key, prev.value)} → ahora ${formatTaxValue(form.key, value)} (${sign}${pct.toLocaleString("es-CO", { maximumFractionDigits: 2 })} %).`,
      big: Math.abs(pct) > 30,
    };
  })();

  async function saveForm() {
    if (!form) return;
    const value = parseValue(form.key, form.value);
    if (!Number.isFinite(value)) {
      setMsg({ tone: "warn", text: "Escribe el valor con números" });
      return;
    }
    const supabase = createSupabaseBrowserClient();
    const ok = await run(form.status === "vigente" ? "Valor guardado. Desde su fecha lo usan todas las empresas." : "Proyecto guardado. No cambia ningún cálculo.", () =>
      supabase.rpc("save_tax_parameter", {
        p_key: form.key,
        p_valid_from: form.from,
        p_valid_to: form.to || null,
        p_value: value,
        p_status: form.status,
        p_source_title: form.title,
        p_source_url: form.url,
        p_note: form.note,
        p_confirmed: form.confirmed,
      }),
    );
    if (ok) setForm(null);
  }

  async function saveApproval() {
    if (!approve) return;
    const p = params.find((x) => x.id === approve.id);
    if (!p) return;
    const value = parseValue(p.key, approve.value);
    if (!Number.isFinite(value)) {
      setMsg({ tone: "warn", text: "Escribe el valor con números" });
      return;
    }
    const supabase = createSupabaseBrowserClient();
    const ok = await run("Aprobado. Desde su fecha lo usan todas las empresas.", () =>
      supabase.rpc("approve_tax_parameter", {
        p_id: approve.id,
        p_value: value,
        p_source_title: approve.title,
        p_source_url: approve.url,
        p_confirmed: approve.confirmed,
      }),
    );
    if (ok) setApprove(null);
  }

  async function saveVoid() {
    if (!voiding) return;
    const supabase = createSupabaseBrowserClient();
    const ok = await run("Valor anulado.", () => supabase.rpc("void_tax_parameter", { p_id: voiding.id, p_note: voiding.note }));
    if (ok) setVoiding(null);
  }

  async function reviewAlert(id: string, status: "revisado" | "descartado" | "nuevo") {
    const supabase = createSupabaseBrowserClient();
    await run(status === "nuevo" ? "Aviso marcado como nuevo." : status === "revisado" ? "Aviso revisado." : "Aviso descartado.", () =>
      supabase.rpc("review_tax_alert", { p_id: id, p_status: status }),
    );
  }

  async function saveSource(s: { id: string | null; name: string; url: string; keywords: string[]; active: boolean }) {
    const supabase = createSupabaseBrowserClient();
    const ok = await run(s.id ? "Fuente actualizada." : "Fuente agregada. La revisamos desde mañana.", () =>
      supabase.rpc("save_watch_source", { p_id: s.id, p_name: s.name, p_url: s.url, p_keywords: s.keywords, p_active: s.active }),
    );
    if (ok && !s.id) setNewSource(null);
  }

  if (state === "sin-permiso") {
    return (
      <main className="sc-page gap-4">
        <PanelHead title="Parámetros tributarios" subtitle="Esta sección es solo para los administradores de SimplyCount." />
        <p>
          <Link href="/dashboard" className="underline">
            Volver a tus empresas
          </Link>
        </p>
      </main>
    );
  }

  return (
    <main className="sc-page sc-page-wide gap-6">
      <PanelHead
        title="Parámetros tributarios"
        subtitle="Cada cálculo usa el valor vigente en la fecha del documento. Si falta el del año, la app no liquida con el anterior."
        actions={
          <button type="button" className="sc-btn-primary" disabled={state !== "listo"} onClick={() => setForm(emptyForm(today))}>
            Agregar valor
          </button>
        }
      />

      {msg && (
        <p className="sc-alert" data-tone={msg.tone} role="status">
          {msg.text}
        </p>
      )}
      {state === "cargando" && !msg && <p className="text-sm text-gray-600">Cargando…</p>}

      {form && (
        <section className="sc-card flex flex-col gap-4" aria-labelledby="h-form">
          <h2 id="h-form" className="sc-h2">
            Agregar valor
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Parámetro
              <select
                className="sc-input"
                value={form.key}
                onChange={(e) => setForm({ ...emptyForm(today, e.target.value as TaxKey), title: form.title, url: form.url })}
              >
                {GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {TAX_KEYS.filter((k) => TAX_PARAMS[k].group === g).map((k) => (
                      <option key={k} value={k}>
                        {TAX_PARAMS[k].name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Valor {TAX_PARAMS[form.key].unit === "pesos" ? "(pesos)" : TAX_PARAMS[form.key].unit === "pct" ? "(porcentaje)" : "(en UVT)"}
              <input
                className="sc-input"
                inputMode="decimal"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                placeholder={TAX_PARAMS[form.key].unit === "pesos" ? "55.673" : TAX_PARAMS[form.key].unit === "pct" ? "2,5" : "10"}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Rige desde
              <input type="date" className="sc-input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Deja de regir (opcional)
              <input type="date" className="sc-input" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
              <small className="text-gray-600">
                Es el primer día en que ya no rige. Vacío = sin fecha final; si había un valor sin fecha final, se cierra el día anterior.
              </small>
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              Norma que lo respalda
              <input
                className="sc-input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ej.: Resolución DIAN 000238 de 2025"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              Enlace al documento oficial
              <input className="sc-input" type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              Nota (opcional)
              <input className="sc-input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
          </div>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="mb-1">Estado</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="estado" checked={form.status === "vigente"} onChange={() => setForm({ ...form, status: "vigente" })} />
              Vigente: ya salió la norma definitiva
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="estado" checked={form.status === "proyecto"} onChange={() => setForm({ ...form, status: "proyecto" })} />
              Proyecto: se muestra, pero no se usa en cálculos
            </label>
          </fieldset>
          {preview && (
            <p className="sc-alert text-sm" data-tone={preview.big ? "warn" : undefined}>
              {preview.text}
              {preview.big ? " Es un cambio grande: revisa que no sobre o falte un cero." : ""}
            </p>
          )}
          {form.status === "vigente" && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={form.confirmed} onChange={(e) => setForm({ ...form, confirmed: e.target.checked })} />
              Comparé el valor y las fechas con el documento oficial.
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="sc-btn-primary" disabled={busy || (form.status === "vigente" && !form.confirmed)} onClick={saveForm}>
              {busy ? "Guardando…" : form.status === "vigente" ? "Guardar y aplicar desde su fecha" : "Guardar proyecto"}
            </button>
            <button type="button" className="sc-btn" disabled={busy} onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </section>
      )}

      {state === "listo" && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="sc-card flex flex-col gap-3 lg:col-span-2" aria-labelledby="h-cambios">
              <div className="flex items-center justify-between gap-2">
                <h2 id="h-cambios" className="sc-h2">
                  Cambios detectados
                </h2>
                <span className="text-sm text-gray-600">{newAlerts.length === 0 ? "Nada nuevo" : `${newAlerts.length} por revisar`}</span>
              </div>
              {newAlerts.length === 0 && (
                <p className="text-sm text-gray-600">
                  La tarea diaria revisa las fuentes cada mañana. Lo que encuentre aparece aquí y, si el correo está configurado, te llega un aviso.
                </p>
              )}
              <ul className="flex flex-col gap-3">
                {newAlerts.map((a) => (
                  <li key={a.id} className="flex flex-col gap-1 border-t border-[var(--sc-line)] pt-3 first:border-t-0 first:pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusTag status={a.kind === "recordatorio" ? "due" : "open"}>{a.kind === "recordatorio" ? "Recordatorio" : "Nuevo"}</StatusTag>
                      {a.url ? (
                        <a href={a.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-4 hover:underline">
                          {a.title}
                        </a>
                      ) : (
                        <span className="font-medium">{a.title}</span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600">
                      {a.source_id ? `${sourceName.get(a.source_id) ?? "Fuente"} · ` : ""}
                      {shortDate(a.detected_at.slice(0, 10))}
                      {a.detail ? ` · ${a.detail}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="sc-btn text-sm"
                        disabled={busy}
                        onClick={() => setForm({ ...emptyForm(today), url: a.url ?? "" })}
                      >
                        Registrar valor
                      </button>
                      <button type="button" className="sc-btn text-sm" disabled={busy} onClick={() => reviewAlert(a.id, "revisado")}>
                        Marcar revisado
                      </button>
                      <button type="button" className="sc-btn text-sm" disabled={busy} onClick={() => reviewAlert(a.id, "descartado")}>
                        Descartar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {oldAlerts.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-gray-700">Revisados y descartados ({oldAlerts.length})</summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    {oldAlerts.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center gap-2">
                        <StatusTag status={a.status === "revisado" ? "posted" : "reversed"}>{a.status === "revisado" ? "Revisado" : "Descartado"}</StatusTag>
                        <span>{a.title}</span>
                        <button type="button" className="sc-link-btn" disabled={busy} onClick={() => reviewAlert(a.id, "nuevo")}>
                          Volver a nuevo
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            <section className="sc-card flex flex-col gap-3" aria-labelledby="h-proximo">
              <h2 id="h-proximo" className="sc-h2">
                Para el 1 de enero de {nextYear}
              </h2>
              <ul className="flex flex-col gap-2 text-sm">
                {forNextYear.map((r) => (
                  <li key={r.key} className="flex items-center justify-between gap-2">
                    <span>{TAX_PARAMS[r.key].name}</span>
                    {r.vigente ? (
                      <StatusTag status="posted">{formatTaxValue(r.key, r.vigente.value)}</StatusTag>
                    ) : r.proyecto ? (
                      <StatusTag status="open">En trámite: {formatTaxValue(r.key, r.proyecto.value)}</StatusTag>
                    ) : (
                      <StatusTag status="due">Falta</StatusTag>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-gray-600">
                Desde el 15 de diciembre, si falta alguno, la tarea diaria deja un recordatorio cada día. El 1 de enero, lo que falte frena la nómina y las facturas con retención.
              </p>
            </section>
          </div>

          {proyectos.length > 0 && (
            <section className="sc-card flex flex-col gap-3" aria-labelledby="h-tramite">
              <h2 id="h-tramite" className="sc-h2">
                En trámite
              </h2>
              <ul className="flex flex-col gap-3">
                {proyectos.map((p) => (
                  <li key={p.id} className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusTag status="open">En trámite</StatusTag>
                      <strong>
                        {TAX_PARAMS[p.key].name}: {formatTaxValue(p.key, p.value)}
                      </strong>
                      <span className="text-sm text-gray-600">
                        desde el {shortDate(p.valid_from)} · {p.source_url ? (
                          <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="underline">
                            {p.source_title}
                          </a>
                        ) : (
                          p.source_title
                        )}
                      </span>
                    </div>
                    {approve?.id === p.id ? (
                      <div className="grid gap-3 rounded-[var(--sc-r)] border border-[var(--sc-line)] p-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-sm">
                          Valor definitivo
                          <input className="sc-input" inputMode="decimal" value={approve.value} onChange={(e) => setApprove({ ...approve, value: e.target.value })} />
                        </label>
                        <label className="flex flex-col gap-1 text-sm">
                          Norma definitiva
                          <input
                            className="sc-input"
                            value={approve.title}
                            onChange={(e) => setApprove({ ...approve, title: e.target.value })}
                            placeholder="Ej.: Resolución DIAN 000250 de 2026"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                          Enlace al documento oficial
                          <input className="sc-input" type="url" value={approve.url} onChange={(e) => setApprove({ ...approve, url: e.target.value })} placeholder="https://…" />
                        </label>
                        <label className="flex items-start gap-2 text-sm sm:col-span-2">
                          <input type="checkbox" className="mt-1" checked={approve.confirmed} onChange={(e) => setApprove({ ...approve, confirmed: e.target.checked })} />
                          Comparé el valor con la norma definitiva publicada (no con el proyecto).
                        </label>
                        <div className="flex flex-wrap gap-2 sm:col-span-2">
                          <button type="button" className="sc-btn-primary" disabled={busy || !approve.confirmed} onClick={saveApproval}>
                            {busy ? "Aprobando…" : `Aprobar y aplicar desde el ${shortDate(p.valid_from)}`}
                          </button>
                          <button type="button" className="sc-btn" disabled={busy} onClick={() => setApprove(null)}>
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="sc-btn text-sm"
                          disabled={busy}
                          onClick={() =>
                            setApprove({ id: p.id, value: String(p.value).replace(".", ","), title: "", url: "", confirmed: false })
                          }
                        >
                          Salió la norma definitiva
                        </button>
                        <button type="button" className="sc-btn text-sm" disabled={busy} onClick={() => setVoiding({ id: p.id, note: "" })}>
                          Anular
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {voiding && (
            <section className="sc-card flex flex-col gap-3" aria-labelledby="h-anular">
              <h2 id="h-anular" className="sc-h2">
                Anular un valor
              </h2>
              <p className="text-sm text-gray-600">
                Deja de usarse en los cálculos. Si era el único valor para esas fechas, la app frena lo que lo necesite hasta que cargues otro.
              </p>
              <label className="flex flex-col gap-1 text-sm">
                Motivo
                <input className="sc-input" value={voiding.note} onChange={(e) => setVoiding({ ...voiding, note: e.target.value })} placeholder="Ej.: el Consejo de Estado suspendió el decreto" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="sc-btn-warn" disabled={busy || !voiding.note.trim()} onClick={saveVoid}>
                  Anular
                </button>
                <button type="button" className="sc-btn" disabled={busy} onClick={() => setVoiding(null)}>
                  Cancelar
                </button>
              </div>
            </section>
          )}

          <section className="sc-card overflow-x-auto" aria-labelledby="h-vigentes">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="h-vigentes" className="sc-h2">
                Vigentes hoy · {shortDate(today)}
              </h2>
              <span className="text-sm text-gray-600">Lo registrado antes conserva el valor de su fecha</span>
            </div>
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left">Parámetro</th>
                  <th className="text-left">Valor</th>
                  <th className="text-left">Rige</th>
                  <th className="text-left">Norma</th>
                  <th className="text-left">Próximo cambio</th>
                </tr>
              </thead>
              {GROUPS.map((g) => (
                <tbody key={g}>
                  <tr>
                    <td colSpan={5} className="pt-3 text-xs font-semibold uppercase tracking-wide text-gray-600">
                      {g}
                    </td>
                  </tr>
                  {rows
                    .filter((r) => TAX_PARAMS[r.key].group === g)
                    .map((r) => (
                      <tr key={r.key}>
                        <td className="font-medium">{TAX_PARAMS[r.key].name}</td>
                        <td>{r.now ? formatTaxValue(r.key, r.now.value) : <StatusTag status="due">Falta</StatusTag>}</td>
                        <td className="whitespace-nowrap">{r.now ? `${shortDate(r.now.valid_from)}, ${until(r.now.valid_to)}` : "—"}</td>
                        <td>
                          {r.now?.source_url ? (
                            <a href={r.now.source_url} target="_blank" rel="noopener noreferrer" className="underline">
                              {r.now.source_title}
                            </a>
                          ) : (
                            (r.now?.source_title ?? "—")
                          )}
                        </td>
                        <td>
                          {r.next ? (
                            <StatusTag status={r.next.status === "vigente" ? "posted" : "open"}>
                              {r.next.status === "vigente" ? "Aprobado" : "En trámite"} · {shortDate(r.next.valid_from)}: {formatTaxValue(r.key, r.next.value)}
                            </StatusTag>
                          ) : (
                            <span className="text-gray-600">Sin cambios registrados</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              ))}
            </table>
            <p className="sc-note mt-3">
              El IVA, la tabla de retención de salarios y las tarifas de aportes están fijados por ley en la app. Si una reforma los
              cambia, la tarea diaria lo detecta y se actualizan en una entrega.
            </p>
          </section>

          <section className="sc-card" aria-labelledby="h-historial">
            <details>
              <summary className="cursor-pointer">
                <h2 id="h-historial" className="sc-h2 inline">
                  Historial completo ({params.length})
                </h2>
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="text-left">Parámetro</th>
                      <th className="text-left">Valor</th>
                      <th className="text-left">Fechas</th>
                      <th className="text-left">Estado</th>
                      <th className="text-left">Norma</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {params.map((p) => (
                      <tr key={p.id}>
                        <td>{TAX_PARAMS[p.key].name}</td>
                        <td className="whitespace-nowrap">{formatTaxValue(p.key, p.value)}</td>
                        <td className="whitespace-nowrap">
                          {shortDate(p.valid_from)}, {until(p.valid_to)}
                        </td>
                        <td>
                          <StatusTag status={STATUS_TAG[p.status].tag}>{STATUS_TAG[p.status].label}</StatusTag>
                        </td>
                        <td>
                          {p.source_title}
                          {p.note ? <span className="block text-xs text-gray-600">{p.note}</span> : null}
                        </td>
                        <td className="text-right">
                          {p.status === "vigente" && (
                            <button type="button" className="sc-link-btn" disabled={busy} onClick={() => setVoiding({ id: p.id, note: "" })}>
                              Anular
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section className="sc-card flex flex-col gap-3" aria-labelledby="h-fuentes">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="h-fuentes" className="sc-h2">
                Fuentes vigiladas
              </h2>
              {!newSource && (
                <button type="button" className="sc-btn text-sm" onClick={() => setNewSource({ name: "", url: "", keywords: "UVT, salario mínimo, retención en la fuente" })}>
                  Agregar fuente
                </button>
              )}
            </div>
            <p className="text-sm text-gray-600">
              Cada mañana la tarea lee estas páginas o canales RSS y avisa cuando aparece algo con estas palabras. No cambia valores por sí
              sola: tú los apruebas.
            </p>
            <ul className="flex flex-col gap-3">
              {sources.map((s) => (
                <li key={s.id} className="flex flex-col gap-1 border-t border-[var(--sc-line)] pt-3 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{s.name}</strong>
                    {!s.active ? (
                      <StatusTag status="reversed">Pausada</StatusTag>
                    ) : s.last_ok === null ? (
                      <StatusTag status="draft">Sin revisar</StatusTag>
                    ) : s.last_ok ? (
                      <StatusTag status="posted">Leída</StatusTag>
                    ) : (
                      <StatusTag status="due">No se pudo leer</StatusTag>
                    )}
                    <button
                      type="button"
                      className="sc-link-btn"
                      disabled={busy}
                      onClick={() => saveSource({ id: s.id, name: s.name, url: s.url, keywords: s.keywords, active: !s.active })}
                    >
                      {s.active ? "Pausar" : "Reanudar"}
                    </button>
                  </div>
                  <p className="text-xs text-gray-600 break-all">{s.url}</p>
                  <p className="text-xs text-gray-600">
                    Palabras: {s.keywords.join(", ")}
                    {s.last_checked_at ? ` · última revisión: ${shortDate(s.last_checked_at.slice(0, 10))}` : ""}
                    {s.last_ok === false && s.last_error ? ` · ${s.last_error}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            {newSource && (
              <div className="grid gap-3 rounded-[var(--sc-r)] border border-[var(--sc-line)] p-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  Nombre
                  <input className="sc-input" value={newSource.name} onChange={(e) => setNewSource({ ...newSource, name: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Dirección (página o RSS)
                  <input className="sc-input" type="url" value={newSource.url} onChange={(e) => setNewSource({ ...newSource, url: e.target.value })} placeholder="https://…" />
                </label>
                <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                  Palabras que vigila, separadas por comas
                  <input className="sc-input" value={newSource.keywords} onChange={(e) => setNewSource({ ...newSource, keywords: e.target.value })} />
                </label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <button
                    type="button"
                    className="sc-btn-primary"
                    disabled={busy}
                    onClick={() =>
                      saveSource({ id: null, name: newSource.name, url: newSource.url, keywords: newSource.keywords.split(","), active: true })
                    }
                  >
                    Agregar
                  </button>
                  <button type="button" className="sc-btn" disabled={busy} onClick={() => setNewSource(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
