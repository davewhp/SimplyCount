// Componente de servidor: lee los ids de la URL y los pasa al componente de cliente.
import RunClient from "./run-client";

export default async function LiquidacionPage({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  return <RunClient companyId={id} runId={runId} />;
}
