// Componente de servidor: kardex de un producto.
import KardexClient from "./kardex-client";

export default async function KardexPage({ params }: { params: Promise<{ id: string; productId: string }> }) {
  const { id, productId } = await params;
  return <KardexClient companyId={id} productId={productId} />;
}
