// Inicio a tu medida: el catálogo de tableros, el Inicio de siempre y cómo se acomodan en la cuadrícula.
// Cada persona guarda el suyo por empresa (public.home_layouts): qué tableros ve, en qué orden y de qué tamaño.
import type { IconName } from "@/components/icons";
import type { ModuleKey } from "@/lib/modules";

export type Size = "P" | "M" | "G" | "C";
export const SIZES: Size[] = ["P", "M", "G", "C"];
export const SIZE_LABEL: Record<Size, string> = { P: "Pequeño", M: "Mediano", G: "Grande", C: "Completo" };

export type Scope = "empresa" | "personal";
export type Meses = 6 | 12;

export type TableroId =
  | "caja"
  | "ingresos_mes"
  | "gastos_mes"
  | "utilidad_mes"
  | "ingresos_gastos"
  | "vencimientos"
  | "pendientes"
  | "cartera"
  | "por_pagar"
  | "saldos"
  | "rent_productos"
  | "clientes"
  | "nomina"
  | "inventario_bajo"
  | "flujo_caja"
  | "impuestos"
  | "indicadores"
  | "gastos_tipo"
  | "p_ingresos"
  | "p_compras"
  | "p_renta"
  | "p_pasos"
  | "p_topes";

export type TableroDef = {
  id: TableroId;
  scope: Scope;
  title: string;
  desc: string;
  icon: IconName;
  size: Size; // con el que llega al agregarlo
  stat?: boolean; // una cifra: en el celular, si es pequeño, van de a dos por fila
  meses?: boolean; // gráfica que se ve de 6 o de 12 meses
  modules?: ModuleKey[]; // aparece si alguno de estos módulos está encendido en Tu panel (sin lista: siempre)
};

export const TABLEROS: TableroDef[] = [
  { id: "caja", scope: "empresa", title: "Caja y bancos", desc: "Saldo de hoy", icon: "bank", size: "P", stat: true, modules: ["tesoreria"] },
  { id: "ingresos_mes", scope: "empresa", title: "Ingresos del mes", desc: "Con la diferencia contra el mes anterior", icon: "up", size: "P", stat: true },
  { id: "gastos_mes", scope: "empresa", title: "Gastos del mes", desc: "Gastos y costos, contra el mes anterior", icon: "down", size: "P", stat: true },
  { id: "utilidad_mes", scope: "empresa", title: "Utilidad del mes", desc: "Y el margen", icon: "trend", size: "P", stat: true },
  { id: "ingresos_gastos", scope: "empresa", title: "Ingresos y gastos", desc: "Gráfica de los últimos 6 o 12 meses", icon: "bars", size: "G", meses: true },
  { id: "vencimientos", scope: "empresa", title: "Próximos vencimientos", desc: "Impuestos y pagos de nómina", icon: "calendar", size: "P", modules: ["impuestos", "nomina"] },
  { id: "pendientes", scope: "empresa", title: "Pendientes", desc: "Lo que falta por hacer", icon: "bell", size: "M" },
  { id: "cartera", scope: "empresa", title: "Cartera por edades", desc: "Por vencer y vencida a 30, 60, 90 y más de 90 días", icon: "clock", size: "M", modules: ["ventas"] },
  { id: "por_pagar", scope: "empresa", title: "Cuentas por pagar", desc: "Lo que debes y cuándo vence", icon: "file", size: "M", modules: ["compras"] },
  { id: "saldos", scope: "empresa", title: "Saldos por cuenta", desc: "Caja y cada banco", icon: "bank", size: "P", modules: ["tesoreria"] },
  { id: "rent_productos", scope: "empresa", title: "Rentabilidad por producto", desc: "Margen de los que más venden", icon: "percent", size: "M", modules: ["rentabilidad"] },
  { id: "clientes", scope: "empresa", title: "Mejores clientes", desc: "Quién más compra en el año", icon: "people", size: "M", modules: ["ventas"] },
  { id: "nomina", scope: "empresa", title: "Nómina del mes", desc: "Costo y estado", icon: "briefcase", size: "P", modules: ["nomina"] },
  { id: "inventario_bajo", scope: "empresa", title: "Inventario bajo el mínimo", desc: "Qué reponer", icon: "box", size: "P", modules: ["inventario"] },
  { id: "flujo_caja", scope: "empresa", title: "Flujo de caja", desc: "Entradas y salidas por mes", icon: "swap", size: "G", meses: true, modules: ["tesoreria"] },
  { id: "impuestos", scope: "empresa", title: "Impuestos por pagar", desc: "IVA y retenciones del periodo", icon: "scale", size: "P", modules: ["impuestos"] },
  { id: "indicadores", scope: "empresa", title: "Indicadores", desc: "UVT, salario mínimo y auxilio", icon: "info", size: "P" },
  { id: "gastos_tipo", scope: "empresa", title: "Gastos por tipo", desc: "En qué se va la plata", icon: "pie", size: "M" },

  { id: "p_ingresos", scope: "personal", title: "Ingresos del año", desc: "Con factura y sin factura", icon: "up", size: "P", stat: true },
  { id: "p_compras", scope: "personal", title: "Compras del año", desc: "Las facturas electrónicas a tu nombre", icon: "down", size: "P", stat: true },
  { id: "p_renta", scope: "personal", title: "Renta del año", desc: "Si con lo registrado debes declarar", icon: "scale", size: "P", stat: true },
  { id: "p_pasos", scope: "personal", title: "Tus pasos", desc: "RUT, ingresos, facturas y renta", icon: "check", size: "G" },
  { id: "p_topes", scope: "personal", title: "Valores del año", desc: "UVT y topes para declarar renta", icon: "info", size: "P" },
];

const DEFS = new Map<string, TableroDef>(TABLEROS.map((t) => [t.id, t]));

export function tablero(id: TableroId): TableroDef {
  return DEFS.get(id) as TableroDef;
}

export type Item = { id: TableroId; size: Size; meses?: Meses };

// El Inicio de siempre: el mismo de antes de poder personalizarlo
const DEFAULTS: Record<Scope, Item[]> = {
  empresa: [
    { id: "caja", size: "P" },
    { id: "ingresos_mes", size: "P" },
    { id: "gastos_mes", size: "P" },
    { id: "utilidad_mes", size: "P" },
    { id: "ingresos_gastos", size: "G" },
    { id: "vencimientos", size: "P" },
    { id: "saldos", size: "P" },
    { id: "pendientes", size: "P" },
    { id: "indicadores", size: "P" },
  ],
  personal: [
    { id: "p_ingresos", size: "P" },
    { id: "p_compras", size: "P" },
    { id: "p_renta", size: "P" },
    { id: "p_pasos", size: "G" },
    { id: "p_topes", size: "P" },
  ],
};

export function inicioDeSiempre(scope: Scope): Item[] {
  return DEFAULTS[scope].map((i) => ({ ...i }));
}

// ¿Se puede ver con los módulos encendidos? (null: todos encendidos)
export function disponible(def: TableroDef, on: ReadonlySet<ModuleKey> | null): boolean {
  return !def.modules || !on || def.modules.some((m) => on.has(m));
}

export function catalogo(scope: Scope, on: ReadonlySet<ModuleKey> | null): TableroDef[] {
  return TABLEROS.filter((t) => t.scope === scope && disponible(t, on));
}

// Lo guardado, revisado: tableros que existen en este tipo de cuenta, sin repetir, con tamaños válidos.
// Devuelve null si no hay nada que sirva (se usa el Inicio de siempre); [] es un Inicio vaciado a propósito.
export function leerLayout(raw: unknown, scope: Scope): Item[] | null {
  if (!raw || typeof raw !== "object") return null;
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  const seen = new Set<string>();
  const out: Item[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const { id, size, meses } = it as { id?: unknown; size?: unknown; meses?: unknown };
    const def = typeof id === "string" ? DEFS.get(id) : undefined;
    if (!def || def.scope !== scope || seen.has(def.id)) continue;
    seen.add(def.id);
    const s = SIZES.includes(size as Size) ? (size as Size) : def.size;
    out.push(def.meses && meses === 12 ? { id: def.id, size: s, meses: 12 } : { id: def.id, size: s });
  }
  return out;
}

export function paraGuardar(items: Item[]): { v: 1; items: Item[] } {
  return { v: 1, items: items.map((i) => (i.meses === 12 ? { id: i.id, size: i.size, meses: 12 } : { id: i.id, size: i.size })) };
}

export function mismoInicio(a: Item[], b: Item[]): boolean {
  return JSON.stringify(paraGuardar(a)) === JSON.stringify(paraGuardar(b));
}

// Mueve un tablero justo antes (o después) de otro
export function moverJunto(items: Item[], id: TableroId, target: TableroId, after: boolean): Item[] {
  if (id === target) return items;
  const moving = items.find((i) => i.id === id);
  if (!moving) return items;
  const rest = items.filter((i) => i.id !== id);
  const at = rest.findIndex((i) => i.id === target);
  if (at < 0) return items;
  rest.splice(after ? at + 1 : at, 0, moving);
  return rest;
}

export function agregar(items: Item[], id: TableroId): Item[] {
  if (items.some((i) => i.id === id)) return items;
  return [...items, { id, size: tablero(id).size }];
}

export function quitar(items: Item[], id: TableroId): Item[] {
  return items.filter((i) => i.id !== id);
}

export function cambiar(items: Item[], id: TableroId, patch: Partial<Pick<Item, "size" | "meses">>): Item[] {
  return items.map((i) => {
    if (i.id !== id) return i;
    const next: Item = { ...i, ...patch };
    if (next.meses !== 12) delete next.meses;
    return next;
  });
}

// Columnas (de 12) que pide cada tamaño según el ancho: en pantalla grande, en mediana y en el celular
export type Ancho = "lg" | "md" | "sm";
const BASE: Record<Exclude<Ancho, "sm">, Record<Size, number>> = {
  lg: { P: 3, M: 6, G: 8, C: 12 },
  md: { P: 6, M: 6, G: 12, C: 12 },
};

export function columnas(items: Item[], ancho: Ancho): number[] {
  const base = items.map((i) => (ancho === "sm" ? (i.size === "P" && tablero(i.id).stat ? 6 : 12) : BASE[ancho][i.size]));
  return empacar(base);
}

// Filas parejas: se llenan en orden y, si en una fila sobra espacio, se reparte para que todas lleguen al
// mismo borde. Primero los pequeños pasan de 3 a 4 columnas; lo que aún sobre va a los más anchos de la fila.
export function empacar(base: number[]): number[] {
  const out = base.map((b) => Math.min(12, Math.max(1, b)));
  let i = 0;
  while (i < out.length) {
    let j = i;
    let sum = 0;
    while (j < out.length && sum + out[j] <= 12) {
      sum += out[j];
      j++;
    }
    let left = 12 - sum;
    for (let k = i; k < j && left > 0; k++) {
      if (out[k] === 3) {
        out[k] = 4;
        left--;
      }
    }
    if (left > 0) {
      const max = Math.max(...out.slice(i, j));
      const ties: number[] = [];
      for (let k = i; k < j; k++) if (out[k] === max) ties.push(k);
      const share = Math.floor(left / ties.length);
      let extra = left % ties.length;
      for (const k of ties) {
        out[k] += share + (extra > 0 ? 1 : 0);
        if (extra > 0) extra--;
      }
    }
    i = j;
  }
  return out;
}

// Al arrastrar la esquina: el tamaño más cercano al ancho que se pidió (en columnas de 12)
export function tamanoPorColumnas(cols: number): Size {
  if (cols < 4.5) return "P";
  if (cols < 7) return "M";
  if (cols < 10) return "G";
  return "C";
}
