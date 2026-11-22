// Componente de servidor: pagos a proveedores.
import PagosClient from "./pagos-client";

export default async function PagosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PagosClient companyId={id} />;
}
