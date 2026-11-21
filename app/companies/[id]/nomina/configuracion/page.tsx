// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import ConfiguracionClient from "./configuracion-client";

export default async function ConfiguracionNominaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConfiguracionClient companyId={id} />;
}
