// Componente de servidor: nueva factura de proveedor.
import CompraForm from "../../compra-form";

export default async function NuevaCompraPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompraForm companyId={id} invoiceId={null} />;
}
