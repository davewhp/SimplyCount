"use client";

// Bitácora: todo lo que se hace en la empresa, quién lo hizo y cuándo (hora de Colombia), con el antes y el
// después de lo que se edita. La escribe la base de datos y nadie la puede editar ni borrar. La ven el dueño y
// el contador; consulta no.
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { plural } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { addDaysIso, rangeLabel } from "@/lib/periodos";
import {
  ACTION_LABEL,
  LOG_SEEN_KEY,
  MENU_EVENT,
  MODULE_LABEL,
  ROLE_LABEL,
  actionTone,
  dayKeyOf,
  dayTitle,
  isCode,
  shortDateOf,
  timeOf,
  type ActivityModule,
  type ActivityRow,
} from "@/lib/bitacora";
import type { ExcelSpec } from "@/lib/descargas";
import type { Cell } from "@/lib/xlsx";
import DateFilter, { useDateFilter } from "@/components/date-filter";
import { PanelHead } from "@/components/panel";
import { ExportButton } from "@/components/descargas";
import EmptyState from "@/components/empty-state";

const PAGE = 200;
const EXPORT_MAX = 10000;
const COLUMNS = "id, created_at, actor_id, actor_name, actor_email, actor_role, module, action, entity, entity_id, label, detail, changes, code, meta";

type Person = { actor_id: string; name: string | null; email: string | null };
type Filters = { persona: string; modulo: string; accion: string; texto: string };
const NO_FILTERS: Filters = { persona: "", modulo: "", accion: "", texto: "" };

// Inicio de un día en Colombia
const startOf = (day: string) => `${day}T00:00:00-05:00`;
// «$ 1.250.000» no se parte entre el signo y la cifra
const nb = (s: string) => s.replace(/\$ (?=[\d-])/g, "$\u00a0");

function baseQuery(companyId: string, f: Filters, from: string | null, to: string | null) {
  let q = createSupabaseBrowserClient().from("activity_log").select(COLUMNS, { count: "exact" }).eq("company_id", companyId);
  const text = f.texto.trim();
  // Un código de descarga se busca en todas las fechas
  if (isCode(text)) return q.eq("code", text.toUpperCase());
  if (from) q = q.gte("created_at", startOf(from));
  if (to) q = q.lt("created_at", startOf(addDaysIso(to, 1)));
  if (f.persona) q = q.eq("actor_id", f.persona);
  if (f.modulo) q = q.eq("module", f.modulo);
  if (f.accion) q = q.eq("action", f.accion);
  const t = text.replace(/[,()*%"\\]/g, " ").replace(/\s+/g, " ").trim();
  if (t) q = q.or(["label", "detail", "actor_name", "actor_email"].map((c) => `${c}.ilike."*${t}*"`).join(","));
  return q;
}

function docHref(base: string, r: ActivityRow): string | null {
  if (!r.entity_id || r.action === "borrar") return null;
  if (r.entity === "factura_venta") return `${base}/ventas/facturas/${r.entity_id}`;
  if (r.entity === "factura_compra") return `${base}/compras/facturas/${r.entity_id}`;
  if (r.entity === "nomina") return `${base}/nomina/${r.entity_id}`;
  return null;
}

const MODULE_OPTIONS = (Object.keys(MODULE_LABEL) as ActivityModule[]).sort((a, b) => MODULE_LABEL[a].localeCompare(MODULE_LABEL[b], "es"));
const ACTION_OPTIONS = Object.keys(ACTION_LABEL);

export default function BitacoraClient({ companyId }: { companyId: string }) {
  const base = `/companies/${companyId}`;
  const today = todayBogota();
  const { selection, range, setSelection } = useDateFilter({
    screen: "bitacora",
    companyId,
    today,
    defaultValue: { kind: "preset", key: "hoy" },
    capToday: true,
  });
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [texto, setTexto] = useState("");
  const [access, setAccess] = useState<"cargando" | "si" | "no">("cargando");
  const [company, setCompany] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [me, setMe] = useState<{ name: string | null; email: string | null } | null>(null);
  const [reloadPeople, setReloadPeople] = useState(0);
  const [data, setData] = useState<{ key: string; rows: ActivityRow[]; count: number } | null>(null);
  const [extra, setExtra] = useState<{ key: string; rows: ActivityRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [name, setName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Ya la abrió: el menú deja de decir «Nuevo»
  useEffect(() => {
    try {
      window.localStorage.setItem(LOG_SEEN_KEY, "1");
      window.dispatchEvent(new Event(MENU_EVENT));
    } catch {
      /* sin almacenamiento local: el menú sigue diciendo «Nuevo» */
    }
  }, []);

  // La búsqueda se aplica cuando se deja de escribir
  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.texto === texto ? f : { ...f, texto })), 300);
    return () => window.clearTimeout(t);
  }, [texto]);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data: u } = await supabase.auth.getUser();
      const [mem, comp, ppl] = await Promise.all([
        supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", u.user?.id ?? "").maybeSingle(),
        supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
        supabase.rpc("activity_people", { p_company_id: companyId }),
      ]);
      if (!active) return;
      const role = mem.data?.role as string | undefined;
      setAccess(role === "owner" || role === "accountant" ? "si" : "no");
      setCompany((comp.data?.name as string | undefined) ?? "");
      setPeople(((ppl.data as Person[] | null) ?? []).filter((p) => p.actor_id));
      const fullName = u.user?.user_metadata?.full_name;
      setMe({ name: typeof fullName === "string" && fullName.trim() ? fullName.trim() : null, email: u.user?.email ?? null });
    })();
    return () => {
      active = false;
    };
  }, [companyId, reloadPeople]);

  const key = JSON.stringify([companyId, range.from, range.to, filters]);
  useEffect(() => {
    if (access !== "si") return;
    let active = true;
    (async () => {
      const res = await baseQuery(companyId, filters, range.from, range.to)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, PAGE - 1);
      if (!active) return;
      if (res.error) {
        setError(`No se pudo cargar la bitácora: ${res.error.message}`);
        return;
      }
      setError(null);
      setData({ key, rows: (res.data as unknown as ActivityRow[]) ?? [], count: res.count ?? 0 });
    })();
    return () => {
      active = false;
    };
  }, [access, companyId, filters, range.from, range.to, key]);

  const loading = data?.key !== key;
  const rows = useMemo(
    () => (data && data.key === key ? [...data.rows, ...(extra && extra.key === key ? extra.rows : [])] : []),
    [data, extra, key],
  );
  const count = data && data.key === key ? data.count : 0;
  const names = useMemo(() => new Map(people.map((p) => [p.actor_id, p])), [people]);
  const days = useMemo(() => {
    const m = new Map<string, ActivityRow[]>();
    for (const r of rows) {
      const k = dayKeyOf(r.created_at);
      const list = m.get(k);
      if (list) list.push(r);
      else m.set(k, [r]);
    }
    return [...m.entries()];
  }, [rows]);

  const whoName = (r: ActivityRow) => r.actor_name || (r.actor_id && names.get(r.actor_id)?.name) || r.actor_email || "Sistema";
  const filtered = filters.persona || filters.modulo || filters.accion || filters.texto.trim();
  const byCode = isCode(filters.texto);

  async function loadMore() {
    setLoadingMore(true);
    const res = await baseQuery(companyId, filters, range.from, range.to)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(rows.length, rows.length + PAGE - 1);
    setLoadingMore(false);
    if (res.error) {
      setError(`No se pudo cargar más: ${res.error.message}`);
      return;
    }
    const prev = extra && extra.key === key ? extra.rows : [];
    setExtra({ key, rows: [...prev, ...((res.data as unknown as ActivityRow[]) ?? [])] });
  }

  async function saveName(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const full = name.trim().replace(/\s+/g, " ");
    if (full.length < 3) return;
    setSavingName(true);
    setNameError(null);
    const { error: err } = await createSupabaseBrowserClient().auth.updateUser({ data: { full_name: full } });
    setSavingName(false);
    if (err) {
      setNameError("No se pudo guardar tu nombre. Intenta de nuevo.");
      return;
    }
    setMe((m) => (m ? { ...m, name: full } : m));
    setReloadPeople((n) => n + 1);
  }

  // El Excel trae todo lo que muestran los filtros, no solo lo que está cargado en pantalla
  async function buildExport(): Promise<ExcelSpec | null> {
    const all: ActivityRow[] = [];
    for (let from = 0; from < EXPORT_MAX; from += 1000) {
      const res = await baseQuery(companyId, filters, range.from, range.to)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + 999);
      if (res.error) throw new Error(res.error.message);
      const page = (res.data as unknown as ActivityRow[]) ?? [];
      all.push(...page);
      if (page.length < 1000) break;
    }
    const table: Cell[][] = [
      ["Fecha", "Hora", "Quién", "Correo", "Permiso", "Módulo", "Qué hizo", "Sobre qué", "Detalle", "Cambios", "Código"],
      ...all.map((r) => [
        shortDateOf(r.created_at),
        timeOf(r.created_at),
        whoName(r),
        r.actor_email ?? "",
        r.actor_role ? (ROLE_LABEL[r.actor_role] ?? r.actor_role) : "",
        MODULE_LABEL[r.module] ?? r.module,
        ACTION_LABEL[r.action] ?? r.action,
        r.label,
        r.detail ?? "",
        (r.changes ?? []).map((c) => `${c.campo}: ${c.antes} → ${c.despues}`).join(" · "),
        r.code ?? "",
      ]),
    ];
    const filtros = [
      filters.persona && `persona: ${names.get(filters.persona)?.name ?? names.get(filters.persona)?.email ?? ""}`,
      filters.modulo && `módulo: ${MODULE_LABEL[filters.modulo as ActivityModule]}`,
      filters.accion && `acción: ${ACTION_LABEL[filters.accion]}`,
      filters.texto.trim() && `búsqueda: ${filters.texto.trim()}`,
    ].filter(Boolean);
    return {
      module: "empresa",
      title: "Bitácora",
      range: byCode ? `código ${filters.texto.trim().toUpperCase()}` : [rangeLabel(range), ...filtros].join(" · "),
      meta: { desde: range.from, hasta: range.to, ...filters, lineas: all.length },
      sheets: [{ name: "Bitácora", rows: table }],
    };
  }

  const summary = loading ? "Cargando…" : byCode ? `Código ${filters.texto.trim().toUpperCase()} · ${plural(count, "movimiento", "movimientos")}` : plural(count, "movimiento", "movimientos");

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Bitácora"
        subtitle={`Todo lo que se hace en ${company || "la empresa"}: quién, cuándo y qué cambió. Nadie la puede editar ni borrar.`}
        actions={access === "si" ? <ExportButton companyId={companyId} build={buildExport} disabled={loading || count === 0} /> : undefined}
      />

      {access === "no" && (
        <div className="sc-card">
          <EmptyState title="La bitácora la ven el dueño y el contador">
            Con permiso de consulta no se puede ver. Si la necesitas, pídele al dueño de la empresa que te cambie el permiso.
          </EmptyState>
        </div>
      )}

      {access === "si" && me && !me.name && (
        <form className="sc-card sc-log-name" onSubmit={saveName}>
          <div>
            <strong>¿Cómo te llamas?</strong>
            <p>Tu nombre sale en la bitácora y en lo que descargues o imprimas. Mientras tanto sale tu correo{me.email ? ` (${me.email})` : ""}.</p>
          </div>
          <label className="sc-log-name-field">
            <span className="sr-only">Tu nombre</span>
            <input className="sc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre y apellido" autoComplete="name" maxLength={80} />
          </label>
          <button type="submit" className="sc-btn-primary" disabled={savingName || name.trim().length < 3}>
            {savingName ? "Guardando…" : "Guardar"}
          </button>
          {nameError && (
            <p role="alert" className="sc-dl-error">
              {nameError}
            </p>
          )}
        </form>
      )}

      {access === "si" && (
        <>
          <DateFilter
            value={selection}
            onChange={setSelection}
            today={today}
            range={range}
            presets={["hoy", "semana", "mes", "mes-anterior"]}
            periodTypes={["mes", "trimestre", "anio"]}
            summary={summary}
          />
          <div className="sc-toolbar sc-log-filters">
            <label className="sc-log-filter">
              <span>Persona</span>
              <select className="sc-input" value={filters.persona} onChange={(e) => setFilters((f) => ({ ...f, persona: e.target.value }))}>
                <option value="">Todas</option>
                {people.map((p) => (
                  <option key={p.actor_id} value={p.actor_id}>
                    {p.name ?? p.email ?? "Sin nombre"}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-log-filter">
              <span>Módulo</span>
              <select className="sc-input" value={filters.modulo} onChange={(e) => setFilters((f) => ({ ...f, modulo: e.target.value }))}>
                <option value="">Todos</option>
                {MODULE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {MODULE_LABEL[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-log-filter">
              <span>Acción</span>
              <select className="sc-input" value={filters.accion} onChange={(e) => setFilters((f) => ({ ...f, accion: e.target.value }))}>
                <option value="">Todas</option>
                {ACTION_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {ACTION_LABEL[a]}
                  </option>
                ))}
              </select>
            </label>
            <span className="sc-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" strokeLinecap="round" />
              </svg>
              <input
                className="sc-input"
                placeholder="Buscar texto o código (D-7F3A2C)"
                aria-label="Buscar en la bitácora por texto o por el código de una descarga"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </span>
            {filtered && (
              <button
                type="button"
                className="sc-btn sc-btn-sm"
                onClick={() => {
                  setFilters(NO_FILTERS);
                  setTexto("");
                }}
              >
                Quitar filtros
              </button>
            )}
          </div>

          {error && <p className="sc-alert">{error}</p>}

          {!loading && rows.length === 0 ? (
            <div className="sc-card">
              <EmptyState title={byCode ? "No hay ninguna descarga con ese código" : filtered ? "Nada con estos filtros" : "Sin movimientos en estas fechas"}>
                {byCode
                  ? "Revisa que el código esté completo: una letra, un guion y seis caracteres, como D-7F3A2C."
                  : "Todo lo que se crea, edita, borra, contabiliza, anula, paga, descarga o imprime queda aquí, con quién lo hizo y cuándo."}
              </EmptyState>
            </div>
          ) : (
            <div className="sc-card sc-table-box p-0">
              <table className="w-full text-sm sc-log">
                <thead>
                  <tr>
                    <th className="text-center">Hora</th>
                    <th className="text-left">Quién</th>
                    <th className="text-left">Módulo</th>
                    <th className="text-center">Qué hizo</th>
                    <th className="text-left">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={5} className="sc-log-loading">
                        Cargando…
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    days.map(([day, list]) => (
                      <Fragment key={day}>
                        <tr className="sc-log-day">
                          <th colSpan={5} scope="colgroup">
                            {dayTitle(day)}
                          </th>
                        </tr>
                        {list.map((r) => {
                          const href = docHref(base, r);
                          const changes = r.action === "permisos" ? [] : (r.changes ?? []);
                          return (
                            <Fragment key={r.id}>
                              <tr className="sc-log-row" data-changes={changes.length > 0 ? "" : undefined}>
                                <td className="text-center sc-log-time">{timeOf(r.created_at)}</td>
                                <td className="sc-log-who">
                                  <strong>{whoName(r)}</strong>
                                  {r.actor_role && <small>{ROLE_LABEL[r.actor_role] ?? r.actor_role}</small>}
                                </td>
                                <td className="sc-log-mod">{MODULE_LABEL[r.module] ?? r.module}</td>
                                <td className="text-center sc-log-what">
                                  <span className="sc-log-act" data-tone={actionTone(r.action)}>
                                    {ACTION_LABEL[r.action] ?? r.action}
                                  </span>
                                </td>
                                <td className="sc-log-detail">
                                  {href ? (
                                    <Link href={href} className="sc-log-label">
                                      {r.label}
                                    </Link>
                                  ) : (
                                    <span className="sc-log-label">{r.label}</span>
                                  )}
                                  {r.detail && <span> · {nb(r.detail)}</span>}
                                  {r.code && (
                                    <span>
                                      {" "}
                                      · <code className="sc-log-code">{r.code}</code>
                                    </span>
                                  )}
                                </td>
                              </tr>
                              {changes.length > 0 && (
                                <tr className="sc-log-changes">
                                  <td aria-hidden="true" />
                                  <td colSpan={4}>
                                    <span className="sc-log-tag">Cambios</span>
                                    {changes.map((c, i) => (
                                      <span key={`${c.campo}-${i}`} className="sc-log-change">
                                        {c.campo}: <del>{nb(c.antes)}</del> <span aria-hidden="true">→</span>
                                        <span className="sr-only">pasó a</span> <strong>{nb(c.despues)}</strong>
                                      </span>
                                    ))}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && rows.length < count && (
            <div className="sc-log-more">
              <span>
                Se ven {rows.length.toLocaleString("es-CO")} de {count.toLocaleString("es-CO")}.
              </span>
              <button type="button" className="sc-btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Cargando…" : "Ver más"}
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
