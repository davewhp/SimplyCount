// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import ProductosClient from "./productos-client";

export default async function ProductosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductosClient companyId={id} />;
}
