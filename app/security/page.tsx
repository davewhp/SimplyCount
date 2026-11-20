"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Enrollment = { factorId: string; qrCode: string; secret: string };

export default function SecurityPage() {
  const router = useRouter();
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) {
        router.replace("/login");
        return;
      }
      const { data: factors } = await supabase.auth.mfa.listFactors();
      setTwoFactorEnabled((factors?.totp ?? []).some((f) => f.status === "verified"));
    });
  }, [router]);

  async function handleStartEnroll() {
    setError(null);
    setMessage(null);
    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "SimplyCount",
    });
    setLoading(false);
    if (enrollError) {
      setError(enrollError.message);
      return;
    }
    setEnrollment({
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    });
  }

  async function handleConfirm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!enrollment) return;
    setError(null);
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: enrollment.factorId,
      code,
    });
    setLoading(false);
    if (verifyError) {
      setError("Código incorrecto. Revisa la app y vuelve a intentar.");
      return;
    }
    setEnrollment(null);
    setCode("");
    setTwoFactorEnabled(true);
    setMessage("Autenticación de dos pasos activada.");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Seguridad</h1>
        <button type="button" onClick={() => router.push("/dashboard")} className="rounded border px-3 py-1">
          Volver
        </button>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Autenticación de dos pasos (2FA)</h2>

        {twoFactorEnabled && !enrollment && (
          <p className="text-green-700">Tu cuenta tiene 2FA activo.</p>
        )}

        {!twoFactorEnabled && !enrollment && (
          <>
            <p className="text-gray-600">
              Usa una app como Google Authenticator, Microsoft Authenticator o Authy.
            </p>
            <button
              type="button"
              onClick={handleStartEnroll}
              disabled={loading}
              className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
            >
              {loading ? "Preparando..." : "Activar 2FA"}
            </button>
          </>
        )}

        {enrollment && (
          <form onSubmit={handleConfirm} className="flex flex-col gap-4">
            <p className="text-gray-600">
              1. Escanea este código QR con tu app de autenticación.
            </p>
            {/* El SVG lo genera Supabase; se muestra tal cual */}
            <div
              className="mx-auto w-48 bg-white p-2"
              dangerouslySetInnerHTML={{ __html: enrollment.qrCode }}
            />
            <p className="text-sm text-gray-600">
              ¿No puedes escanear? Ingresa esta clave manualmente:{" "}
              <code className="break-all">{enrollment.secret}</code>
            </p>
            <p className="text-gray-600">2. Ingresa el código de 6 dígitos que muestra la app.</p>
            <input
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded border px-3 py-2 tracking-widest"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
            >
              {loading ? "Verificando..." : "Confirmar y activar"}
            </button>
          </form>
        )}

        {message && <p className="text-green-700">{message}</p>}
        {error && <p className="text-red-700">{error}</p>}
      </section>
    </main>
  );
}
