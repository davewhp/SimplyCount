// Descargas con leyenda: antes de entregar un archivo se registra en la bitácora (log_download) y el código que
// queda allá va dentro del archivo, con quién lo descargó y cuándo.
import { createSupabaseBrowserClient } from "./supabase";
import { downloadName, legendBottom, legendTop, newCode, type DownloadModule, type Stamp } from "./bitacora";
import { downloadXlsx, type Cell, type Sheet } from "./xlsx";

const LOG_ERROR = "No se pudo registrar la descarga en la bitácora. Revisa tu conexión e intenta de nuevo.";

export type DownloadLog = {
  kind: "descargar" | "imprimir";
  module: DownloadModule;
  /** Qué se descargó: «Balance de prueba en Excel», «Factura FE 1083» */
  title: string;
  /** Con qué filtros o de qué periodo: «1 ene – 30 nov 2026» */
  detail?: string | null;
  meta?: Record<string, unknown>;
  /** Código ya impreso (Ctrl+P): se registra ese y no se cambia */
  code?: string;
};

export async function logDownload(companyId: string, d: DownloadLog): Promise<{ stamp: Stamp } | { error: string }> {
  const supabase = createSupabaseBrowserClient();
  const tries = d.code ? 1 : 3;
  for (let i = 0; i < tries; i++) {
    const code = d.code ?? newCode(d.kind === "imprimir" ? "P" : "D");
    const { data, error } = await supabase.rpc("log_download", {
      p_company_id: companyId,
      p_kind: d.kind,
      p_module: d.module,
      p_title: d.title,
      p_detail: d.detail ?? null,
      p_code: code,
      p_meta: d.meta ?? null,
    });
    if (!error && data) {
      const r = data as { code: string; at: string; name: string | null; email: string | null };
      return { stamp: { code: r.code, at: r.at, name: r.name, email: r.email } };
    }
    // Código repetido (muy raro): se intenta con otro
    if (error?.code !== "23505") break;
  }
  return { error: LOG_ERROR };
}

// Nombre y NIT de la empresa para el encabezado de cada hoja
const companies = new Map<string, Promise<{ name: string; nit: string | null }>>();
function companyOf(companyId: string) {
  let p = companies.get(companyId);
  if (!p) {
    p = (async () => {
      const { data } = await createSupabaseBrowserClient().from("companies").select("name, nit").eq("id", companyId).maybeSingle();
      return { name: (data?.name as string | undefined) ?? "Empresa", nit: (data?.nit as string | null | undefined) ?? null };
    })();
    companies.set(companyId, p);
    p.catch(() => companies.delete(companyId));
  }
  return p;
}

export type ExcelSheet = {
  name: string;
  /** Segunda línea del encabezado de esta hoja; si falta, el título y el rango del libro */
  title?: string;
  /** La tabla: la primera fila son los títulos de las columnas */
  rows: Cell[][];
  /** Filas de la tabla en negrilla (totales, grupos), contadas desde los títulos (0) */
  bold?: number[];
};

export type ExcelSpec = {
  module: DownloadModule;
  /** «Balance de prueba» */
  title: string;
  /** «del 1 de enero al 30 de noviembre de 2026» */
  range?: string | null;
  /** Qué es, para el nombre del archivo (por defecto el título) */
  file?: string;
  sheets: ExcelSheet[];
  meta?: Record<string, unknown>;
};

const HEADER = 4; // empresa, título, leyenda y una fila en blanco

/** Las hojas con el encabezado de la empresa, la leyenda arriba y abajo, y los títulos de columna fijos. */
export function sheetsWithLegend(spec: ExcelSpec, company: { name: string; nit: string | null }, stamp: Stamp): Sheet[] {
  const firm = company.nit ? `${company.name} · NIT ${company.nit}` : company.name;
  return spec.sheets.map((sh) => {
    const span = Math.max(1, ...sh.rows.map((r) => r.length));
    const rows: Cell[][] = [
      [firm],
      [sh.title ?? (spec.range ? `${spec.title} · ${spec.range}` : spec.title)],
      [legendTop(stamp)],
      [],
      ...sh.rows,
      [],
      [legendBottom(stamp)],
    ];
    const widths = Array.from({ length: span }, (_, c) =>
      Math.min(60, Math.max(10, ...sh.rows.map((r) => String(r[c] ?? "").length + 2))),
    );
    return {
      name: sh.name,
      rows,
      widths,
      span,
      boldRows: [0, ...(sh.bold ?? []).filter((i) => i > 0).map((i) => i + HEADER)],
      headRows: [HEADER],
      legendRows: [2, rows.length - 1],
      freeze: HEADER + 1,
    };
  });
}

/** Registra la descarga y entrega el Excel con la leyenda. Si no se puede registrar, no se descarga. */
export async function exportExcel(companyId: string, spec: ExcelSpec): Promise<{ error?: string }> {
  const company = await companyOf(companyId).catch(() => ({ name: "Empresa", nit: null }));
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const file = downloadName(spec.file ?? spec.title, company.name, day, "xlsx");
  const logged = await logDownload(companyId, {
    kind: "descargar",
    module: spec.module,
    title: `${spec.title} en Excel`,
    detail: spec.range ?? null,
    meta: { archivo: file, hojas: spec.sheets.map((s) => s.name), ...spec.meta },
  });
  if ("error" in logged) return { error: logged.error };
  downloadXlsx(file, sheetsWithLegend(spec, company, logged.stamp));
  return {};
}

/** Archivos con formato fijo (banco, DIAN): sin leyenda adentro, pero registrados con su código. */
export async function downloadPlainFile(
  companyId: string,
  d: { module: DownloadModule; title: string; detail?: string | null; meta?: Record<string, unknown> },
  file: { name: string; content: string; type: string },
): Promise<{ error?: string; code?: string }> {
  const logged = await logDownload(companyId, {
    kind: "descargar",
    module: d.module,
    title: d.title,
    detail: d.detail ?? null,
    meta: { archivo: file.name, ...d.meta },
  });
  if ("error" in logged) return { error: logged.error };
  const blob = new Blob([file.content], { type: file.type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { code: logged.stamp.code };
}
