// Componente de servidor: formulario de cobro; acepta ?cliente= y ?factura= para llegar preseleccionado.
import CobroForm from "../cobro-form";

export default async function NuevoCobroPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cliente?: string; factura?: string }>;
}) {
  const { id } = await params;
  const { cliente, factura } = await searchParams;
  return <CobroForm companyId={id} initialCustomer={cliente ?? null} initialInvoice={factura ?? null} />;
}
