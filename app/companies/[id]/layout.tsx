// Layout de la empresa. Cache Components exige que el acceso a params quede dentro de
// Suspense, así que la lectura del id se hace en un componente hijo envuelto en Suspense.
import { Suspense } from "react";
import Shell from "@/components/shell";

async function CompanyShell({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Shell companyId={id}>{children}</Shell>;
}

export default function CompanyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <CompanyShell params={params}>{children}</CompanyShell>
    </Suspense>
  );
}
