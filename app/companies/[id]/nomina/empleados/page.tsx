// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import EmpleadosClient from "./empleados-client";

export default async function EmpleadosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmpleadosClient companyId={id} />;
}
