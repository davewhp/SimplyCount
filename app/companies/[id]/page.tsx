// Inicio de la empresa: componente de servidor que lee el id y lo pasa al panel.
import InicioClient from "./inicio-client";

export default async function CompanyHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InicioClient companyId={id} />;
}
