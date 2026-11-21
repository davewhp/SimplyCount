// Componente de servidor: lee el id de la URL y lo pasa al formulario de factura.
import FacturaForm from "../factura-form";

export default async function NuevaFacturaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FacturaForm companyId={id} invoiceId={null} />;
}
