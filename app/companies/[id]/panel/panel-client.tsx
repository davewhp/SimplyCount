"use client";

// Empresa › Tu panel: qué módulos usa la empresa. Apagar uno no borra nada: solo lo quita del menú y de los
// avisos de Inicio; al volver a activarlo todo sigue ahí. Lo cambian el dueño y el contador.
import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { PanelHead } from "@/components/panel";
import { Icon } from "@/components/icons";
import { ModulePicker } from "@/components/module-picker";
import {
  MODULES,
  MODULE_KEYS,
  initialSelection,
  normalizeModules,
  notifyPanelChanged,
  sameModules,
  showsProductos,
  showsTerceros,
  type ModuleKey,
  type PersonKind,
} from "@/lib/modules";

type Company = { name: string; person_type: PersonKind; modules: string[] | null; purpose: string | null };

export default function PanelClient({ companyId }: { companyId: string }) {
  const [co, setCo] = useState<Company | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<ModuleKey>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [{ data: userData }, comp] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("companies").select("name, person_type, modules, purpose").eq("id", companyId).single(),
      ]);
      const mem = await supabase.from("memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user?.id ?? "").maybeSingle();
      if (!active) return;
      if (comp.error) return setMsg({ tone: "warn", text: comp.error.message });
      const c = comp.data as Company;
      setCo(c);
      // En la cuenta personal, modules en null = ningún módulo de negocio
      setSel(c.purpose === "personal" ? new Set(normalizeModules(c.modules ?? [], "natural")) : initialSelection(c.modules, c.person_type, false));
      setRole((mem.data?.role as string | undefined) ?? null);
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  const saved = useMemo(
    () => (co ? normalizeModules(co.modules ?? (co.purpose === "personal" ? [] : MODULE_KEYS), co.person_type) : []),
    [co],
  );

  if (!co) {
    return (
      <main className="sc-page">
        {msg ? (
          <p className="sc-alert" data-tone="warn">
            {msg.text}
          </p>
        ) : (
          <p className="text-sm text-gray-600">Cargando…</p>
        )}
      </main>
    );
  }

  const canEdit = role === "owner" || role === "accountant";
  const natural = co.person_type === "natural";
  const personal = co.purpose === "personal";
  const next = normalizeModules(sel, co.person_type);
  const dirty = !sameModules(next, saved);
  const on = new Set(next);
  const extra = [showsTerceros(on) ? "Terceros" : null, showsProductos(on) ? "Productos y servicios" : null].filter((x): x is string => !!x);

  async function save() {
    if (!co) return;
    setBusy(true);
    setMsg(null);
    const { data, error } = await createSupabaseBrowserClient().rpc("set_company_modules", { p_company_id: companyId, p_modules: next });
    setBusy(false);
    if (error) return setMsg({ tone: "warn", text: error.message });
    const mods = ((data as string[] | null) ?? next) as ModuleKey[];
    setCo({ ...co, modules: mods });
    setSel(new Set(mods));
    notifyPanelChanged();
    setMsg({ tone: "ok", text: personal && mods.length === 0 ? "Listo: tu cuenta queda solo con lo personal." : "Listo: el menú ya quedó así." });
  }

  function pick(v: Set<ModuleKey>) {
    setSel(v);
    setMsg(null);
  }

  return (
    <main className="sc-page sc-page-wide">
      <PanelHead
        title="Tu panel"
        subtitle={
          personal
            ? "Tu cuenta personal ya trae Inicio, Ingresos y facturas y Mi renta. Si además tienes un negocio, enciende aquí lo que necesites; apagarlo no borra nada."
            : "Escoge qué módulos usa tu empresa. Apagar uno no borra nada: solo lo quita del menú; si lo vuelves a activar, todo sigue ahí."
        }
      />
      {!canEdit && role && <p className="sc-alert">Puedes ver el panel. Lo cambian el dueño o el contador.</p>}
      <div className="sc-wizard" data-side="right">
        <section className="sc-card" aria-labelledby="tp-mods">
          <h2 className="sc-h2" id="tp-mods">
            Módulos
          </h2>
          <p className="text-sm text-gray-600">
            {personal ? "Cuenta personal: todo es opcional" : natural ? "Persona natural: todo es opcional" : "Persona jurídica: lo básico viene incluido"} · lo cambian el
            dueño y el contador
          </p>
          <div className="mt-4">
            <fieldset disabled={!canEdit || busy}>
              <ModulePicker person={co.person_type} value={sel} onChange={pick} />
            </fieldset>
          </div>
          {msg && (
            <p className="sc-alert mt-4" data-tone={msg.tone} role={msg.tone === "warn" ? "alert" : "status"}>
              {msg.text}
            </p>
          )}
          {canEdit && (
            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              {next.length === 0 && !personal && <small className="text-gray-600">Marca al menos un módulo</small>}
              <button type="button" className="sc-btn" disabled={!dirty || busy} onClick={() => pick(new Set(saved))}>
                Cancelar
              </button>
              <button type="button" className="sc-btn-primary" disabled={!dirty || busy || (next.length === 0 && !personal)} onClick={save}>
                <Icon name="check" size={18} stroke={2} />
                {busy ? "Guardando…" : "Guardar cambios"}
              </button>
            </div>
          )}
        </section>
        <section className="sc-card" aria-labelledby="tp-menu">
          <h2 className="sc-h2" id="tp-menu">
            Tu menú queda así
          </h2>
          <p className="text-sm text-gray-600">Cambia mientras marcas</p>
          <ul className="sc-menu-preview mt-3">
            {MODULES.map((m) => (
              <li key={m.key} data-off={on.has(m.key) ? undefined : ""}>
                <Icon name={m.icon} size={18} />
                <span>{m.name}</span>
                <small>{on.has(m.key) ? "En el menú" : "Apagado"}</small>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-gray-600">
            Además: {personal ? "Inicio, Ingresos y facturas, Mi renta y Tu panel" : "Inicio y Empresa"} siempre
            {extra.length > 0 ? `; ${extra.join(" y ")} porque los usan tus módulos` : ""}.
          </p>
          <p className="sc-note mt-3">Si alguien abre un módulo apagado desde un enlace guardado, la app le avisa que está apagado y le muestra el botón para activarlo.</p>
        </section>
      </div>
    </main>
  );
}
