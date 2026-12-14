"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { PLAN, PRECIOS_URL } from "@/lib/planes";
import EmptyState from "@/components/empty-state";
import CompanyProfitability from "@/components/company-profitability";

type Company = { id: string; name: string; nit: string; setup_completed: boolean; tax_profile_completed_at: string | null; purpose: string | null };

export default function DashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [name, setName] = useState("");
  const [nit, setNit] = useState("");
  const [purpose, setPurpose] = useState<"personal" | "negocio" | "">("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [quota, setQuota] = useState<{ allowed: number; used: number } | null>(null);
  // Solo para administradores de SimplyCount: cambios tributarios por revisar
  const [admin, setAdmin] = useState<{ alerts: number } | null>(null);

  // RLS filtra solo las empresas a las que pertenece el usuario
  async function loadCompanies() {
    const supabase = createSupabaseBrowserClient();
    // Activa las invitaciones pendientes de este correo antes de listar empresas
    await supabase.rpc("accept_my_invitations");
    const { data, error: listError } = await supabase
      .from("companies")
      .select("id, name, nit, setup_completed, tax_profile_completed_at, purpose")
      .order("name");
    if (listError) {
      setError(`No se pudieron cargar las empresas: ${listError.message}`);
      return;
    }
    setCompanies((data as Company[]) ?? []);

    const { data: q } = await supabase.rpc("my_company_quota");
    if (q) setQuota(q as { allowed: number; used: number });

    const { data: isAdmin } = await supabase.rpc("is_platform_admin");
    if (isAdmin) {
      const { count } = await supabase.from("tax_change_alerts").select("id", { count: "exact", head: true }).eq("status", "nuevo");
      setAdmin({ alerts: count ?? 0 });
    }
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

    // 2) Guarda para qué se usará la cuenta (define los pasos del asistente)
    const { error: purposeError } = await supabase.rpc("set_company_purpose", {
      p_company_id: companyId,
      p_purpose: purpose,
    });
    if (purposeError) {
      setLoading(false);
      setError(`La empresa se creó, pero no se guardó el propósito: ${purposeError.message}`);
      return;
    }

    // 3) Carga el plan de cuentas PUC (función seed_company_puc)
    const { data: total, error: pucError } = await supabase.rpc("seed_company_puc", {
      p_company_id: companyId,
    });
    setLoading(false);
    if (pucError) {
      setError(`La empresa se creó, pero no se pudo cargar el PUC: ${pucError.message}`);
      return;
    }

    const personal = purpose === "personal";
    setStatus(personal ? "Cuenta personal creada. Empieza por tu RUT y tus ingresos." : `Empresa creada y ${total} cuentas cargadas. Ahora configura sus cuentas y saldos.`);
    setName("");
    setNit("");
    setPurpose("");
    // La cuenta personal empieza por sus ingresos y facturas. La empresa, por el perfil tributario
    // (qué impuestos declara y cuándo vencen) y después las cuentas y saldos de arranque.
    router.push(`/companies/${companyId}/${personal ? "personal" : "perfil-tributario"}`);
  }


  return (
    <main className="sc-page sc-page-wide gap-6">
      <header className="sc-hero">
        <h1>Mis empresas</h1>
        {email && <p>Sesión: {email}</p>}
      </header>

      {quota && (
        <section className="sc-card flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            Empresas en uso: <strong>{quota.used}</strong> de <strong>{quota.allowed}</strong> permitidas en tu cuenta.
          </p>
          {quota.allowed < PLAN.maxCompanies && (
            <p className="text-sm text-gray-700">
              ¿Llevas varias empresas? Con el plan Contador tienes hasta {PLAN.maxCompanies} en una cuenta.{" "}
              <a href={PRECIOS_URL} className="font-semibold underline">
                Ver planes
              </a>
            </p>
          )}
        </section>
      )}

      {admin && (
        <section className="sc-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg">Administración de SimplyCount</h2>
            <p className="text-sm text-gray-600">
              {admin.alerts > 0 ? `${admin.alerts} cambio(s) tributario(s) por revisar.` : "Sin cambios tributarios por revisar."}
            </p>
          </div>
          <Link href="/admin/parametros" className="sc-btn-primary text-sm">
            Parámetros tributarios
          </Link>
        </section>
      )}

      <CompanyProfitability companies={companies.filter((c) => c.purpose !== "personal")} />

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Empresas</h2>
        {companies.length === 0 ? (
          <EmptyState title="Aún no tienes empresas">
            Crea la primera con su nombre y NIT. Después configuras sus cuentas y saldos iniciales.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {companies.map((c) => (
              <li key={c.id} className="sc-card flex items-center justify-between">
                <div>
                  <Link href={`/companies/${c.id}`} className="font-medium underline-offset-4 hover:underline">
                    {c.name}
                  </Link>
                  <span className="ml-2 text-sm text-gray-600">
                    {c.purpose === "personal" ? `Cuenta personal · ${c.nit}` : `NIT ${c.nit}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {c.purpose !== "personal" && (!c.setup_completed || !c.tax_profile_completed_at) && (
                    <Link
                      href={`/companies/${c.id}/${c.tax_profile_completed_at ? "setup" : "perfil-tributario"}`}
                      className="sc-btn-warn text-sm"
                    >
                      Configurar
                    </Link>
                  )}
                  <Link href={`/companies/${c.id}`} className="sc-btn-primary text-sm">
                    Abrir
                  </Link>
                  {c.purpose === "personal" ? (
                    <>
                      <Link href={`/companies/${c.id}/personal`} className="sc-btn text-sm">
                        Ingresos y facturas
                      </Link>
                      <Link href={`/companies/${c.id}/renta`} className="sc-btn text-sm">
                        Mi renta
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href={`/companies/${c.id}/treasury`} className="sc-btn text-sm">
                        Tesorería
                      </Link>
                      <Link href={`/companies/${c.id}/entries`} className="sc-btn text-sm">
                        Asientos
                      </Link>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Crear empresa</h2>
        <form onSubmit={handleCreateCompany} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1">¿Para qué usarás SimplyCount?</legend>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="purpose"
                value="personal"
                required
                checked={purpose === "personal"}
                onChange={() => setPurpose("personal")}
                className="mt-1"
              />
              <span>
                <strong>Contabilidad personal</strong>
                <span className="block text-sm text-gray-600">
                  Llevo mis ingresos y gastos, subo mis facturas electrónicas y quiero saber si debo declarar renta.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="purpose"
                value="negocio"
                checked={purpose === "negocio"}
                onChange={() => setPurpose("negocio")}
                className="mt-1"
              />
              <span>
                <strong>Negocio</strong>
                <span className="block text-sm text-gray-600">
                  Tengo empresa o facturo a clientes. Quiero registrar saldos, pagos y salarios, y saber cuáles necesitan factura.
                </span>
              </span>
            </label>
          </fieldset>
          <label className="flex flex-col gap-1">
            {purpose === "personal" ? "Tu nombre" : "Nombre de la empresa"}
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="sc-input"
              autoComplete={purpose === "personal" ? "name" : "organization"}
            />
          </label>
          <label className="flex flex-col gap-1">
            {purpose === "personal" ? "Cédula o NIT" : "NIT"}
            <input
              required
              value={nit}
              onChange={(e) => setNit(e.target.value)}
              className="sc-input"
            />
            {purpose === "personal" && (
              <small className="text-gray-600">Con este número reconocemos cuáles facturas emitiste tú y cuáles te emitieron.</small>
            )}
          </label>
          <button
            type="submit"
            disabled={loading || (quota !== null && quota.used >= quota.allowed)}
            className="sc-btn-primary"
          >
            {loading ? "Creando..." : purpose === "personal" ? "Crear mi cuenta personal" : "Crear empresa"}
          </button>
        </form>
        {status && <p className="text-green-700">{status}</p>}
        {error && <p className="text-red-700">{error}</p>}
      </section>
    </main>
  );
}
