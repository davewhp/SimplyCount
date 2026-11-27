// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import BitacoraClient from "./bitacora-client";

export default async function BitacoraPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BitacoraClient companyId={id} />;
}
