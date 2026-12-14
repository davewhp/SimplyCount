"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import LogoMark from "@/components/logo";
import { PRECIOS_URL } from "@/lib/planes";

const MIN_PASSWORD_LENGTH = 12;

// El enlace del correo de confirmación vuelve aquí, a la misma dirección donde se creó la cuenta
const confirmUrl = () => `${window.location.origin}/login?confirmado=1`;
const noSubscribe = () => () => {};

// Entrada completa (no router.push): el router de Next guarda por unos minutos la redirección a /login que
// recibió cuando todavía no había sesión, y con router.push la persona volvía al ingreso aunque entrara bien
// eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a propósito: carga completa al iniciar sesión
const goToDashboard = () => window.location.assign("/dashboard");

// Al volver del correo la dirección trae ?confirmado=1 o, si el enlace venció o ya se usó, #error_code=…
function emailReturn(search: string): { ok?: string; error?: string } {
  const [query = "", hash = ""] = search.split("#");
  const q = new URLSearchParams(query);
  const h = new URLSearchParams(hash);
  if (q.has("error_code") || h.has("error_code") || q.has("error") || h.has("error")) {
    return { error: "Ese enlace ya se usó o venció. Intenta iniciar sesión; si te dice que falta confirmar el correo, podrás pedir uno nuevo." };
  }
  if (q.get("confirmado") === "1") return { ok: "¡Listo! Tu correo quedó confirmado. Ya puedes iniciar sesión." };
  return {};
}

// Errores al crear la cuenta o reenviar el correo, en palabras claras
function emailErrorText(code: string | undefined, detail: string) {
  // La base rechaza el registro sin plan ni invitación (migración 0034)
  if (detail.includes("SIMPLY_SIN_PLAN") || detail.toLowerCase().includes("database error saving new user"))
    return "Para crear una cuenta nueva primero elige tu plan en ecosimply.vercel.app/precios. Si te invitaron a una empresa, usa el mismo correo al que llegó la invitación.";
  switch (code) {
    case "over_email_send_rate_limit":
      return "Se enviaron muchos correos en poco tiempo. Espera unos minutos e intenta de nuevo.";
    case "email_address_not_authorized":
      return "Todavía no podemos enviar correos a esa dirección. Escríbenos desde el formulario de contacto de la página de inicio.";
    case "weak_password":
      return "Esa contraseña es fácil de adivinar. Usa una más larga, con letras y números.";
    case "email_address_invalid":
      return "Revisa el correo: parece que está mal escrito.";
    default:
      return `No pudimos completar el registro. Intenta de nuevo en unos minutos. (Detalle: ${detail})`;
  }
}

export default function LoginPage() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  // Si la cuenta tiene 2FA, guardamos el factor y mostramos el paso del código
  const [totpFactorId, setTotpFactorId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Aviso que trae la dirección al volver del correo; se oculta en cuanto la persona hace algo
  const fromUrl = useSyncExternalStore(noSubscribe, () => window.location.search + window.location.hash, () => "");
  const [urlSeen, setUrlSeen] = useState(false);
  const back = urlSeen ? {} : emailReturn(fromUrl);
  // Correo de una cuenta sin confirmar, para ofrecer el reenvío
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  useEffect(() => {
    // Supabase agrega ?code=…; aquí se entra con la contraseña, así que se quita de la dirección
    const url = new URL(window.location.href);
    if (url.searchParams.has("code")) {
      url.searchParams.delete("code");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, []);

  async function handleSignIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setUrlSeen(true);
    setPendingEmail(null);
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setLoading(false);
      // Solo aparece con la contraseña correcta, así que no revela si el correo existe
      if (signInError.code === "email_not_confirmed") {
        setPendingEmail(email.trim());
        setError("Falta confirmar tu correo. Abre el enlace que te enviamos (revisa también la carpeta de spam).");
        return;
      }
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

    goToDashboard();
  }

  async function handleSignUp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setUrlSeen(true);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }

    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    const { error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: confirmUrl() },
    });
    setLoading(false);
    if (signUpError) {
      setError(emailErrorText(signUpError.code, signUpError.message));
      return;
    }
    setMessage(`Te enviamos un correo a ${email.trim()}. Abre el enlace para confirmar tu cuenta y luego inicia sesión aquí.`);
    setMode("signin");
  }

  async function handleResend() {
    if (!pendingEmail) return;
    setLoading(true);
    const { error: resendError } = await createSupabaseBrowserClient().auth.resend({
      type: "signup",
      email: pendingEmail,
      options: { emailRedirectTo: confirmUrl() },
    });
    setLoading(false);
    if (resendError) {
      setError(emailErrorText(resendError.code, resendError.message));
      return;
    }
    setError(null);
    setMessage(`Te enviamos un enlace nuevo a ${pendingEmail}.`);
    setPendingEmail(null);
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
    if (verifyError) {
      setLoading(false);
      setError("Código incorrecto o vencido. Revisa tu app de autenticación e intenta de nuevo.");
      return;
    }
    goToDashboard();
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
    setUrlSeen(true);
    setPendingEmail(null);
  }

  return (
    <div className="sc-login">
      <header className="sc-login-brand">
        <Link href="/" className="contents" aria-label="SimplyCount, ir a la página de inicio">
          <span className="sc-login-logo">
            <LogoMark size={40} />
          </span>
          <div>
            <span>SimplyCount</span>
            <small>Contabilidad multiempresa</small>
          </div>
        </Link>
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
                <div className="sc-login-forgot">
                  <Link href="/restablecer">¿Olvidaste tu contraseña?</Link>
                </div>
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
                <strong>¿Cuenta nueva?</strong> Primero elige tu plan: empiezas con 14 días gratis.{" "}
                <a href={PRECIOS_URL} className="font-semibold underline">
                  Ver planes
                </a>
              </p>
              <p className="sc-login-sub">
                ¿Te invitaron a una empresa? Crea tu cuenta aquí con el mismo correo de la invitación. La contraseña debe tener al menos{" "}
                {MIN_PASSWORD_LENGTH} caracteres.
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

        {(message ?? back.ok) && <p className="sc-login-msg sc-login-msg-ok sc-enter">{message ?? back.ok}</p>}
        {(error ?? back.error) && <p className="sc-login-msg sc-login-msg-error sc-enter">{error ?? back.error}</p>}
        {pendingEmail && view === "signin" && (
          <button type="button" onClick={handleResend} disabled={loading} className="sc-login-link sc-login-link-center">
            Reenviar el correo de confirmación
          </button>
        )}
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

function IconBulb() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="sc-login-info-icon">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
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
