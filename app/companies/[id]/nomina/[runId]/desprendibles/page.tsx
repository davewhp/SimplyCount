// Componente de servidor: lee los ids de la URL y los pasa al componente de cliente.
import DesprendiblesClient from "./desprendibles-client";

export default async function DesprendiblesPage({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  return <DesprendiblesClient companyId={id} runId={runId} />;
}
