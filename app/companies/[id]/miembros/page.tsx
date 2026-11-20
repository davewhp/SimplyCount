// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import MiembrosClient from "./miembros-client";

export default async function MiembrosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MiembrosClient companyId={id} />;
}
