// Componente de servidor: cartera por edades.
import CarteraClient from "./cartera-client";

export default async function CarteraPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CarteraClient companyId={id} />;
}
