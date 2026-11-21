// Componente de servidor: lee los ids de la URL (y el aviso opcional) y los pasa al cliente.
import FacturaClient from "./factura-client";

export default async function FacturaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; invoiceId: string }>;
  searchParams: Promise<{ aviso?: string }>;
}) {
  const { id, invoiceId } = await params;
  const { aviso } = await searchParams;
  return <FacturaClient companyId={id} invoiceId={invoiceId} notice={aviso ?? null} />;
}
