// Componente de servidor: lee el id de la URL y lo pasa al componente de cliente.
import EntriesClient from "./entries-client";

export default async function EntriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EntriesClient companyId={id} />;
}
