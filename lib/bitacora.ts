// Bitácora: cómo se lee cada línea y la leyenda que va dentro de cada descarga o impresión.
// Las líneas las escribe la base de datos (disparadores); las descargas e impresiones las registra la app
// con log_download antes de entregar el archivo, y el código que devuelve va dentro del archivo.

export type DownloadModule =
  | "ventas"
  | "compras"
  | "inventario"
  | "productos"
  | "tesoreria"
  | "nomina"
  | "terceros"
  | "contabilidad"
  | "conciliacion"
  | "impuestos"
  | "cierre"
  | "informes"
  | "rentabilidad"
  | "empresa"
  | "usuarios"
  | "facturacion"
  | "renta";

export type ActivityModule = DownloadModule | "acceso";

export type ActivityRow = {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  module: ActivityModule;
  action: string;
  entity: string | null;
  entity_id: string | null;
  label: string;
  detail: string | null;
  changes: { campo: string; antes: string; despues: string }[] | null;
  code: string | null;
  meta: Record<string, unknown> | null;
};

// Qué hizo, en pasado y en el orden en que se ofrece en el filtro
export const ACTION_LABEL: Record<string, string> = {
  crear: "Creó",
  editar: "Editó",
  borrar: "Borró",
  contabilizar: "Contabilizó",
  anular: "Anuló",
  cobrar: "Cobró",
  pagar: "Pagó",
  castigar: "Castigó",
  reversar: "Reversó",
  calcular: "Calculó",
  ajustar: "Ajustó",
  conciliar: "Concilió",
  cerrar: "Cerró",
  reabrir: "Reabrió",
  configurar: "Configuró",
  invitar: "Invitó",
  cancelar: "Canceló",
  unirse: "Se unió",
  permisos: "Cambió permisos",
  quitar: "Quitó",
  salir: "Salió",
  entrar: "Entró",
  descargar: "Descargó",
  imprimir: "Imprimió",
};

// Contabilizar se marca fuerte; lo que deshace (anular, borrar…) va en ámbar; las descargas, con borde
export function actionTone(action: string): "solid" | "warn" | "outline" | "soft" {
  if (action === "contabilizar") return "solid";
  if (["anular", "borrar", "castigar", "quitar", "cancelar", "reabrir", "reversar"].includes(action)) return "warn";
  if (action === "descargar" || action === "imprimir") return "outline";
  return "soft";
}

export const MODULE_LABEL: Record<ActivityModule, string> = {
  acceso: "Acceso",
  ventas: "Ventas",
  compras: "Compras",
  inventario: "Inventario",
  productos: "Productos",
  tesoreria: "Tesorería",
  nomina: "Nómina",
  terceros: "Terceros",
  contabilidad: "Contabilidad",
  conciliacion: "Conciliación",
  impuestos: "Impuestos",
  cierre: "Cierre de mes",
  informes: "Informes",
  rentabilidad: "Rentabilidad",
  empresa: "Empresa",
  usuarios: "Usuarios",
  facturacion: "Facturación electrónica",
  renta: "Mi renta",
};

export const ROLE_LABEL: Record<string, string> = { owner: "Dueño", accountant: "Contador", viewer: "Consulta" };

// El menú muestra «Nuevo» al lado de Bitácora hasta que la persona la abre
export const LOG_SEEN_KEY = "sc-bitacora-vista";
export const MENU_EVENT = "sc-menu";

// Códigos que van en los archivos: D- para descargas, P- para impresiones
export function newCode(prefix: "D" | "P"): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export const isCode = (s: string) => /^[DP]-[0-9A-F]{6}$/.test(s.trim().toUpperCase());

// Fechas y horas siempre en hora de Colombia
const TZ = "America/Bogota";
const tidy = (s: string) => s.replace(/[  ]/g, " ");
const timeFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const longFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const weekdayFmt = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", weekday: "long" });

/** «4:41 p. m.» */
export const timeOf = (at: string | Date) => tidy(timeFmt.format(new Date(at)));
/** «26 de noviembre de 2026» */
export const longDateOf = (at: string | Date) => tidy(longFmt.format(new Date(at)));
/** «26/11/2026» */
export const shortDateOf = (at: string | Date) => tidy(shortFmt.format(new Date(at)));
/** «2026-11-26»: el día en Colombia */
export const dayKeyOf = (at: string | Date) => new Date(at).toLocaleDateString("en-CA", { timeZone: TZ });
/** «Jueves 26 de noviembre de 2026» a partir de «2026-11-26» */
export function dayTitle(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  const wd = tidy(weekdayFmt.format(d));
  const [y, m, day] = key.split("-").map(Number);
  const month = tidy(new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", month: "long" }).format(new Date(Date.UTC(y, m - 1, day))));
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${day} de ${month} de ${y}`;
}

// Quién y cuándo, como queda escrito en el archivo
export type Stamp = { code: string; at: string; name: string | null; email: string | null };

const who = (s: Pick<Stamp, "name" | "email">) => s.name?.trim() || s.email || "un usuario";

/** Arriba del Excel: «Descargado por Dave Blanco (dave@correo.com) el 26 de noviembre de 2026 a las 4:41 p. m. · Código D-7F3A2C» */
export const legendTop = (s: Stamp) =>
  `Descargado por ${who(s)}${s.name?.trim() && s.email ? ` (${s.email})` : ""} el ${longDateOf(s.at)} a las ${timeOf(s.at)} · Código ${s.code}`;
/** Al final del Excel: «Descargado por Dave Blanco el 26/11/2026 4:41 p. m. · Código D-7F3A2C · SimplyCount» */
export const legendBottom = (s: Stamp) => `Descargado por ${who(s)} el ${shortDateOf(s.at)} ${timeOf(s.at)} · Código ${s.code} · SimplyCount`;
/** Pie de lo impreso: «Impreso desde SimplyCount por Luis Pérez el 26/11/2026 a las 3:59 p. m. · Código P-91B0E4» */
export const legendPrint = (s: Stamp) => `Impreso desde SimplyCount por ${who(s)} el ${shortDateOf(s.at)} a las ${timeOf(s.at)} · Código ${s.code}`;

/** Nombre de archivo: qué es, de qué empresa y de qué día. «balance-de-prueba-andina-servicios-digitales-2026-11-26.xlsx» */
export function downloadName(what: string, company: string, day: string, ext: string): string {
  const slug = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " y ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const firm = company
    .replace(/\b(s\.?\s?a\.?\s?s\.?|s\.?\s?a\.?|ltda\.?|e\.?\s?u\.?|s\.?\s?en\s?c\.?)\s*$/i, "")
    .trim();
  return `${[slug(what), slug(firm).slice(0, 40).replace(/-+$/, ""), day].filter(Boolean).join("-")}.${ext}`;
}
