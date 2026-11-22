// Componente de servidor: inventario inicial de los productos.
import InicialForm from "./inicial-form";

export default async function InicialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InicialForm companyId={id} />;
}
