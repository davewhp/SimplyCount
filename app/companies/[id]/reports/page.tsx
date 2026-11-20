// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import ReportsClient from "./reports-client";

export default async function ReportsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportsClient companyId={id} />;
}
