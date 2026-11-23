// Enlaces del correo para restablecer la contraseña, reglas de la contraseña nueva y errores en palabras claras.
// El correo de Supabase puede traer token_hash (plantilla propia: sirve en cualquier navegador) o, con la
// plantilla por defecto, un ?code= que solo se puede canjear en el mismo navegador donde se pidió el enlace.

export const MIN_PASSWORD_LENGTH = 12;

export type RecoveryLink = { kind: "token"; tokenHash: string } | { kind: "code" } | { kind: "error"; code: string } | { kind: "none" };

/** Lo que trae la dirección al abrir el enlace del correo (en la consulta o después del #). */
export function parseRecoveryLink(search: string, hash: string): RecoveryLink {
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const get = (k: string) => q.get(k) ?? h.get(k);
  const err = get("error_code") ?? get("error");
  if (err) return { kind: "error", code: err };
  const token = get("token_hash");
  if (token && (get("type") ?? "recovery") === "recovery") return { kind: "token", tokenHash: token };
  if (get("code")) return { kind: "code" };
  return { kind: "none" };
}

export function passwordChecks(password: string, repeat: string) {
  return { long: password.length >= MIN_PASSWORD_LENGTH, same: password.length > 0 && password === repeat };
}

/** Errores al pedir el enlace. Supabase no dice si el correo tiene cuenta, y nosotros tampoco. */
export function recoveryErrorText(code: string | undefined, detail: string): string {
  const wait = /after (\d+) seconds?/i.exec(detail)?.[1];
  if (wait) return `Por seguridad, espera ${wait} segundos antes de pedir otro enlace.`;
  switch (code) {
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Se enviaron muchos correos en poco tiempo. Espera unos minutos e intenta de nuevo.";
    case "email_address_invalid":
    case "validation_failed":
      return "Revisa el correo: parece que está mal escrito.";
    case "email_address_not_authorized":
      return "Todavía no podemos enviar correos a esa dirección. Escríbenos desde el formulario de contacto de la página de inicio.";
    default:
      return `No pudimos enviar el correo. Intenta de nuevo en unos minutos. (Detalle: ${detail})`;
  }
}

/** Errores al guardar la contraseña nueva. */
export function updateErrorText(code: string | undefined, detail: string): string {
  switch (code) {
    case "same_password":
      return "La nueva contraseña debe ser distinta de la anterior.";
    case "weak_password":
      return "Esa contraseña es fácil de adivinar. Usa una más larga, con letras y números.";
    case "session_not_found":
    case "session_expired":
    case "refresh_token_not_found":
      return "El enlace dejó de servir mientras escribías. Pide uno nuevo.";
    default:
      return `No pudimos guardar la contraseña. Intenta de nuevo. (Detalle: ${detail})`;
  }
}
