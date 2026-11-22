// Componente de servidor: asistente de facturación y nómina electrónica.
import FeClient from "./fe-client";

export default async function FacturacionElectronicaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FeClient companyId={id} />;
}
