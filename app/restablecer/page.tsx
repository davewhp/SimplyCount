"use client";

// Restablecer la contraseña · paso 1: pedir el enlace por correo. Por seguridad no se dice si el correo tiene
// cuenta: Supabase responde igual en los dos casos. Se puede pedir otro enlace cada minuto.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { recoveryErrorText } from "@/lib/auth-links";
import { AuthField, AuthShell, IconKey, IconMail, IconUser } from "@/components/auth-ui";

const WAIT_SECONDS = 60;

export default function RestablecerPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cuenta regresiva para volver a pedir el enlace
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(to: string) {
    setLoading(true);
    setError(null);
    const { error: sendError } = await createSupabaseBrowserClient().auth.resetPasswordForEmail(to, {
      redirectTo: `${window.location.origin}/restablecer/nueva`,
    });
    setLoading(false);
    if (sendError) {
      setError(recoveryErrorText(sendError.code, sendError.message));
      return;
    }
    setSentTo(to);
    setWait(WAIT_SECONDS);
  }

  return (
    <AuthShell banner>
      <div key={sentTo ? "enviado" : "correo"} className="sc-enter">
        {sentTo ? (
          <>
            <span className="sc-login-badge" data-tone="ok">
              <IconMail />
            </span>
            <h1 className="sc-login-title">Revisa tu correo</h1>
            <p className="sc-login-sub">
              Si hay una cuenta con <strong className="text-[var(--sc-ink)]">{sentTo}</strong>, te llegó un enlace para crear una nueva contraseña.
            </p>
            <p className="sc-login-note">
              El enlace vence en <strong>1 hora</strong> y sirve una sola vez. ¿No te llegó? Revisa la carpeta de spam o de promociones.
            </p>
            <button type="button" className="sc-login-cta" data-ghost="" disabled={loading || wait > 0} onClick={() => send(sentTo)}>
              {wait > 0 ? `Reenviar el enlace en 0:${String(wait).padStart(2, "0")}` : loading ? "Enviando..." : "Reenviar el enlace"}
            </button>
            {error && <p className="sc-login-msg sc-login-msg-error">{error}</p>}
          </>
        ) : (
          <>
            <span className="sc-login-badge">
              <IconKey />
            </span>
            <h1 className="sc-login-title">Restablece tu contraseña</h1>
            <p className="sc-login-sub">Escribe el correo con el que entras y te enviamos un enlace para crear una nueva.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const to = email.trim().toLowerCase();
                if (to) send(to);
              }}
            >
              <AuthField label="Correo" icon={<IconUser />} placeholder="Correo electrónico" type="email" value={email} onChange={setEmail} autoComplete="email" required />
              <button type="submit" className="sc-login-cta" disabled={loading || email.trim() === ""}>
                {loading ? "Enviando..." : "Enviarme el enlace"}
              </button>
            </form>
            {error && <p className="sc-login-msg sc-login-msg-error">{error}</p>}
          </>
        )}
        <Link href="/login" className="sc-login-link sc-login-link-center">
          Volver a iniciar sesión
        </Link>
      </div>
    </AuthShell>
  );
}
