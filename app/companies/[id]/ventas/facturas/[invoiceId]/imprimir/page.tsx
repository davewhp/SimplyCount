// Componente de servidor: versión para imprimir o guardar en PDF.
import ImprimirClient from "./imprimir-client";

export default async function ImprimirFacturaPage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  return <ImprimirClient companyId={id} invoiceId={invoiceId} />;
}
