// Componente de servidor: Empresa › Tu panel (los módulos que usa la empresa).
import PanelClient from "./panel-client";

export default async function PanelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PanelClient companyId={id} />;
}
