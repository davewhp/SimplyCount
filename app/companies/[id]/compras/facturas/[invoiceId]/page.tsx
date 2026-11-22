// Componente de servidor: detalle de una factura de proveedor (acepta ?aviso= con un mensaje).
import CompraClient from "./compra-client";

export default async function CompraPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; invoiceId: string }>;
  searchParams: Promise<{ aviso?: string }>;
}) {
  const { id, invoiceId } = await params;
  const { aviso } = await searchParams;
  return <CompraClient companyId={id} invoiceId={invoiceId} notice={aviso ?? null} />;
}
