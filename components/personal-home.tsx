"use client";

// Inicio de la cuenta personal: cómo van los ingresos y las compras del año, si va camino a declarar
// renta, sus cuatro pasos y los valores del año (UVT y topes). Cada persona lo arma a su medida.
import Link from "next/link";
import { useMemo } from "react";
import { Icon } from "@/components/icons";
import { EventsCard, IndicatorsCard, PanelHeader, StatCard } from "@/components/panel";
import { InicioGrid } from "@/components/inicio/inicio-grid";
import { usePersonalizar } from "@/components/inicio/use-personalizar";
import { inicioDeSiempre, type Item } from "@/lib/inicio/tableros";
import { useInicioGuardado } from "@/lib/inicio/use-inicio";
import { money } from "@/lib/format";
import { todayBogota } from "@/lib/payroll/dates";
import { rentaCheck, rentaYear, yearTotals } from "@/lib/personal/renta";
import { usePersonal } from "@/lib/personal/use-personal";
import { valueOn } from "@/lib/tax/params";
import { useTaxTable } from "@/lib/tax/use-tax-table";

const PREDETERMINADO = inicioDeSiempre("personal");

export default function PersonalHome({ companyId, name, guardado }: { companyId: string; name: string; guardado?: unknown }) {
  const { items, setItems, flush, estado } = useInicioGuardado(companyId, "personal", guardado);
  const { editing, start, done } = usePersonalizar(flush);
  const today = todayBogota();
  const year = rentaYear(today);
  const { data, error } = usePersonal(companyId, year);
  const { table } = useTaxTable();
  const base = `/companies/${companyId}`;

  const totals = useMemo(() => (data ? yearTotals(data.incomes, data.invoices, year) : null), [data, year]);
  const result = useMemo(() => {
    if (!data || !totals || !table) return null;
    return rentaCheck(
      {
        year,
        ingresos: totals.ingresos,
        compras: totals.compras,
        patrimonio: data.inputs.patrimonio_bruto,
        consignaciones: data.inputs.consignaciones,
        tarjeta: data.inputs.consumos_tarjeta,
        ivaResponsible: data.profile.has_rut === false ? false : data.profile.iva_responsible,
      },
      table,
    );
  }, [data, totals, table, year]);

  const renta = !result ? "…" : !result.ok ? "Falta la UVT" : result.must ? "Debes declarar" : result.pending.length > 0 ? "Faltan datos" : "Por ahora no";
  const uvt = table ? valueOn(table, "uvt", `${year}-12-31`) : null;
  const topeIngresos = table ? valueOn(table, "renta_tope_ingresos_uvt", `${year}-12-31`) : null;
  const topePatrimonio = table ? valueOn(table, "renta_tope_patrimonio_uvt", `${year}-12-31`) : null;
  const pesos = (n: number | null) => (n === null || uvt === null ? "Por confirmar" : money(Math.round(n * uvt)));

  const p = data?.profile;
  const missingSupport = (data?.incomes ?? []).filter((i) => !i.has_support).length;
  const steps = data && totals
    ? [
        {
          key: "rut",
          when: "Paso 1",
          title: "Tu RUT",
          detail:
            p?.has_rut === null
              ? "Cuéntanos si tienes RUT y si eres responsable de IVA"
              : p?.has_rut === false
                ? "No tienes RUT"
                : p?.iva_responsible === null
                  ? "Tienes RUT · falta decir si eres responsable de IVA"
                  : `Tienes RUT · ${p?.iva_responsible ? "eres" : "no eres"} responsable de IVA`,
          href: `${base}/personal#rut`,
          tone: p?.has_rut === null || (p?.has_rut && p.iva_responsible === null) ? ("warn" as const) : undefined,
        },
        {
          key: "ingresos",
          when: "Paso 2",
          title: "Ingresos sin factura",
          detail:
            data.incomes.length === 0
              ? "Salario, arriendos, pensión… con el valor del año"
              : `${data.incomes.length} registrado(s) · ${money(totals.sinFactura)}${missingSupport ? ` · ${missingSupport} sin soporte` : ""}`,
          href: `${base}/personal#ingresos`,
          tone: missingSupport > 0 ? ("warn" as const) : undefined,
        },
        {
          key: "facturas",
          when: "Paso 3",
          title: "Facturas electrónicas",
          detail:
            totals.facturas === 0
              ? "Sube los XML o ZIP que te llegan al correo"
              : `${totals.facturas} de ${year}${totals.porRevisar ? ` · ${totals.porRevisar} por revisar` : ""}`,
          href: totals.porRevisar ? `${base}/personal/facturas?anio=${year}&ver=revisar` : `${base}/personal#facturas`,
          tone: totals.porRevisar > 0 ? ("warn" as const) : undefined,
        },
        {
          key: "renta",
          when: "Paso 4",
          title: "Mi renta",
          detail: !result ? "…" : !result.ok ? `Falta la UVT de ${year}` : result.must ? "Con lo que registraste, debes declarar" : renta === "Faltan datos" ? "Indica tu patrimonio, consignaciones y tarjeta" : "Por ahora no llegas a los topes",
          href: `${base}/renta`,
          action: "Ver",
        },
      ]
    : [];

  const tablero = (it: Item) => {
    switch (it.id) {
      case "p_ingresos":
        return (
          <StatCard
            as="section"
            item={{ label: `Ingresos de ${year}`, value: totals ? money(totals.ingresos) : "…", icon: "up", tone: "mint", hint: totals ? `${money(totals.facturado)} con factura` : undefined }}
          />
        );
      case "p_compras":
        return (
          <StatCard
            as="section"
            item={{ label: `Compras de ${year}`, value: totals ? money(totals.compras) : "…", icon: "down", tone: "coral", hint: totals ? `${totals.facturas} factura(s)` : undefined }}
          />
        );
      case "p_renta":
        return <StatCard as="section" item={{ label: `Renta ${year}`, value: renta, icon: "scale", tone: "lav", hint: "Mira el detalle en Mi renta" }} />;
      case "p_pasos":
        return <EventsCard title="Tus pasos" events={steps} empty="Cargando…" />;
      case "p_topes":
        return (
          <IndicatorsCard
            title="Valores del año"
            items={[
              { label: "UVT", sub: `Unidad de valor tributario · ${year}`, value: uvt === null ? (table ? "Por confirmar" : "…") : money(uvt) },
              { label: "Tope de ingresos", sub: `${topeIngresos?.toLocaleString("es-CO") ?? "—"} UVT · para declarar renta`, value: table ? pesos(topeIngresos) : "…" },
              { label: "Tope de patrimonio", sub: `${topePatrimonio?.toLocaleString("es-CO") ?? "—"} UVT · al 31 de diciembre`, value: table ? pesos(topePatrimonio) : "…" },
            ]}
          />
        );
      default:
        return null;
    }
  };

  return (
    <main className="sc-page sc-page-wide gap-6">
      <PanelHeader
        name={name}
        subtitle={`Así van tus cuentas de ${year}.`}
        actions={
          editing ? undefined : (
            <>
              <button type="button" id="sc-personalizar" className="sc-btn" onClick={start} disabled={!items}>
                <Icon name="grid" size={18} />
                Personalizar
              </button>
              <Link href={`${base}/personal#facturas`} className="sc-btn-primary">
                <Icon name="upload" size={18} /> Subir facturas
              </Link>
            </>
          )
        }
      />
      {error && (
        <p className="sc-alert" data-tone="warn">
          {error}
        </p>
      )}
      {items ? (
        <InicioGrid
          scope="personal"
          items={items}
          on={null}
          editing={editing}
          estado={estado}
          porDefecto={PREDETERMINADO}
          onChange={setItems}
          onDone={done}
          onEdit={start}
          render={tablero}
        />
      ) : (
        <p className="sc-tablero-msg">Cargando tu Inicio…</p>
      )}
    </main>
  );
}
