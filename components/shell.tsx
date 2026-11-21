"use client";

// Menú lateral común. Si se pasa companyId, muestra las secciones de esa empresa.
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import logo from "@/public/logo.png";

type Item = { label: string; path: string };

function companyItems(companyId: string): Item[] {
  const base = `/companies/${companyId}`;
  return [
    { label: "Tesorería", path: `${base}/treasury` },
    { label: "Asientos", path: `${base}/entries` },
    { label: "Balance de prueba y mayor", path: `${base}/reports` },
    { label: "Estados financieros", path: `${base}/estados` },
    { label: "Conciliación bancaria", path: `${base}/conciliacion` },
    { label: "Saldos iniciales", path: `${base}/saldos-iniciales` },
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
  const items = companyId ? [...companyItems(companyId), ...GLOBAL_ITEMS] : GLOBAL_ITEMS;

  return (
    <div className="sc-shell">
      <aside className="sc-side">
        <div className="sc-side-brand">
          <Image src={logo} alt="" width={38} height={38} className="sc-side-logo" />
          <div>
            SimplyCount
            <small>Contabilidad multiempresa</small>
          </div>
        </div>
        <nav aria-label="Principal">
          {items.map((item) => {
            const active = pathname === item.path || pathname.startsWith(item.path + "/");
            return (
              <Link
                key={item.path}
                href={item.path}
                aria-current={active ? "page" : undefined}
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
