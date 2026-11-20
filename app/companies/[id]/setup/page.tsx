// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import SetupClient from "./setup-client";

export default async function SetupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SetupClient companyId={id} />;
}
