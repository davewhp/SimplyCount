"use client";

// Marco común: menú lateral con íconos, barra superior (pestañas del módulo, pendientes y empresa)
// y, en el celular, una barra navy con el menú en un cajón. Si se pasa companyId, muestra las
// secciones de esa empresa.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import LogoMark from "@/components/logo";
import { Icon, iconMask, type IconName } from "@/components/icons";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { todayBogota } from "@/lib/payroll/dates";
import { money } from "@/lib/format";
import { shortDay } from "@/lib/tax/calendar";

type NavItem = { label: string; path: string; icon: IconName } | { group: string };
type Tab = { label: string; href: string; icon: IconName; exact?: boolean };
type Company = { id: string; name: string; setup_completed: boolean };
type Pending = { key: string; title: string; detail: string; href: string; tone?: "warn" };

// Menú de la empresa agrupado, para que no crezca desordenado con cada módulo
function companyItems(companyId: string): NavItem[] {
  const base = `/companies/${companyId}`;
  return [
    { label: "Inicio", path: base, icon: "home" },
    { label: "Rentabilidad", path: `${base}/rentabilidad`, icon: "percent" },
    { group: "Tu negocio" },
    { label: "Ventas", path: `${base}/ventas`, icon: "cart" },
    { label: "Compras y gastos", path: `${base}/compras`, icon: "file" },
    { label: "Inventario", path: `${base}/inventario`, icon: "box" },
    { label: "Tesorería", path: `${base}/treasury`, icon: "bank" },
    { label: "Nómina", path: `${base}/nomina`, icon: "briefcase" },
    { label: "Terceros", path: `${base}/terceros`, icon: "contacts" },
    { label: "Productos y servicios", path: `${base}/productos`, icon: "bars" },
    { group: "Contabilidad" },
    { label: "Impuestos", path: `${base}/impuestos`, icon: "scale" },
    { label: "Cierre de mes", path: `${base}/cierre`, icon: "calendar" },
    { label: "Asientos", path: `${base}/entries`, icon: "book" },
    { label: "Balance de prueba y mayor", path: `${base}/reports`, icon: "pie" },
    { label: "Estados financieros", path: `${base}/estados`, icon: "trend" },
    { label: "Conciliación bancaria", path: `${base}/conciliacion`, icon: "swap" },
    { label: "Saldos iniciales", path: `${base}/saldos-iniciales`, icon: "flag" },
    { group: "Empresa" },
    { label: "Perfil tributario", path: `${base}/perfil-tributario`, icon: "building" },
    { label: "Usuarios de la empresa", path: `${base}/miembros`, icon: "people" },
    { label: "Facturación electrónica", path: `${base}/facturacion-electronica`, icon: "receipt" },
    { label: "Configuración inicial", path: `${base}/setup`, icon: "sliders" },
  ];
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
  ["/facturacion-electronica", "receipt"],
  ["/perfil-tributario", "building"],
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
  // Al cambiar de empresa se queda en el mismo módulo (ventas, nómina…)
  const section = current ? pathname.slice(`/companies/${current}`.length).split("/")[1] : undefined;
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
              href={`/companies/${c.id}${c.id !== current && section ? `/${section}` : ""}`}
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

export default function Shell({
  companyId,
  children,
}: {
  companyId?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [email, setEmail] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pendingLoaded, setPendingLoaded] = useState(false);
  // Perfil tributario: hay 5 días para completarlo; después la empresa queda en pausa hasta completarlo
  const [taxGate, setTaxGate] = useState<{ blocked: boolean; daysLeft: number; dueDay: string } | null>(null);

  // Empresas del usuario, su correo y su rol en la empresa abierta
  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const [{ data: userData }, { data: comps }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("companies").select("id, name, setup_completed").order("name"),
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
        supabase.from("companies").select("setup_completed, tax_profile_completed_at, tax_profile_due_at").eq("id", companyId).maybeSingle(),
        supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft"),
        supabase.from("sales_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
        supabase.from("purchase_invoices").select("net_total, paid").eq("company_id", companyId).eq("status", "posted").lt("due_date", today),
        supabase.from("products").select("id, min_stock, inventory_items(quantity)").eq("company_id", companyId).eq("track_stock", true).eq("is_active", true),
      ]);
      if (!active) return;
      const list: Pending[] = [];
      const tax = compRes.data as { setup_completed: boolean; tax_profile_completed_at: string | null; tax_profile_due_at: string | null } | null;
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
      if (due.length > 0) {
        list.push({
          key: "cartera",
          title: `${due.length} factura${due.length === 1 ? "" : "s"} vencida${due.length === 1 ? "" : "s"}`,
          detail: `${money(due.reduce((a, b) => a + b, 0))} por cobrar`,
          href: `${base}/ventas/cartera`,
          tone: "warn",
        });
      }
      const owe = (payRes.data ?? []).map((i) => Number(i.net_total) - Number(i.paid)).filter((v) => v > 0);
      if (owe.length > 0) {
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
      if (low.length > 0) {
        list.push({
          key: "stock",
          title: `${low.length} producto${low.length === 1 ? "" : "s"} con poco inventario`,
          detail: "Están en el mínimo o por debajo",
          href: `${base}/inventario`,
        });
      }
      const drafts = draftsRes.count ?? 0;
      if (drafts > 0) {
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
  }, [companyId, pathname]);

  // Al navegar se cierra el cajón del celular
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenuOpen(false);
  }

  const items: NavItem[] = companyId ? companyItems(companyId) : GLOBAL_ITEMS;
  const companyBase = companyId ? `/companies/${companyId}` : "";
  const onProfile = !!companyId && pathname.startsWith(`${companyBase}/perfil-tributario`);
  const gateOpen = !!taxGate?.blocked && !onProfile && !pathname.startsWith(`${companyBase}/miembros`);
  const tabs = moduleTabs(companyId, pathname);
  const icon = sectionIcon(companyId, pathname);

  return (
    <div className="sc-shell">
      <aside className="sc-side" data-open={menuOpen ? "" : undefined}>
        <div className="sc-side-inner">
          <div className="sc-side-top">
            <Link href={companyId ? `/companies/${companyId}` : "/dashboard"} className="sc-side-brand">
              <LogoMark size={34} />
              <span>
                SimplyCount
                <small>Contabilidad multiempresa</small>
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
                      {item.group}
                    </span>
                  );
                }
                // "Inicio" solo se marca en su propia página; las demás también en sus subpáginas
                const isHome = companyId && item.path === `/companies/${companyId}`;
                const active = pathname === item.path || (!isHome && pathname.startsWith(item.path + "/"));
                return (
                  <Link key={item.path} href={item.path} aria-current={active ? "page" : undefined}>
                    <Icon name={item.icon} size={19} />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <UserMenu email={email} role={role} />
          </div>
        </div>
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
