// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import ConciliacionClient from "./conciliacion-client";

export default async function ConciliacionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConciliacionClient companyId={id} />;
}
