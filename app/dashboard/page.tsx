"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Company = { id: string; name: string; nit: string; setup_completed: boolean };

export default function DashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [name, setName] = useState("");
  const [nit, setNit] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // RLS filtra solo las empresas a las que pertenece el usuario
  async function loadCompanies() {
    const supabase = createSupabaseBrowserClient();
    const { data, error: listError } = await supabase
      .from("companies")
      .select("id, name, nit, setup_completed")
      .order("name");
    if (listError) {
      setError(`No se pudieron cargar las empresas: ${listError.message}`);
      return;
    }
    setCompanies((data as Company[]) ?? []);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      // Si la cuenta tiene 2FA, la sesión debe estar verificada (aal2) para entrar
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        router.replace("/login");
        return;
      }
      setEmail(data.user.email ?? "");
      loadCompanies();
    });
  }, [router]);

  async function handleCreateCompany(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setLoading(true);

    const supabase = createSupabaseBrowserClient();

    // 1) Crea la empresa y te asigna como dueño (función create_company)
    const { data: companyId, error: createError } = await supabase.rpc("create_company", {
      p_name: name,
      p_nit: nit,
    });
    if (createError) {
      setLoading(false);
      setError(createError.message);
      return;
    }

    // 2) Carga el plan de cuentas PUC (función seed_company_puc)
    const { data: total, error: pucError } = await supabase.rpc("seed_company_puc", {
      p_company_id: companyId,
    });
    setLoading(false);
    if (pucError) {
      setError(`La empresa se creó, pero no se pudo cargar el PUC: ${pucError.message}`);
      return;
    }

    setStatus(`Empresa creada y ${total} cuentas cargadas. Ahora configura sus cuentas y saldos.`);
    setName("");
    setNit("");
    // Siguiente paso obligatorio: cuentas de tesorería y saldos a la fecha de corte
    router.push(`/companies/${companyId}/setup`);
  }


  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Mis empresas</h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => router.push("/security")} className="rounded border px-3 py-1">
            Seguridad
          </button>
          {/* El cierre se hace en el servidor (route handler), que borra las cookies de sesión */}
          <form action="/auth/signout" method="post">
            <button type="submit" className="rounded border px-3 py-1">
              Salir
            </button>
          </form>
        </div>
      </header>

      {email && <p className="text-sm text-gray-600">Sesión: {email}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Empresas</h2>
        {companies.length === 0 ? (
          <p className="text-gray-600">Aún no tienes empresas.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {companies.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded border px-3 py-2">
                <div>
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-sm text-gray-600">NIT {c.nit}</span>
                </div>
                <div className="flex items-center gap-2">
                  {!c.setup_completed && (
                    <Link
                      href={`/companies/${c.id}/setup`}
                      className="rounded bg-yellow-100 px-3 py-1 text-sm text-yellow-900"
                    >
                      Configurar
                    </Link>
                  )}
                  <Link href={`/companies/${c.id}/treasury`} className="rounded border px-3 py-1 text-sm">
                    Tesorería
                  </Link>
                  <Link href={`/companies/${c.id}/entries`} className="rounded border px-3 py-1 text-sm">
                    Asientos
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Crear empresa</h2>
        <form onSubmit={handleCreateCompany} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            Nombre de la empresa
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded border px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1">
            NIT
            <input
              required
              value={nit}
              onChange={(e) => setNit(e.target.value)}
              className="rounded border px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
          >
            {loading ? "Creando..." : "Crear empresa"}
          </button>
        </form>
        {status && <p className="text-green-700">{status}</p>}
        {error && <p className="text-red-700">{error}</p>}
      </section>
    </main>
  );
}
