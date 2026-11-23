// Componente de servidor: rentabilidad por producto.
import ProductosClient from "./productos-client";

export default async function RentabilidadProductosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductosClient companyId={id} />;
}
