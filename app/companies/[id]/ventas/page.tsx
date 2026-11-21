// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import VentasClient from "./ventas-client";

export default async function VentasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VentasClient companyId={id} />;
}
