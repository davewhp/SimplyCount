"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";

const MIN_PASSWORD_LENGTH = 12;

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  // Si la cuenta tiene 2FA, guardamos el factor y mostramos el paso del código
  const [totpFactorId, setTotpFactorId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Al abrir /login: si ya hay sesión completa vamos al panel; si falta el 2FA, mostramos el código
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totp = (factors?.totp ?? []).find((f) => f.status === "verified");
        if (totp) setTotpFactorId(totp.id);
        return;
      }
      router.replace("/dashboard");
    });
  }, [router]);

  async function handleSignIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setLoading(false);
      // Mensaje genérico a propósito: no revelamos si el correo existe.
      setError("Correo o contraseña incorrectos.");
      return;
    }

    // ¿La cuenta requiere un segundo factor?
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const totp = (factors?.totp ?? []).find((f) => f.status === "verified");
      setLoading(false);
      if (!totp) {
        setError("No se encontró un factor de verificación. Contacta a soporte.");
        return;
      }
      setTotpFactorId(totp.id);
      return;
    }

    setLoading(false);
    router.push("/dashboard");
  }

  async function handleSignUp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }

    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    const { error: signUpError } = await supabase.auth.signUp({ email, password });
    setLoading(false);
    if (signUpError) {
      setError(signUpError.message);
      return;
    }
    setMessage("Revisa tu correo y confirma tu cuenta antes de iniciar sesión.");
    setMode("signin");
  }

  async function handleVerifyTotp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!totpFactorId) return;
    setError(null);
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: totpFactorId,
      code: totpCode,
    });
    setLoading(false);
    if (verifyError) {
      setError("Código incorrecto o vencido. Revisa tu app de autenticación e intenta de nuevo.");
      return;
    }
    router.push("/dashboard");
  }

  async function handleCancelVerification() {
    const supabase = createSupabaseBrowserClient();
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    setTotpFactorId(null);
    setTotpCode("");
    setPassword("");
    setError(
      signOutError
        ? `No se pudo cerrar la sesión: ${signOutError.message}`
        : null,
    );
  }

  if (totpFactorId) {
    return (
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
        <h1 className="text-2xl font-semibold">Verificación en dos pasos</h1>
        <p className="text-gray-600">Ingresa el código de 6 dígitos de tu app de autenticación.</p>
        <form onSubmit={handleVerifyTotp} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            Código
            <input
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="rounded border px-3 py-2 tracking-widest"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
          >
            {loading ? "Verificando..." : "Verificar"}
          </button>
        </form>
        <button type="button" onClick={handleCancelVerification} className="rounded border px-3 py-2">
          Cancelar y usar otra cuenta
        </button>
        {error && <p className="text-red-700">{error}</p>}
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">SimplyCount</h1>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setMode("signin")}
          className={`flex-1 rounded px-3 py-2 ${mode === "signin" ? "bg-black text-white" : "border"}`}
        >
          Iniciar sesión
        </button>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`flex-1 rounded px-3 py-2 ${mode === "signup" ? "bg-black text-white" : "border"}`}
        >
          Registrarse
        </button>
      </div>

      <form onSubmit={mode === "signin" ? handleSignIn : handleSignUp} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          Correo
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded border px-3 py-2"
          />
        </label>
        <label className="flex flex-col gap-1">
          Contraseña
          <input
            type="password"
            required
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded border px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
        >
          {loading ? "Procesando..." : mode === "signup" ? "Crear cuenta" : "Entrar"}
        </button>
      </form>

      {message && <p className="text-green-700">{message}</p>}
      {error && <p className="text-red-700">{error}</p>}
    </main>
  );
}
