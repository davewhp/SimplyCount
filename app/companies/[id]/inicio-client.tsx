"use client";

// Inicio de la empresa: los tableros que cada persona escoge, en su orden y de su tamaño (Inicio a tu medida).
// Sin nada guardado se ve el Inicio de siempre. La cuenta personal tiene su propio Inicio.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { money } from "@/lib/format";
import { paramsFor } from "@/lib/payroll/params";
import { todayBogota } from "@/lib/payroll/dates";
import { useTaxTable } from "@/lib/tax/use-tax-table";
import { activeModules } from "@/lib/modules";
import { EMPRESA_COLUMNS, FUENTES, useDatosInicio, type Ctx, type Empresa } from "@/lib/inicio/datos";
import { cambiar, disponible, inicioDeSiempre, tablero } from "@/lib/inicio/tableros";
import { useInicioGuardado } from "@/lib/inicio/use-inicio";
import { TaxNotice } from "@/components/tax-notice";
import { Icon } from "@/components/icons";
import { PanelHeader } from "@/components/panel";
import PersonalHome from "@/components/personal-home";
import { InicioGrid } from "@/components/inicio/inicio-grid";
import { TableroEmpresa } from "@/components/inicio/tableros-empresa";
import { usePersonalizar } from "@/components/inicio/use-personalizar";

export default function InicioClient({ companyId }: { companyId: string }) {
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  // El Inicio que la persona guardó (null: el de siempre), leído junto con la empresa
  const [guardado, setGuardado] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const sb = createSupabaseBrowserClient();
    Promise.all([
      sb.from("companies").select(EMPRESA_COLUMNS).eq("id", companyId).single(),
      sb.from("home_layouts").select("layout").eq("company_id", companyId).maybeSingle(),
    ]).then(([comp, layout]) => {
      if (!active) return;
      if (comp.error) {
        setError(comp.error.message);
        return;
      }
      setGuardado(layout.error ? null : ((layout.data as { layout?: unknown } | null)?.layout ?? null));
      setEmpresa(comp.data as unknown as Empresa);
    });
    return () => {
      active = false;
    };
  }, [companyId]);

  if (error) {
    return (
      <main className="sc-page sc-page-wide gap-6">
        <p className="text-red-700">{error}</p>
      </main>
    );
  }
  if (!empresa) return <main className="sc-page sc-page-wide gap-6" aria-busy="true" />;
  if (empresa.purpose === "personal") return <PersonalHome companyId={companyId} name={empresa.name} guardado={guardado} />;
  return <InicioEmpresa companyId={companyId} empresa={empresa} guardado={guardado} />;
}

const PREDETERMINADO = inicioDeSiempre("empresa");

function InicioEmpresa({ companyId, empresa, guardado }: { companyId: string; empresa: Empresa; guardado: unknown }) {
  const today = todayBogota();
  const on = useMemo(() => activeModules(empresa.modules), [empresa]);
  const ctx = useMemo<Ctx>(() => ({ companyId, today, base: `/companies/${companyId}`, empresa, on }), [companyId, today, empresa, on]);
  const { items, setItems, flush, estado } = useInicioGuardado(companyId, "empresa", guardado);
  const { editing, start, done } = usePersonalizar(flush);

  // Solo se piden los datos de los tableros a la vista (y los de uno recién agregado)
  const fuentes = (items ?? []).filter((i) => disponible(tablero(i.id), on)).flatMap((i) => FUENTES[i.id] ?? []);
  const { datos, errores } = useDatosInicio(items ? ctx : null, fuentes);

  const { table: taxTable } = useTaxTable();
  const p = taxTable ? paramsFor(today, taxTable) : null;
  const year = today.slice(0, 4);
  // Valor del año, «Por confirmar» si aún no está aprobado, «…» mientras carga
  const yearValue = (key: "smmlv" | "aux_transporte" | "uvt", v: number) => (!p ? "…" : p.missing.includes(key) ? "Por confirmar" : money(v));
  const indicadores = [
    { label: "Salario mínimo", sub: year, value: yearValue("smmlv", p?.smmlv ?? 0) },
    { label: "Auxilio de transporte", sub: year, value: yearValue("aux_transporte", p?.auxTransporte ?? 0) },
    { label: "UVT", sub: `Unidad de valor tributario · ${year}`, value: yearValue("uvt", p?.uvt ?? 0) },
  ];

  return (
    <main className="sc-page sc-page-wide gap-6">
      <PanelHeader
        name={empresa.name}
        subtitle="Aquí ves el resumen de tu empresa, sus reportes y accesos rápidos."
        actions={
          editing ? undefined : (
            <>
              <button type="button" id="sc-personalizar" className="sc-btn" onClick={start} disabled={!items}>
                <Icon name="grid" size={18} />
                Personalizar
              </button>
              {on.has("tesoreria") && (
                <Link href={`/companies/${companyId}/treasury`} className="sc-btn-primary">
                  <Icon name="plus" size={18} />
                  Registrar movimiento
                </Link>
              )}
            </>
          )
        }
      />

      <TaxNotice table={taxTable} today={today} />

      {items ? (
        <InicioGrid
          scope="empresa"
          items={items}
          on={on}
          editing={editing}
          estado={estado}
          porDefecto={PREDETERMINADO}
          onChange={setItems}
          onDone={done}
          onEdit={start}
          render={(it) => (
            <TableroEmpresa
              item={it}
              ctx={ctx}
              datos={datos}
              errores={errores}
              indicadores={indicadores}
              onMeses={(m) => setItems(cambiar(items, it.id, { meses: m }))}
            />
          )}
        />
      ) : (
        <p className="sc-tablero-msg">Cargando tu Inicio…</p>
      )}
    </main>
  );
}
