"use client";

// Botones de descarga e impresión que dejan rastro: registran en la bitácora antes de entregar el archivo y
// ponen la leyenda (quién, cuándo y el código) dentro de lo que sale.
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Icon } from "@/components/icons";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { legendPrint, newCode, type DownloadModule, type Stamp } from "@/lib/bitacora";
import { exportExcel, logDownload, type ExcelSpec } from "@/lib/descargas";

export function ExportButton({
  companyId,
  build,
  disabled,
  small,
  label = "Exportar a Excel",
}: {
  companyId: string;
  /** Arma el libro en el momento de descargar (con los filtros que estén puestos); puede traer datos antes */
  build: () => ExcelSpec | null | Promise<ExcelSpec | null>;
  disabled?: boolean;
  small?: boolean;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const spec = await build();
      const res = spec ? await exportExcel(companyId, spec) : {};
      if (res.error) setError(res.error);
    } catch {
      setError("No se pudo preparar el archivo. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={small ? "sc-btn sc-btn-sm" : "sc-btn"} onClick={run} disabled={disabled || busy}>
        <Icon name="down" size={small ? 16 : 18} />
        {busy ? "Preparando…" : label}
      </button>
      {error && (
        <span role="alert" className="sc-dl-error">
          {error}
        </span>
      )}
    </>
  );
}

// Chrome y Edge ponen el pie en cada página con el número de página; los demás navegadores lo ponen al final.
const pagedFooter = () => typeof navigator !== "undefined" && /Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
const cssText = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");

function PrintLegend({ text }: { text: string }) {
  const paged = pagedFooter();
  return (
    <>
      {paged && (
        <style>{`@media print { @page { margin: 12mm 11mm 16mm; @bottom-center { content: "${cssText(text)} · Página " counter(page) " de " counter(pages); font-family: Inter, Arial, sans-serif; font-size: 7.5pt; color: #7a5200; } } }`}</style>
      )}
      {createPortal(
        <p className="sc-print-legend" data-paged={paged ? "true" : "false"}>
          {text}
        </p>,
        document.body,
      )}
    </>
  );
}

/**
 * Imprimir o guardar en PDF con la leyenda en el pie. También cubre Ctrl+P: si se imprime sin el botón, la
 * leyenda sale igual y la impresión queda en la bitácora.
 */
export function PrintButton({
  companyId,
  module,
  title,
  detail,
  className = "sc-btn",
  disabled,
  children,
}: {
  companyId: string;
  module: DownloadModule;
  /** Qué se imprime: «Factura FE 1083», «Estados financieros» */
  title: string;
  detail?: string | null;
  className?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const [stamp, setStamp] = useState<Stamp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const viaButton = useRef(false);
  const me = useRef<{ name: string | null; email: string | null }>({ name: null, email: null });

  useEffect(() => {
    let active = true;
    createSupabaseBrowserClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!active || !data.user) return;
        const name = typeof data.user.user_metadata?.full_name === "string" ? data.user.user_metadata.full_name : null;
        me.current = { name, email: data.user.email ?? null };
      });
    return () => {
      active = false;
    };
  }, []);

  // Ctrl+P o el menú del navegador: la leyenda se pone al instante y el registro sale detrás
  useEffect(() => {
    const before = () => {
      if (viaButton.current) return;
      const s: Stamp = { code: newCode("P"), at: new Date().toISOString(), ...me.current };
      flushSync(() => setStamp(s));
      void logDownload(companyId, { kind: "imprimir", module, title, detail: detail ?? null, code: s.code, meta: { desde: "atajo del navegador" } });
    };
    const after = () => {
      viaButton.current = false;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [companyId, module, title, detail]);

  async function print() {
    setBusy(true);
    setError(null);
    const res = await logDownload(companyId, { kind: "imprimir", module, title, detail: detail ?? null });
    setBusy(false);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    viaButton.current = true;
    flushSync(() => setStamp(res.stamp));
    window.print();
  }

  return (
    <>
      <button type="button" className={className} onClick={print} disabled={disabled || busy}>
        {busy ? "Preparando…" : children}
      </button>
      {error && (
        <span role="alert" className="sc-dl-error">
          {error}
        </span>
      )}
      {stamp && <PrintLegend text={legendPrint(stamp)} />}
    </>
  );
}
