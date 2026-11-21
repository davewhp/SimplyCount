// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import NominaClient from "./nomina-client";

export default async function NominaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NominaClient companyId={id} />;
}
