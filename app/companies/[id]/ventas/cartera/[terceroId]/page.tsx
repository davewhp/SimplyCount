// Componente de servidor: estado de cuenta de un cliente (para imprimir o guardar en PDF).
import EstadoCuentaClient from "./estado-cuenta-client";

export default async function EstadoCuentaPage({ params }: { params: Promise<{ id: string; terceroId: string }> }) {
  const { id, terceroId } = await params;
  return <EstadoCuentaClient companyId={id} terceroId={terceroId} />;
}
