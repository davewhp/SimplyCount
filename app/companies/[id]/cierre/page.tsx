// Componente de servidor: cierre de mes.
import CierreClient from "./cierre-client";

export default async function CierrePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CierreClient companyId={id} />;
}
