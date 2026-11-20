"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

export default function DashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [nit, setNit] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        router.replace("/login");
      } else {
        setEmail(data.user.email ?? "");
      }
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

    setStatus(`Empresa creada y ${total} cuentas cargadas.`);
    setName("");
    setNit("");
  }

  async function handleSignOut() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Mis empresas</h1>
        <button type="button" onClick={handleSignOut} className="rounded border px-3 py-1">
          Salir
        </button>
      </header>

      {email && <p className="text-sm text-gray-600">Sesión: {email}</p>}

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
