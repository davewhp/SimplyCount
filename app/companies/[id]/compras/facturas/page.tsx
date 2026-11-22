// Componente de servidor: lista de facturas de proveedor.
import FacturasCompraClient from "./facturas-client";

export default async function FacturasCompraPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FacturasCompraClient companyId={id} />;
}
