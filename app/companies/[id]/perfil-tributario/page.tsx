// Componente de servidor: perfil tributario de la empresa (comienzo de la configuración inicial).
import PerfilClient from "./perfil-client";

export default async function PerfilTributarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PerfilClient companyId={id} />;
}
