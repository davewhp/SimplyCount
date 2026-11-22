// Componente de servidor: ajuste del inventario por conteo físico (acepta ?producto=).
import AjusteForm from "./ajuste-form";

export default async function AjustePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ producto?: string }> }) {
  const { id } = await params;
  const { producto } = await searchParams;
  return <AjusteForm companyId={id} initialProduct={producto ?? null} />;
}
