// Componente de servidor: rentabilidad por cliente.
import ClientesClient from "./clientes-client";

export default async function RentabilidadClientesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClientesClient companyId={id} />;
}
