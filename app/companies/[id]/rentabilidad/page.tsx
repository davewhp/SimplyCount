// Componente de servidor: rentabilidad de la empresa (resumen).
import RentabilidadClient from "./rentabilidad-client";

export default async function RentabilidadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RentabilidadClient companyId={id} />;
}
