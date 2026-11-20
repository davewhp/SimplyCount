"use client";

import { useState } from "react";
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

  const view: "totp" | "signin" | "signup" = totpFactorId ? "totp" : mode;
  const canSubmit =
    view === "totp"
      ? totpCode.length === 6
      : email.trim() !== "" && password !== "";

  function switchMode(next: "signin" | "signup") {
    setMode(next);
    setError(null);
    setMessage(null);
  }

  return (
    <div className="sc-login">
      <LoginDecor />

      <header className="sc-login-brand">
        <LogoMark />
        <span>SimplyCount</span>
      </header>

      <div className="sc-login-banner">
        <IconBulb />
        <p>
          Tu acceso está protegido con verificación en dos pasos. Si activas tu app de autenticación, cada ingreso
          pedirá un código temporal.
        </p>
      </div>

      <section className="sc-login-card">
        {/* key cambia con la vista: cada cambio entra con una transición suave */}
        <div key={view} className="sc-enter">
          {view === "totp" && (
            <>
              <h1 className="sc-login-title">Verificación en dos pasos</h1>
              <p className="sc-login-sub">Ingresa el código de 6 dígitos de tu app de autenticación.</p>
              <form onSubmit={handleVerifyTotp}>
                <UnderlineField
                  label="Código de verificación"
                  icon={<IconLock />}
                  placeholder="Código de 6 dígitos"
                  value={totpCode}
                  onChange={setTotpCode}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                />
                <button type="submit" disabled={loading || !canSubmit} className="sc-login-cta">
                  {loading ? "Verificando..." : "Verificar"}
                </button>
              </form>
              <button type="button" onClick={handleCancelVerification} className="sc-login-link">
                Cancelar y usar otra cuenta
              </button>
            </>
          )}

          {view === "signin" && (
            <>
              <h1 className="sc-login-title">¡Hola!</h1>
              <p className="sc-login-sub">Ingresa los datos para gestionar tus empresas y tus movimientos contables.</p>
              <form onSubmit={handleSignIn}>
                <UnderlineField
                  label="Correo"
                  icon={<IconUser />}
                  placeholder="Correo electrónico"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  autoComplete="email"
                  required
                />
                <UnderlineField
                  label="Contraseña"
                  icon={<IconLock />}
                  placeholder="Contraseña"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                  required
                />
                <button type="submit" disabled={loading || !canSubmit} className="sc-login-cta">
                  {loading ? "Procesando..." : "Iniciar sesión"}
                </button>
              </form>
              <button type="button" onClick={() => switchMode("signup")} className="sc-login-link sc-login-link-center">
                Crear cuenta
              </button>
            </>
          )}

          {view === "signup" && (
            <>
              <h1 className="sc-login-title">Crear cuenta</h1>
              <p className="sc-login-sub">
                Usa un correo al que tengas acceso. La contraseña debe tener al menos {MIN_PASSWORD_LENGTH} caracteres.
              </p>
              <form onSubmit={handleSignUp}>
                <UnderlineField
                  label="Correo"
                  icon={<IconUser />}
                  placeholder="Correo electrónico"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  autoComplete="email"
                  required
                />
                <UnderlineField
                  label="Contraseña"
                  icon={<IconLock />}
                  placeholder={`Contraseña (mínimo ${MIN_PASSWORD_LENGTH} caracteres)`}
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  required
                />
                <button type="submit" disabled={loading || !canSubmit} className="sc-login-cta">
                  {loading ? "Procesando..." : "Crear cuenta"}
                </button>
              </form>
              <button type="button" onClick={() => switchMode("signin")} className="sc-login-link sc-login-link-center">
                Ya tengo cuenta, iniciar sesión
              </button>
            </>
          )}
        </div>

        {message && <p className="sc-login-msg sc-login-msg-ok sc-enter">{message}</p>}
        {error && <p className="sc-login-msg sc-login-msg-error sc-enter">{error}</p>}
      </section>

      <footer className="sc-login-foot">SimplyCount · Contabilidad multiempresa</footer>
    </div>
  );
}

// Campo con icono y línea inferior que se expande al enfocar
function UnderlineField({
  label,
  icon,
  value,
  onChange,
  ...rest
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <label className="sc-field">
      <span className="sc-field-icon">{icon}</span>
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
    </label>
  );
}

function LoginDecor() {
  return (
    <svg className="sc-login-decor" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path d="M-40 250 C 160 330, 300 420, 420 520" stroke="#f5c518" strokeWidth="26" strokeLinecap="round" fill="none" opacity="0.9" />
      <path d="M-40 330 C 90 380, 150 430, 210 480" stroke="#ff7a3d" strokeWidth="26" strokeLinecap="round" fill="none" opacity="0.9" />
      <path d="M120 470 C 200 470, 240 520, 260 600" stroke="#8a5cc7" strokeWidth="24" strokeLinecap="round" fill="none" opacity="0.85" />
      <path d="M1240 380 C 1100 430, 1000 520, 900 620" stroke="#ff7a3d" strokeWidth="26" strokeLinecap="round" fill="none" opacity="0.9" />
      <path d="M1240 300 C 1150 300, 1080 330, 1020 390" stroke="#f5c518" strokeWidth="18" strokeLinecap="round" fill="none" opacity="0.85" />
    </svg>
  );
}

function LogoMark() {
  return (
    <svg width="30" height="22" viewBox="0 0 30 22" aria-hidden="true">
      <path d="M6 2h22l-4 5H2z" fill="#14213a" />
      <path d="M8 9h22l-4 5H4z" fill="#14213a" />
      <path d="M10 16h18l-4 5H6z" fill="#9a7a3c" />
    </svg>
  );
}

function IconBulb() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1d2433" strokeWidth="1.5" aria-hidden="true" className="sc-login-bulb">
      <circle cx="12" cy="12" r="11" fill="#ffffff" />
      <path d="M9 16v1h6v-1M12 5a4.5 4.5 0 0 0-2.7 8.1c.5.4.7.9.7 1.5V15h4v-.4c0-.6.2-1.1.7-1.5A4.5 4.5 0 0 0 12 5z" />
    </svg>
  );
}

function IconUser() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
    </svg>
  );
}

function IconLock() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="1" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
