"use client";

// Menú lateral común. Si se pasa companyId, muestra las secciones de esa empresa.
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import logo from "@/public/logo.png";

type Item = { label: string; path: string } | { group: string };

// Menú de la empresa agrupado, para que no crezca desordenado con cada módulo
function companyItems(companyId: string): Item[] {
  const base = `/companies/${companyId}`;
  return [
    { label: "Inicio", path: base },
    { group: "Operación" },
    { label: "Ventas", path: `${base}/ventas` },
    { label: "Terceros", path: `${base}/terceros` },
    { label: "Productos y servicios", path: `${base}/productos` },
    { label: "Tesorería", path: `${base}/treasury` },
    { label: "Nómina", path: `${base}/nomina` },
    { group: "Contabilidad" },
    { label: "Asientos", path: `${base}/entries` },
    { label: "Balance de prueba y mayor", path: `${base}/reports` },
    { label: "Estados financieros", path: `${base}/estados` },
    { label: "Conciliación bancaria", path: `${base}/conciliacion` },
    { label: "Saldos iniciales", path: `${base}/saldos-iniciales` },
    { group: "Empresa" },
    { label: "Usuarios de la empresa", path: `${base}/miembros` },
    { label: "Configuración inicial", path: `${base}/setup` },
  ];
}

const GLOBAL_ITEMS: Item[] = [
  { label: "Mis empresas", path: "/dashboard" },
  { label: "Seguridad", path: "/security" },
];

export default function Shell({
  companyId,
  children,
}: {
  companyId?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const items: Item[] = companyId ? [...companyItems(companyId), { group: "Cuenta" }, ...GLOBAL_ITEMS] : GLOBAL_ITEMS;

  return (
    <div className="sc-shell">
      <aside className="sc-side" data-open={menuOpen ? "" : undefined}>
        <div className="sc-side-top">
          <div className="sc-side-brand">
            <Image src={logo} alt="" width={38} height={38} className="sc-side-logo" />
            <div>
              SimplyCount
              <small>Contabilidad multiempresa</small>
            </div>
          </div>
          {/* Solo visible en pantallas pequeñas */}
          <button
            type="button"
            className="sc-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="sc-nav"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? "Cerrar" : "Menú"}
          </button>
        </div>
        <nav id="sc-nav" aria-label="Principal">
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
              <Link
                key={item.path}
                href={item.path}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="sc-side-foot">
          <form action="/auth/signout" method="post">
            <button type="submit">Cerrar sesión</button>
          </form>
        </div>
      </aside>
      <div className="sc-main">{children}</div>
    </div>
  );
}
