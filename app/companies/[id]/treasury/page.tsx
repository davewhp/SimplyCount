// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import TreasuryClient from "./treasury-client";

export default async function TreasuryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TreasuryClient companyId={id} />;
}
