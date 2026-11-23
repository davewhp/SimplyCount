// Tu panel: los módulos que usa cada empresa.
// La persona natural escoge libremente; la persona jurídica siempre tiene lo básico (fixed) y solo apaga lo demás.
// En la base, companies.modules en null significa todo encendido (las empresas de antes).
import type { IconName } from "@/components/icons";

export type ModuleKey = "ventas" | "compras" | "inventario" | "tesoreria" | "nomina" | "rentabilidad" | "impuestos" | "fe" | "contabilidad" | "conciliacion";
export type ModuleGroup = "negocio" | "dian" | "conta";
export type PersonKind = "juridica" | "natural";
export type ModuleDef = { key: ModuleKey; name: string; desc: string; icon: IconName; group: ModuleGroup; fixed: boolean; hint?: string };

// En el orden del menú (el mismo que guarda la base)
export const MODULES: ModuleDef[] = [
  { key: "ventas", name: "Ventas y cobros", desc: "Facturas, cobros y cartera", icon: "cart", group: "negocio", fixed: true },
  { key: "compras", name: "Compras y gastos", desc: "Facturas de proveedores, pagos y lo que debes", icon: "file", group: "negocio", fixed: true },
  { key: "inventario", name: "Inventario", desc: "Existencias, kárdex y costo de lo vendido", icon: "box", group: "negocio", fixed: false },
  { key: "tesoreria", name: "Tesorería", desc: "Caja, bancos y movimientos de plata", icon: "bank", group: "negocio", fixed: true },
  { key: "nomina", name: "Nómina", desc: "Empleados, liquidación, PILA y archivo para el banco", icon: "briefcase", group: "negocio", fixed: false },
  { key: "rentabilidad", name: "Rentabilidad", desc: "Márgenes, por producto, por cliente y punto de equilibrio", icon: "percent", group: "negocio", fixed: false },
  { key: "impuestos", name: "Impuestos y vencimientos", desc: "IVA, retención y renta: qué declaras y cuándo vence", icon: "scale", group: "dian", fixed: true },
  {
    key: "fe",
    name: "Facturación electrónica",
    desc: "Factura y nómina electrónica ante la DIAN",
    icon: "receipt",
    group: "dian",
    fixed: true,
    hint: "Se usa con Ventas y cobros o con Nómina",
  },
  { key: "contabilidad", name: "Contabilidad", desc: "Asientos, balance de prueba y mayor, estados financieros y cierre de mes", icon: "book", group: "conta", fixed: true },
  { key: "conciliacion", name: "Conciliación bancaria", desc: "Cuadra tus bancos con el extracto cada mes", icon: "swap", group: "conta", fixed: false },
];

export const MODULE_GROUPS: { key: ModuleGroup; title: string }[] = [
  { key: "negocio", title: "Tu negocio" },
  { key: "dian", title: "Impuestos y DIAN" },
  { key: "conta", title: "Contabilidad" },
];

export const MODULE_KEYS: ModuleKey[] = MODULES.map((m) => m.key);
export const FIXED_JURIDICA: ModuleKey[] = MODULES.filter((m) => m.fixed).map((m) => m.key);

export function moduleDef(key: ModuleKey): ModuleDef {
  return MODULES.find((m) => m.key === key) as ModuleDef;
}

// Lo que está encendido (null o undefined = todo)
export function activeModules(modules: readonly string[] | null | undefined): Set<ModuleKey> {
  if (!modules) return new Set(MODULE_KEYS);
  return new Set(MODULE_KEYS.filter((k) => modules.includes(k)));
}

// Lo que se guarda: en el orden del menú y, en persona jurídica, con lo básico incluido
export function normalizeModules(selected: Iterable<string>, person: PersonKind): ModuleKey[] {
  const set = new Set(selected);
  return MODULE_KEYS.filter((k) => set.has(k) || (person === "juridica" && FIXED_JURIDICA.includes(k)));
}

// Con qué arranca la selección: lo guardado; si no hay nada, la persona natural nueva escoge desde cero
// y los demás (persona jurídica o empresas de antes) empiezan con todo encendido
export function initialSelection(modules: readonly string[] | null | undefined, person: PersonKind, fresh: boolean): Set<ModuleKey> {
  if (modules) return new Set(normalizeModules(modules, person));
  if (fresh && person === "natural") return new Set();
  return new Set(MODULE_KEYS);
}

export function sameModules(a: Iterable<string>, b: Iterable<string>): boolean {
  const x = [...new Set(a)].sort().join(",");
  const y = [...new Set(b)].sort().join(",");
  return x === y;
}

// Terceros y Productos y servicios no se escogen: aparecen con los módulos que los usan
export function showsTerceros(active: Set<ModuleKey>): boolean {
  return (["ventas", "compras", "nomina", "contabilidad"] as ModuleKey[]).some((k) => active.has(k));
}
export function showsProductos(active: Set<ModuleKey>): boolean {
  return (["ventas", "compras", "inventario"] as ModuleKey[]).some((k) => active.has(k));
}

// Módulo al que pertenece una página de la empresa (lo que va después de /companies/[id])
const ROUTES: [string, ModuleKey][] = [
  ["rentabilidad", "rentabilidad"],
  ["ventas", "ventas"],
  ["compras", "compras"],
  ["inventario", "inventario"],
  ["treasury", "tesoreria"],
  ["nomina", "nomina"],
  ["impuestos", "impuestos"],
  ["facturacion-electronica", "fe"],
  ["entries", "contabilidad"],
  ["reports", "contabilidad"],
  ["estados", "contabilidad"],
  ["cierre", "contabilidad"],
  ["saldos-iniciales", "contabilidad"],
  ["conciliacion", "conciliacion"],
];
export function moduleOfPath(rest: string): ModuleKey | null {
  const segment = rest.split("/")[1] ?? "";
  return ROUTES.find(([s]) => s === segment)?.[1] ?? null;
}

// Aviso para que el menú se actualice apenas se guarda Tu panel
export const PANEL_EVENT = "sc:panel";
export function notifyPanelChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PANEL_EVENT));
}
