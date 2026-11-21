// Componente de servidor: edición de una factura en borrador.
import FacturaForm from "../../factura-form";

export default async function EditarFacturaPage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  return <FacturaForm companyId={id} invoiceId={invoiceId} />;
}
