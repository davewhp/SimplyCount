// Editar una liquidación en borrador: reutiliza la pantalla de liquidar.
import LiquidarClient from "../../liquidar/liquidar-client";

export default async function EditarLiquidacionPage({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  return <LiquidarClient companyId={id} runId={runId} />;
}
