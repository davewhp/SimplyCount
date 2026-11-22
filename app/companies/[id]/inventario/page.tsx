// Componente de servidor: existencias del inventario.
import InventarioClient from "./inventario-client";

export default async function InventarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InventarioClient companyId={id} />;
}
