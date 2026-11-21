// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import TercerosClient from "./terceros-client";

export default async function TercerosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TercerosClient companyId={id} />;
}
