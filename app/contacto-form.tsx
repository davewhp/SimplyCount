"use client";

// Formulario de contacto de la página de inicio: guarda la solicitud en contact_requests (se ve en el panel de Supabase).
import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { Icon } from "@/components/icons";

export default function ContactForm() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    if (v("sitio")) return setSent(true); // campo trampa para robots
    if (!v("email") && !v("phone")) return setError("Déjanos un correo o un WhatsApp para contactarte");
    setBusy(true);
    setError(null);
    const { error: e2 } = await createSupabaseBrowserClient().rpc("submit_contact_request", {
      p_name: v("name"),
      p_company: v("company"),
      p_email: v("email"),
      p_phone: v("phone"),
      p_role: v("role"),
      p_companies: v("companies"),
      p_message: v("message"),
    });
    setBusy(false);
    if (e2) return setError(e2.message);
    setSent(true);
  }

  if (sent) {
    return (
      <div className="lp-card lp-sent" role="status">
        <span className="lp-ic" style={{ background: "#e3f6f0", color: "#08624d" }}>
          <Icon name="check-circle" size={24} />
        </span>
        <h3>¡Gracias! Recibimos tus datos</h3>
        <p>Te escribiremos pronto para mostrarte SimplyCount con datos de ejemplo de una empresa como la tuya.</p>
      </div>
    );
  }

  return (
    <form className="lp-card lp-form" onSubmit={onSubmit}>
      <label>
        Nombre
        <input name="name" autoComplete="name" required minLength={2} maxLength={120} />
      </label>
      <label>
        Empresa
        <input name="company" autoComplete="organization" maxLength={160} />
      </label>
      <label>
        Correo
        <input name="email" type="email" autoComplete="email" maxLength={160} />
      </label>
      <label>
        WhatsApp
        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="300 123 4567" />
      </label>
      <label>
        Soy
        <select name="role" defaultValue="empresario">
          <option value="empresario">Empresario</option>
          <option value="contador">Contador</option>
          <option value="otro">Otro</option>
        </select>
      </label>
      <label>
        ¿Cuántas empresas llevas?
        <select name="companies" defaultValue="1">
          <option value="1">1</option>
          <option value="2 a 3">2 a 3</option>
          <option value="4 a 10">4 a 10</option>
          <option value="Más de 10">Más de 10</option>
        </select>
      </label>
      <label className="lp-span">
        ¿En qué te ayudamos?
        <textarea name="message" maxLength={2000} placeholder="Ej.: quiero ver cómo manejo el inventario y la nómina" />
      </label>
      <label className="lp-hp" aria-hidden="true">
        Sitio web
        <input name="sitio" tabIndex={-1} autoComplete="off" />
      </label>
      {error && (
        <p className="lp-span lp-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="lp-btn lp-btn-primary lp-span" disabled={busy}>
        {busy ? "Enviando..." : "Enviar"}
      </button>
      <small className="lp-span lp-fine">Usamos tus datos solo para responderte.</small>
    </form>
  );
}
