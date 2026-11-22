// Componente de servidor: inicio de Compras y gastos.
import ComprasClient from "./compras-client";

export default async function ComprasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ComprasClient companyId={id} />;
}
