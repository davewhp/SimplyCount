"use client";

// Marco común: menú lateral con íconos, barra superior (pestañas del módulo, pendientes y empresa)
// y, en el celular, una barra navy con el menú en un cajón. Si se pasa companyId, muestra las
// secciones de esa empresa.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import LogoMark from "@/components/logo";
import TableFit from "@/components/table-fit";
import { Icon, iconMask, type IconName } from "@/components/icons";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { money } from "@/lib/format";
import { shortDay } from "@/lib/tax/calendar";
import { LOG_SEEN_KEY } from "@/lib/bitacora";
import {
  MODULE_KEYS,
  PANEL_EVENT,
  activeModules,
  moduleDef,
  moduleOfPath,
  normalizeModules,
  notifyPanelChanged,
  showsProductos,
  showsTerceros,
  type ModuleKey,
  type PersonKind,
} from "@/lib/modules";

type NavItem = { label: string; path: string; icon: IconName; badge?: string } | { group: string };
// mod: módulo de Tu panel al que pertenece; uses: aparece si algún módulo encendido usa terceros o productos
// staff: solo para el dueño y el contador (consulta no la ve). badge: etiqueta corta al lado del nombre.
type MenuEntry =
  | { label: string; path: string; icon: IconName; mod?: ModuleKey; uses?: "terceros" | "productos"; staff?: boolean; badge?: string }
  | { group: string };
type Panel = { companyId: string; modules: string[] | null; person: PersonKind };
type Tab = { label: string; href: string; icon: IconName; exact?: boolean };
type Company = { id: string; name: string; setup_completed: boolean; purpose: string | null };
type Pending = { key: string; title: string; detail: string; href: string; tone?: "warn" };

// Menú de la empresa agrupado, para que no crezca desordenado con cada módulo. Solo muestra los módulos
// encendidos en Tu panel (mientras carga, o en empresas de antes, todo).
function companyItems(companyId: string, active: Set<ModuleKey> | null, role: string | null = null, logSeen = true): NavItem[] {
  const base = `/companies/${companyId}`;
  const entries: MenuEntry[] = [
    { label: "Inicio", path: base, icon: "home" },
    { label: "Rentabilidad", path: `${base}/rentabilidad`, icon: "percent", mod: "rentabilidad" },
    { group: "Tu negocio" },
    { label: "Ventas", path: `${base}/ventas`, icon: "cart", mod: "ventas" },
    { label: "Compras y gastos", path: `${base}/compras`, icon: "file", mod: "compras" },
    { label: "Inventario", path: `${base}/inventario`, icon: "box", mod: "inventario" },
    { label: "Tesorería", path: `${base}/treasury`, icon: "bank", mod: "tesoreria" },
    { label: "Nómina", path: `${base}/nomina`, icon: "briefcase", mod: "nomina" },
    { label: "Terceros", path: `${base}/terceros`, icon: "contacts", uses: "terceros" },
    { label: "Productos y servicios", path: `${base}/productos`, icon: "bars", uses: "productos" },
    { group: "Contabilidad" },
    { label: "Impuestos", path: `${base}/impuestos`, icon: "scale", mod: "impuestos" },
    { label: "Cierre de mes", path: `${base}/cierre`, icon: "calendar", mod: "contabilidad" },
    { label: "Asientos", path: `${base}/entries`, icon: "book", mod: "contabilidad" },
    { label: "Balance de prueba y mayor", path: `${base}/reports`, icon: "pie", mod: "contabilidad" },
    { label: "Estados financieros", path: `${base}/estados`, icon: "trend", mod: "contabilidad" },
    { label: "Conciliación bancaria", path: `${base}/conciliacion`, icon: "swap", mod: "conciliacion" },
    { label: "Saldos iniciales", path: `${base}/saldos-iniciales`, icon: "flag", mod: "contabilidad" },
    { group: "Empresa" },
    { label: "Perfil tributario", path: `${base}/perfil-tributario`, icon: "building" },
    { label: "Tu panel", path: `${base}/panel`, icon: "grid" },
    { label: "Usuarios de la empresa", path: `${base}/miembros`, icon: "people" },
    { label: "Bitácora", path: `${base}/bitacora`, icon: "clock", staff: true, badge: logSeen ? undefined : "Nuevo" },
    { label: "Facturación electrónica", path: `${base}/facturacion-electronica`, icon: "receipt", mod: "fe" },
    { label: "Configuración inicial", path: `${base}/setup`, icon: "sliders" },
  ];
  const on = active ?? new Set(MODULE_KEYS);
  const staff = role === "owner" || role === "accountant";
  const visible = entries.filter((e) => {
    if ("group" in e) return true;
    if (e.staff && !staff) return false;
    if (e.mod) return on.has(e.mod);
    if (e.uses === "terceros") return showsTerceros(on);
    if (e.uses === "productos") return showsProductos(on);
    return true;
  });
  // Un grupo que quedó vacío no se muestra
  const items: NavItem[] = visible
    .filter((e, i) => !("group" in e) || (i + 1 < visible.length && !("group" in visible[i + 1])))
    .map((e) => ("group" in e ? e : { label: e.label, path: e.path, icon: e.icon, badge: e.badge }));
  if (on.size < MODULE_KEYS.length) items.push({ label: "Agregar módulos", path: `${base}/panel#agregar`, icon: "plus" });
  return items;
}

// Cuenta personal: sus tres secciones y Tu panel. Si en Tu panel enciende módulos de negocio, aparecen
// en medio con sus grupos (sin el grupo Empresa). modules en null = ninguno.
function personalItems(companyId: string, modules: string[] | null): NavItem[] {
  const base = `/companies/${companyId}`;
  const items: NavItem[] = [
    { label: "Inicio", path: base, icon: "home" },
    { label: "Ingresos y facturas", path: `${base}/personal`, icon: "receipt" },
    { label: "Mi renta", path: `${base}/renta`, icon: "scale" },
  ];
  if (modules && modules.length > 0) {
    const biz = companyItems(companyId, activeModules(modules));
    const cut = biz.findIndex((e) => "group" in e && e.group === "Empresa");
    items.push(...biz.slice(1, cut < 0 ? undefined : cut));
  }
  items.push({ group: "Cuenta" }, { label: "Tu panel", path: `${base}/panel`, icon: "grid" });
  return items;
}

const GLOBAL_ITEMS: NavItem[] = [
  { label: "Mis empresas", path: "/dashboard", icon: "building" },
  { label: "Seguridad", path: "/security", icon: "shield" },
];

// Pestañas de los módulos que tienen varias pantallas
function moduleTabs(companyId: string | undefined, pathname: string): { label: string; tabs: Tab[] } | null {
  if (!companyId) return null;
  const base = `/companies/${companyId}`;
  if (pathname.startsWith(`${base}/rentabilidad`)) {
    return {
      label: "Rentabilidad",
      tabs: [
        { label: "Resumen", href: `${base}/rentabilidad`, icon: "percent", exact: true },
        { label: "Por producto", href: `${base}/rentabilidad/productos`, icon: "box" },
        { label: "Por cliente", href: `${base}/rentabilidad/clientes`, icon: "people" },
      ],
    };
  }
  if (pathname.startsWith(`${base}/ventas`)) {
    return {
      label: "Ventas",
      tabs: [
        { label: "Inicio", href: `${base}/ventas`, icon: "home", exact: true },
        { label: "Facturas", href: `${base}/ventas/facturas`, icon: "file" },
        { label: "Cobros", href: `${base}/ventas/cobros`, icon: "coins" },
        { label: "Cartera", href: `${base}/ventas/cartera`, icon: "clock" },
      ],
    };
  }
  if (pathname.startsWith(`${base}/compras`)) {
    return {
      label: "Compras",
      tabs: [
        { label: "Inicio", href: `${base}/compras`, icon: "home", exact: true },
        { label: "Facturas de proveedor", href: `${base}/compras/facturas`, icon: "file" },
        { label: "Pagos", href: `${base}/compras/pagos`, icon: "coins" },
      ],
    };
  }
  if (pathname.startsWith(`${base}/inventario`)) {
    return {
      label: "Inventario",
      tabs: [
        { label: "Existencias", href: `${base}/inventario`, icon: "box", exact: true },
        { label: "Ajuste por conteo", href: `${base}/inventario/ajuste`, icon: "sliders" },
        { label: "Inventario inicial", href: `${base}/inventario/inicial`, icon: "flag" },
      ],
    };
  }
  if (pathname.startsWith(`${base}/nomina`)) {
    return {
      label: "Nómina",
      tabs: [
        { label: "Inicio", href: `${base}/nomina`, icon: "home", exact: true },
        { label: "Empleados", href: `${base}/nomina/empleados`, icon: "people" },
        { label: "Liquidar", href: `${base}/nomina/liquidar`, icon: "play" },
        { label: "Configuración", href: `${base}/nomina/configuracion`, icon: "sliders" },
      ],
    };
  }
  return null;
}

// Ícono que acompaña el título de cada página
const SECTION_ICONS: [string, IconName][] = [
  ["/personal", "receipt"],
  ["/renta", "scale"],
  ["/rentabilidad", "percent"],
  ["/ventas/facturas", "file"],
  ["/ventas/cobros", "coins"],
  ["/ventas/cartera", "clock"],
  ["/ventas", "trend"],
  ["/compras/facturas", "file"],
  ["/compras/pagos", "coins"],
  ["/compras", "file"],
  ["/inventario", "box"],
  ["/impuestos", "scale"],
  ["/cierre", "calendar"],
  ["/terceros", "contacts"],
  ["/productos", "bars"],
  ["/treasury", "bank"],
  ["/nomina/empleados", "people"],
  ["/nomina/liquidar", "play"],
  ["/nomina/configuracion", "sliders"],
  ["/nomina", "briefcase"],
  ["/entries", "book"],
  ["/reports", "pie"],
  ["/estados", "trend"],
  ["/conciliacion", "swap"],
  ["/saldos-iniciales", "flag"],
  ["/miembros", "people"],
  ["/bitacora", "clock"],
  ["/facturacion-electronica", "receipt"],
  ["/perfil-tributario", "building"],
  ["/panel", "grid"],
  ["/setup", "sliders"],
];

function sectionIcon(companyId: string | undefined, pathname: string): IconName {
  if (!companyId) return pathname.startsWith("/security") ? "shield" : "building";
  const rest = pathname.slice(`/companies/${companyId}`.length);
  for (const [prefix, icon] of SECTION_ICONS) {
    if (rest === prefix || rest.startsWith(prefix + "/")) return icon;
  }
  return "home";
}

const ROLE_LABEL: Record<string, string> = { owner: "Propietario", accountant: "Contador", viewer: "Consulta" };

// Cierra un menú desplegable al tocar fuera de él o con Escape
function useDismiss(ref: React.RefObject<HTMLDivElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, open, close]);
}

function PendingBell({ items, loaded }: { items: Pending[]; loaded: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const count = items.length;
  return (
    <div className="sc-dropdown" ref={ref}>
      <button
        type="button"
        className="sc-round-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={count ? `Pendientes: ${count}` : "Pendientes: ninguno"}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="bell" size={20} />
        {count > 0 && (
          <span className="sc-badge" aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div className="sc-pop" role="menu" aria-label="Pendientes">
          <span className="sc-pop-title">Pendientes</span>
          {!loaded ? (
            <p className="sc-pop-empty">Revisando…</p>
          ) : count === 0 ? (
            <p className="sc-pop-empty">Todo al día.</p>
          ) : (
            items.map((it) => (
              <Link key={it.key} href={it.href} className="sc-pop-item" data-tone={it.tone} role="menuitem" onClick={() => setOpen(false)}>
                <Icon name={it.tone === "warn" ? "alert" : "clock"} size={18} />
                <span>
                  {it.title}
                  <small>{it.detail}</small>
                </span>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function CompanySwitcher({
  companies,
  current,
  pathname,
  className,
}: {
  companies: Company[];
  current?: string;
  pathname: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const cur = companies.find((c) => c.id === current);
  // Al cambiar de empresa se queda en el mismo módulo (ventas, nómina…), si la otra es del mismo tipo
  // (una cuenta personal no tiene ventas y una empresa no tiene «Mi renta»)
  const section = current ? pathname.slice(`/companies/${current}`.length).split("/")[1] : undefined;
  const keepSection = (c: Company) => !!section && c.id !== current && (c.purpose === "personal") === (cur?.purpose === "personal");
  return (
    <div className={`sc-dropdown ${className ?? ""}`} ref={ref}>
      <button
        type="button"
        className="sc-company"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={cur ? `Empresa: ${cur.name}. Cambiar de empresa` : "Elegir empresa"}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="building" size={18} />
        <span>{cur?.name ?? (current ? "Empresa" : "Elegir empresa")}</span>
        <Icon name="chev-down" size={16} />
      </button>
      {open && (
        <div className="sc-pop" role="menu" aria-label="Tus empresas">
          <span className="sc-pop-title">Tus empresas</span>
          {companies.map((c) => (
            <Link
              key={c.id}
              href={`/companies/${c.id}${keepSection(c) ? `/${section}` : ""}`}
              className="sc-pop-item"
              aria-current={c.id === current ? "page" : undefined}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              <Icon name="building" size={18} />
              <span>{c.name}</span>
            </Link>
          ))}
          <span className="sc-pop-sep" />
          <Link href="/dashboard" className="sc-pop-item" role="menuitem" onClick={() => setOpen(false)}>
            <Icon name="arrow-right" size={18} />
            <span>Ver todas mis empresas</span>
          </Link>
        </div>
      )}
    </div>
  );
}

function UserMenu({ email, role }: { email: string | null; role: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const initial = email ? email[0] : "·";
  return (
    <div className="sc-user" ref={ref}>
      <button type="button" className="sc-user-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="sc-avatar" aria-hidden="true">
          {initial}
        </span>
        <span>
          <strong>{email ?? "Tu cuenta"}</strong>
          <small>{role ? ROLE_LABEL[role] ?? role : "Cuenta"}</small>
        </span>
        <Icon name="updown" size={16} />
      </button>
      {open && (
        <div className="sc-pop sc-pop-up" role="menu" aria-label="Tu cuenta">
          <Link href="/dashboard" className="sc-pop-item" role="menuitem" onClick={() => setOpen(false)}>
            <Icon name="building" size={18} />
            <span>Mis empresas</span>
          </Link>
          <Link href="/security" className="sc-pop-item" role="menuitem" onClick={() => setOpen(false)}>
            <Icon name="shield" size={18} />
            <span>Seguridad</span>
          </Link>
          <span className="sc-pop-sep" />
          <form action="/auth/signout" method="post">
            <button type="submit" className="sc-pop-item" role="menuitem">
              <Icon name="logout" size={18} />
              <span>Cerrar sesión</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// Menú recogido a solo íconos (en pantallas grandes); se recuerda en este navegador
const MENU_KEY = "sc-menu";
const MENU_EVENT = "sc-menu";
function subscribeMenu(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(MENU_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(MENU_EVENT, cb);
  };
}
// Mientras alguien organiza su Inicio, el menú se recoge a solo íconos para dar espacio, sin cambiar lo que la
// persona dejó escogido; si lo abre a mano, queda abierto
let organizing = false;
export function setMenuOrganizing(on: boolean) {
  if (organizing === on) return;
  organizing = on;
  window.dispatchEvent(new Event(MENU_EVENT));
}
function stopOrganizing() {
  organizing = false;
}
function readMenu() {
  if (organizing) return true;
  try {
    return window.localStorage.getItem(MENU_KEY) === "recogido";
  } catch {
    return false;
  }
}
// «Nuevo» al lado de Bitácora hasta que la persona la abre (lo marca la pantalla de la bitácora)
function readLogSeen() {
  try {
    return window.localStorage.getItem(LOG_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export default function Shell({
  companyId,
  children,
}: {
  companyId?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const collapsed = useSyncExternalStore(subscribeMenu, readMenu, () => false);
  const logSeen = useSyncExternalStore(subscribeMenu, readLogSeen, () => true);
  // Con el menú recogido, el nombre de cada opción aparece al pasar el mouse (o al llegar con el teclado)
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  function toggleMenu() {
    stopOrganizing();
    try {
      window.localStorage.setItem(MENU_KEY, collapsed ? "abierto" : "recogido");
    } catch {
      // Sin almacenamiento: no se puede recordar
    }
    setTip(null);
    window.dispatchEvent(new Event(MENU_EVENT));
  }
  const showTip = (e: React.SyntheticEvent<HTMLElement>, label: string) => {
    if (!collapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };
  const hideTip = () => setTip(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [email, setEmail] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pendingLoaded, setPendingLoaded] = useState(false);
  // Perfil tributario: hay 5 días para completarlo; después la empresa queda en pausa hasta completarlo
  const [taxGate, setTaxGate] = useState<{ blocked: boolean; daysLeft: number; dueDay: string } | null>(null);
  // Módulos de Tu panel de la empresa abierta; se vuelven a leer cuando alguien los guarda
  const [panel, setPanel] = useState<Panel | null>(null);
  const [panelTick, setPanelTick] = useState(0);
  useEffect(() => {
    const onChange = () => setPanelTick((n) => n + 1);
    window.addEventListener(PANEL_EVENT, onChange);
    return () => window.removeEventListener(PANEL_EVENT, onChange);
  }, []);

  // Empresas del usuario, su correo y su rol en la empresa abierta
  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [{ data: userData }, { data: comps }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("companies").select("id, name, setup_completed, purpose").order("name"),
      ]);
      if (!active) return;
      setEmail(userData.user?.email ?? null);
      setCompanies((comps ?? []) as Company[]);
      if (companyId && userData.user) {
        const { data: m } = await supabase
          .from("memberships")
          .select("role")
          .eq("company_id", companyId)
          .eq("user_id", userData.user.id)
          .maybeSingle();
        if (active) setRole((m?.role as string | undefined) ?? null);
      }
    })();
    return () => {
      active = false;
    };
  }, [companyId]);

  // Pendientes de la empresa (se revisan de nuevo al cambiar de página)
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const base = `/companies/${companyId}`;
      const today = todayBogota();
      const [compRes, draftsRes, dueRes, payRes, stockRes] = await Promise.all([
        supabase
          .from("companies")
          .select("setup_completed, tax_profile_completed_at, tax_profile_due_at, modules, person_type, purpose")
          .eq("id", companyId)
          .maybeSingle(),
        supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft"),
        supabase.from("sales_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
        supabase.from("purchase_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
        supabase.from("products").select("id, min_stock, inventory_items(quantity)").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true),
      ]);
      if (!active) return;
      const list: Pending[] = [];
      const tax = compRes.data as {
        setup_completed: boolean;
        tax_profile_completed_at: string | null;
        tax_profile_due_at: string | null;
        modules: string[] | null;
        person_type: PersonKind;
        purpose: string | null;
      } | null;
      if (tax) setPanel({ companyId, modules: tax.modules, person: tax.person_type });
      // Cuenta personal: no tiene perfil tributario ni configuración inicial; sus pendientes son otros
      if (tax?.purpose === "personal") {
        setTaxGate(null);
        const [prof, rev] = await Promise.all([
          supabase.from("personal_profiles").select("has_rut").eq("company_id", companyId).maybeSingle(),
          supabase.from("personal_invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("kind", "revisar"),
        ]);
        if (!active) return;
        if (!prof.data || prof.data.has_rut === null) {
          list.push({ key: "rut", title: "¿Tienes RUT?", detail: "Respóndelo para saber qué te aplica", href: `${base}/personal#rut` });
        }
        const toReview = rev.count ?? 0;
        if (toReview > 0) {
          list.push({
            key: "revisar",
            title: `${toReview} factura${toReview === 1 ? "" : "s"} por revisar`,
            detail: "No aparece tu documento: dinos si es ingreso o compra",
            href: `${base}/personal/facturas?ver=revisar`,
            tone: "warn",
          });
        }
        setPending(list);
        setPendingLoaded(true);
        return;
      }
      // Los avisos de un módulo apagado no se muestran
      const on = activeModules(tax?.modules);
      if (tax && !tax.tax_profile_completed_at && tax.tax_profile_due_at) {
        const dueDay = new Date(tax.tax_profile_due_at).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
        const daysLeft = Math.ceil((new Date(tax.tax_profile_due_at).getTime() - Date.now()) / 86_400_000);
        setTaxGate({ blocked: daysLeft <= 0, daysLeft, dueDay });
        list.push({
          key: "perfil",
          title: "Perfil tributario",
          detail: daysLeft > 0 ? `Complétalo antes del ${shortDay(dueDay)}` : "El plazo pasó: complétalo para seguir",
          href: `${base}/perfil-tributario`,
          tone: "warn",
        });
      } else {
        setTaxGate(null);
      }
      if (compRes.data && !compRes.data.setup_completed) {
        list.push({ key: "setup", title: "Configuración inicial", detail: "Registra tus cuentas y saldos de arranque", href: `${base}/setup`, tone: "warn" });
      }
      const due = (dueRes.data ?? []).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
      if (due.length > 0 && on.has("ventas")) {
        list.push({
          key: "cartera",
          title: `${due.length} factura${due.length === 1 ? "" : "s"} vencida${due.length === 1 ? "" : "s"}`,
          detail: `${money(due.reduce((a, b) => a + b, 0))} por cobrar`,
          href: `${base}/ventas/cartera`,
          tone: "warn",
        });
      }
      const owe = (payRes.data ?? []).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
      if (owe.length > 0 && on.has("compras")) {
        list.push({
          key: "porpagar",
          title: `${owe.length} factura${owe.length === 1 ? "" : "s"} de proveedor vencida${owe.length === 1 ? "" : "s"}`,
          detail: `${money(owe.reduce((a, b) => a + b, 0))} por pagar`,
          href: `${base}/compras`,
          tone: "warn",
        });
      }
      const low = ((stockRes.data ?? []) as { min_stock: number; inventory_items: { quantity: number } | { quantity: number }[] | null }[]).filter((p) => {
        const it = Array.isArray(p.inventory_items) ? p.inventory_items[0] : p.inventory_items;
        return Number(p.min_stock) > 0 && Number(it?.quantity ?? 0) <= Number(p.min_stock);
      });
      if (low.length > 0 && on.has("inventario")) {
        list.push({
          key: "stock",
          title: `${low.length} producto${low.length === 1 ? "" : "s"} con poco inventario`,
          detail: "Están en el mínimo o por debajo",
          href: `${base}/inventario`,
        });
      }
      const drafts = draftsRes.count ?? 0;
      if (drafts > 0 && on.has("contabilidad")) {
        list.push({
          key: "drafts",
          title: `${drafts} asiento${drafts === 1 ? "" : "s"} en borrador`,
          detail: "No cuentan en los reportes hasta que los contabilices",
          href: `${base}/entries`,
        });
      }
      setPending(list);
      setPendingLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [companyId, pathname, panelTick]);

  // Al navegar se cierra el cajón del celular
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenuOpen(false);
  }

  const companyBase = companyId ? `/companies/${companyId}` : "";
  const panelHere = panel && panel.companyId === companyId ? panel : null;
  const active = panelHere ? activeModules(panelHere.modules) : null;
  const currentCompany = companyId ? companies.find((c) => c.id === companyId) : undefined;
  const personal = currentCompany?.purpose === "personal";
  // Mientras se sabe si es cuenta personal o empresa, solo Inicio: así no aparece un menú que no es
  const items: NavItem[] = !companyId
    ? GLOBAL_ITEMS
    : !currentCompany
      ? [{ label: "Inicio", path: companyBase, icon: "home" }]
      : personal
        ? personalItems(companyId, panelHere ? panelHere.modules : null)
        : companyItems(companyId, active, role, logSeen);
  // Página de un módulo apagado (por ejemplo, desde un enlace guardado)
  const pageModule = companyId ? moduleOfPath(pathname.slice(companyBase.length)) : null;
  const moduleOff = !!(panelHere && panelHere.modules && pageModule && active && !active.has(pageModule));
  const onProfile = !!companyId && pathname.startsWith(`${companyBase}/perfil-tributario`);
  const gateOpen = !!taxGate?.blocked && !onProfile && !pathname.startsWith(`${companyBase}/miembros`);
  const tabs = moduleTabs(companyId, pathname);
  const icon = sectionIcon(companyId, pathname);

  return (
    <div className="sc-shell" data-menu={collapsed ? "recogido" : undefined}>
      <TableFit />
      <aside className="sc-side" data-open={menuOpen ? "" : undefined}>
        <div className="sc-side-inner">
          <div className="sc-side-top">
            <Link href={companyId ? `/companies/${companyId}` : "/dashboard"} className="sc-side-brand">
              <LogoMark size={34} />
              <span>
                SimplyCount
                <small>{personal && currentCompany ? `${currentCompany.name} · Personal` : "Contabilidad multiempresa"}</small>
              </span>
            </Link>
            {/* Solo en pantallas pequeñas */}
            <div className="sc-side-mobile">
              {companyId && <PendingBell items={pending} loaded={pendingLoaded} />}
              <button
                type="button"
                className="sc-menu-btn"
                aria-expanded={menuOpen}
                aria-controls="sc-side-panel"
                aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <Icon name={menuOpen ? "x" : "menu"} size={22} />
              </button>
            </div>
          </div>
          <div className="sc-side-panel" id="sc-side-panel">
            <CompanySwitcher companies={companies} current={companyId} pathname={pathname} className="sc-company-drawer" />
            <nav className="sc-nav" aria-label="Principal">
              {items.map((item) => {
                if ("group" in item) {
                  return (
                    <span key={`g-${item.group}`} className="sc-nav-group">
                      <span className="sc-nav-label">{item.group}</span>
                    </span>
                  );
                }
                // "Inicio" solo se marca en su propia página; las demás también en sus subpáginas
                const isHome = companyId && item.path === `/companies/${companyId}`;
                const active = pathname === item.path || (!isHome && pathname.startsWith(item.path + "/"));
                return (
                  <Link
                    key={item.path}
                    href={item.path}
                    aria-current={active ? "page" : undefined}
                    onMouseEnter={(e) => showTip(e, item.label)}
                    onMouseLeave={hideTip}
                    onFocus={(e) => showTip(e, item.label)}
                    onBlur={hideTip}
                  >
                    <Icon name={item.icon} size={19} />
                    <span className="sc-nav-label">{item.label}</span>
                    {item.badge && <span className="sc-nav-new">{item.badge}</span>}
                  </Link>
                );
              })}
            </nav>
            <button
              type="button"
              className="sc-side-collapse"
              aria-pressed={collapsed}
              onClick={toggleMenu}
              onMouseEnter={(e) => showTip(e, "Abrir el menú")}
              onMouseLeave={hideTip}
            >
              <Icon name={collapsed ? "chev-right" : "chev-left"} size={18} />
              <span className="sc-nav-label">{collapsed ? "Abrir el menú" : "Recoger el menú"}</span>
            </button>
            <UserMenu email={email} role={role} />
          </div>
        </div>
        {collapsed && tip && (
          <span className="sc-navtip" role="tooltip" style={{ top: tip.top }}>
            {tip.label}
          </span>
        )}
      </aside>
      <div
        className="sc-main"
        data-icon={icon}
        style={{ "--sc-section-icon": iconMask(icon) } as React.CSSProperties}
      >
        <header className="sc-topbar sc-noprint">
          {tabs && (
            <nav className="sc-subnav" aria-label={tabs.label}>
              {tabs.tabs.map((t) => {
                const active = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(t.href + "/");
                return (
                  <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}>
                    <Icon name={t.icon} size={17} />
                    {t.label}
                  </Link>
                );
              })}
            </nav>
          )}
          <div className="sc-topbar-end">
            {companyId && <PendingBell items={pending} loaded={pendingLoaded} />}
            <CompanySwitcher companies={companies} current={companyId} pathname={pathname} />
          </div>
        </header>
        {gateOpen ? (
          <TaxProfileGate base={companyBase} canEdit={role === "owner" || role === "accountant"} />
        ) : moduleOff && panelHere && panelHere.modules && pageModule && companyId ? (
          <ModuleOffGate
            companyId={companyId}
            mod={pageModule}
            modules={panelHere.modules}
            person={panelHere.person}
            canEdit={role === "owner" || role === "accountant"}
          />
        ) : (
          <>
            {taxGate && !taxGate.blocked && !onProfile && (
              <div className="sc-banner sc-noprint" role="status">
                <Icon name="calendar" size={18} />
                <span>
                  Completa el perfil tributario de la empresa: te {taxGate.daysLeft === 1 ? "queda 1 día" : `quedan ${taxGate.daysLeft} días`} (hasta el{" "}
                  {shortDay(taxGate.dueDay)}).
                </span>
                <Link href={`${companyBase}/perfil-tributario`} className="sc-btn sc-btn-sm">
                  Completar ahora
                </Link>
              </div>
            )}
            {children}
          </>
        )}
      </div>
    </div>
  );
}

// Pasado el plazo, la empresa queda en pausa (menos el perfil y los usuarios) hasta completar el perfil tributario
function TaxProfileGate({ base, canEdit }: { base: string; canEdit: boolean }) {
  return (
    <main className="sc-page">
      <section className="sc-card sc-gate">
        <span className="sc-gate-icon" aria-hidden="true">
          <Icon name="building" size={28} />
        </span>
        <h1 className="sc-h2">Completa el perfil tributario para seguir</h1>
        <p className="text-sm text-gray-600">
          Pasaron los 5 días para completarlo. Con él, SimplyCount te dice qué impuestos declaras, cada cuánto y cuándo vencen para tu NIT. Toma unos 2 minutos.
        </p>
        {canEdit ? (
          <Link href={`${base}/perfil-tributario`} className="sc-btn-primary">
            Completar el perfil tributario
          </Link>
        ) : (
          <p className="sc-alert">Pídele al dueño o al contador de la empresa que lo complete. Mientras tanto la empresa queda en pausa.</p>
        )}
        <Link href={`${base}/miembros`} className="sc-link-btn">
          Invitar a mi contador
        </Link>
      </section>
    </main>
  );
}

// Un módulo apagado en Tu panel: no se borra nada, solo no aparece; el dueño o el contador lo activan aquí mismo
function ModuleOffGate({
  companyId,
  mod,
  modules,
  person,
  canEdit,
}: {
  companyId: string;
  mod: ModuleKey;
  modules: string[];
  person: PersonKind;
  canEdit: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const def = moduleDef(mod);

  async function activate() {
    setBusy(true);
    setError(null);
    const { error: e } = await createSupabaseBrowserClient().rpc("set_company_modules", {
      p_company_id: companyId,
      p_modules: normalizeModules([...modules, mod], person),
    });
    setBusy(false);
    if (e) return setError(e.message);
    notifyPanelChanged();
  }

  return (
    <main className="sc-page">
      <section className="sc-card sc-gate">
        <span className="sc-gate-icon" aria-hidden="true">
          <Icon name={def.icon} size={28} />
        </span>
        <h1 className="sc-h2">El módulo {def.name} está apagado</h1>
        <p className="text-sm text-gray-600">
          Esta empresa no lo usa, por eso no aparece en el menú. Lo que ya tenía guardado sigue ahí: al activarlo vuelve a aparecer todo.
        </p>
        {error && (
          <p className="sc-alert" data-tone="warn" role="alert">
            {error}
          </p>
        )}
        {canEdit ? (
          <button type="button" className="sc-btn-primary" disabled={busy} onClick={activate}>
            {busy ? "Activando…" : `Activar ${def.name}`}
          </button>
        ) : (
          <p className="sc-alert">Pídele al dueño o al contador de la empresa que lo active en Tu panel.</p>
        )}
        <Link href={`/companies/${companyId}/panel`} className="sc-link-btn">
          Ver Tu panel
        </Link>
      </section>
    </main>
  );
}
