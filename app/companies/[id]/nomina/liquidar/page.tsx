// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import LiquidarClient from "./liquidar-client";

export default async function LiquidarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LiquidarClient companyId={id} runId={null} />;
}
