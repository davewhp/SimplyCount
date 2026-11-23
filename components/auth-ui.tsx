// Piezas de las pantallas de acceso fuera del ingreso (restablecer la contraseña): el mismo fondo, la marca,
// la tarjeta blanca, los campos con ícono y los íconos de línea de la pantalla de ingreso.
import Link from "next/link";
import LogoMark from "@/components/logo";

export function AuthShell({ children, banner = false }: { children: React.ReactNode; banner?: boolean }) {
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
      {banner && (
        <div className="sc-login-banner">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="sc-login-info-icon">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
          </svg>
          <p>Tu acceso está protegido con verificación en dos pasos. Si activas tu app de autenticación, cada ingreso pedirá un código temporal.</p>
        </div>
      )}
      <section className="sc-login-card">{children}</section>
      <footer className="sc-login-foot">SimplyCount · Contabilidad multiempresa</footer>
    </div>
  );
}

// Campo con ícono (igual al de la pantalla de ingreso)
export function AuthField({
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
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </label>
  );
}

function Stroke({ size = 22, sw = 1.6, children }: { size?: number; sw?: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconUser = () => (
  <Stroke>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
  </Stroke>
);
export const IconLock = () => (
  <Stroke>
    <rect x="5" y="11" width="14" height="10" rx="1" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Stroke>
);
export const IconKey = () => (
  <Stroke size={28}>
    <circle cx="8" cy="15" r="4" />
    <path d="M10.8 12.2 20 3M17 6l3 3M15 8l2 2" />
  </Stroke>
);
export const IconMail = () => (
  <Stroke size={28}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </Stroke>
);
export const IconWarn = () => (
  <Stroke size={28}>
    <path d="M12 4 2.5 20h19z" />
    <path d="M12 10v4.5M12 17.5v.01" />
  </Stroke>
);
export const IconCheck = () => (
  <Stroke size={18} sw={2}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Stroke>
);
export const IconDot = () => (
  <Stroke size={18} sw={2}>
    <circle cx="12" cy="12" r="3" />
  </Stroke>
);
