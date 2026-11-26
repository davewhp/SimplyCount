// Componente de servidor: Cuenta personal › todas las facturas electrónicas de un año (acepta ?anio= y ?ver=).
import FacturasPersonalesClient from "./facturas-client";

export default async function FacturasPersonalesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ anio?: string; ver?: string }>;
}) {
  const { id } = await params;
  const { anio, ver } = await searchParams;
  const year = Number(anio);
  return <FacturasPersonalesClient companyId={id} initialYear={Number.isInteger(year) && year > 2000 ? year : null} initialFilter={ver ?? null} />;
}
