// Componente de servidor: registrar un pago a proveedor; acepta ?proveedor= y ?factura=.
import PagoForm from "../pago-form";

export default async function NuevoPagoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ proveedor?: string; factura?: string }>;
}) {
  const { id } = await params;
  const { proveedor, factura } = await searchParams;
  return <PagoForm companyId={id} initialSupplier={proveedor ?? null} initialInvoice={factura ?? null} />;
}
