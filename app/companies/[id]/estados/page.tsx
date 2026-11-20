// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import EstadosClient from "./estados-client";

export default async function EstadosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EstadosClient companyId={id} />;
}
