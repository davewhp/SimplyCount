"use client";

// Restablecer la contraseña · paso 2: el enlace del correo abre una sesión de recuperación (con el token de la
// plantilla en español, en cualquier navegador; con el ?code= de la plantilla por defecto, en el mismo navegador)
// y aquí se guarda la contraseña nueva. Si la cuenta tiene verificación en dos pasos, se pide el código antes.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { MIN_PASSWORD_LENGTH, parseRecoveryLink, passwordChecks, updateErrorText } from "@/lib/auth-links";
import { AuthField, AuthShell, IconCheck, IconDot, IconKey, IconLock, IconWarn } from "@/components/auth-ui";

type View = "revisando" | "nueva" | "codigo" | "vencido";

// Entrada completa al panel, igual que al iniciar sesión (el router de Next podría traer una redirección guardada)
// eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a propósito: carga completa al entrar
const goToDashboard = () => window.location.assign("/dashboard");

export default function NuevaContrasenaPage() {
  const [view, setView] = useState<View>("revisando");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const link = parseRecoveryLink(window.location.search, window.location.hash);
      let ok = false;
      if (link.kind === "token") {
        const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: "recovery" });
        ok = !verifyError;
      } else if (link.kind !== "error") {
        // Con ?code= el cliente lo cambia por la sesión al iniciar (solo en el navegador donde se pidió el enlace)
        const { data } = await supabase.auth.getSession();
        ok = !!data.session;
      }
      // El token o el código no deben quedar en la dirección ni en el historial
      if (link.kind !== "none") window.history.replaceState(null, "", window.location.pathname);
      if (!ok) {
        if (active) setView("vencido");
        return;
      }
      const [{ data: userData }, { data: aal }] = await Promise.all([supabase.auth.getUser(), supabase.auth.mfa.getAuthenticatorAssuranceLevel()]);
      let factor: string | null = null;
      if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        factor = (factors?.totp ?? []).find((f) => f.status === "verified")?.id ?? null;
      }
      if (!active) return;
      setEmail(userData.user?.email ?? "");
      setFactorId(factor);
      setView("nueva");
    })();
    return () => {
      active = false;
    };
  }, []);

  const checks = passwordChecks(password, repeat);

  async function savePassword() {
    setLoading(true);
    setError(null);
    const { error: updateError } = await createSupabaseBrowserClient().auth.updateUser({ password });
    if (updateError) {
      setLoading(false);
      if (updateError.code === "insufficient_aal" && factorId) {
        setView("codigo");
        setError("Ingresa el código de tu app de autenticación para guardar la contraseña.");
        return;
      }
      setError(updateErrorText(updateError.code, updateError.message));
      return;
    }
    goToDashboard();
  }

  async function verifyCode() {
    if (!factorId) return;
    setLoading(true);
    setError(null);
    const { error: verifyError } = await createSupabaseBrowserClient().auth.mfa.challengeAndVerify({ factorId, code });
    if (verifyError) {
      setLoading(false);
      setError("Código incorrecto o vencido. Revisa tu app de autenticación e intenta de nuevo.");
      return;
    }
    await savePassword();
  }

  return (
    <AuthShell>
      <div key={view} className="sc-enter">
        {view === "revisando" && <p className="sc-login-sub">Revisando el enlace…</p>}

        {view === "vencido" && (
          <>
            <span className="sc-login-badge" data-tone="warn">
              <IconWarn />
            </span>
            <h1 className="sc-login-title">Este enlace ya no sirve</h1>
            <p className="sc-login-sub">Los enlaces para restablecer la contraseña vencen en 1 hora y se pueden usar una sola vez.</p>
            <Link href="/restablecer" className="sc-login-cta">
              Pedir un enlace nuevo
            </Link>
            <Link href="/login" className="sc-login-link sc-login-link-center">
              Volver a iniciar sesión
            </Link>
          </>
        )}

        {view === "nueva" && (
          <>
            <span className="sc-login-badge">
              <IconKey />
            </span>
            <h1 className="sc-login-title">Crea tu nueva contraseña</h1>
            {email && (
              <p className="sc-login-sub">
                Para <strong className="text-[var(--sc-ink)]">{email}</strong>
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!checks.long || !checks.same) return;
                if (factorId) {
                  setError(null);
                  setView("codigo");
                  return;
                }
                savePassword();
              }}
            >
              <AuthField label="Nueva contraseña" icon={<IconLock />} placeholder="Nueva contraseña" type="password" value={password} onChange={setPassword} autoComplete="new-password" required />
              <AuthField label="Repite la nueva contraseña" icon={<IconLock />} placeholder="Repite la nueva contraseña" type="password" value={repeat} onChange={setRepeat} autoComplete="new-password" required />
              <ul className="sc-pass-rules" aria-live="polite">
                <li data-ok={checks.long ? "" : undefined}>
                  {checks.long ? <IconCheck /> : <IconDot />}Mínimo {MIN_PASSWORD_LENGTH} caracteres
                </li>
                <li data-ok={checks.same ? "" : undefined}>
                  {checks.same ? <IconCheck /> : <IconDot />}Las dos contraseñas coinciden
                </li>
              </ul>
              <button type="submit" className="sc-login-cta" disabled={loading || !checks.long || !checks.same}>
                {loading ? "Guardando..." : "Guardar y entrar"}
              </button>
            </form>
            {error && <p className="sc-login-msg sc-login-msg-error">{error}</p>}
            {factorId && <p className="sc-login-note">Tienes la verificación en dos pasos: después de guardar te pedimos el código de tu app.</p>}
          </>
        )}

        {view === "codigo" && (
          <>
            <h1 className="sc-login-title">Verificación en dos pasos</h1>
            <p className="sc-login-sub">Ingresa el código de 6 dígitos de tu app de autenticación para guardar la nueva contraseña.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                verifyCode();
              }}
            >
              <AuthField
                label="Código de verificación"
                icon={<IconLock />}
                placeholder="Código de 6 dígitos"
                value={code}
                onChange={setCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="[0-9]{6}"
                required
              />
              <button type="submit" className="sc-login-cta" disabled={loading || code.length !== 6}>
                {loading ? "Verificando..." : "Verificar y guardar"}
              </button>
            </form>
            {error && <p className="sc-login-msg sc-login-msg-error">{error}</p>}
            <button
              type="button"
              className="sc-login-link sc-login-link-center"
              onClick={() => {
                setError(null);
                setView("nueva");
              }}
            >
              Volver
            </button>
          </>
        )}
      </div>
    </AuthShell>
  );
}
