// Componente de servidor: Cuenta personal › Tus ingresos y facturas.
import PersonalClient from "./personal-client";

export default async function PersonalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PersonalClient companyId={id} />;
}
