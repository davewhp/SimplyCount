// Componente de servidor: Cuenta personal › Mi renta (¿debe declarar renta por el año?).
import RentaClient from "./renta-client";

export default async function RentaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RentaClient companyId={id} />;
}
