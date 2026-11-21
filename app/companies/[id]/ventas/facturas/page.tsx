// Componente de servidor: lista de facturas de venta.
import FacturasClient from "./facturas-client";

export default async function FacturasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FacturasClient companyId={id} />;
}
