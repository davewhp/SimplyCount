// Componente de servidor: editar una factura de proveedor en borrador.
import CompraForm from "../../../compra-form";

export default async function EditarCompraPage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  return <CompraForm companyId={id} invoiceId={invoiceId} />;
}
