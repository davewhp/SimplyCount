// Componente de servidor: deterioro de cartera (cálculo por edades o factura por factura).
import DeterioroClient from "./deterioro-client";

export default async function DeterioroPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DeterioroClient companyId={id} />;
}
