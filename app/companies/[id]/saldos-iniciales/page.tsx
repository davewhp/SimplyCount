// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import SaldosClient from "./saldos-client";

export default async function SaldosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SaldosClient companyId={id} />;
}
