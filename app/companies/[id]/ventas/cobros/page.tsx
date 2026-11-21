// Componente de servidor: lista de cobros.
import CobrosClient from "./cobros-client";

export default async function CobrosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CobrosClient companyId={id} />;
}
