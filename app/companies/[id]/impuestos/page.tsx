// Componente de servidor: impuestos (IVA, retención en la fuente y reteICA).
import ImpuestosClient from "./impuestos-client";

export default async function ImpuestosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImpuestosClient companyId={id} />;
}
