"use server";

// Subir el certificado digital: se valida aquí, en el servidor (clave, llave privada, vigencia y NIT),
// y la base de datos lo guarda cifrado. La clave nunca se registra en logs ni vuelve al navegador.
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { nitMatches, readCertificate } from "@/lib/dian/certificate";

type Result = { ok?: true; warning?: string; error?: string };

export async function uploadCertificate(companyId: string, formData: FormData): Promise<Result> {
  const file = formData.get("file");
  const password = String(formData.get("password") ?? "");
  if (!(file instanceof File) || file.size === 0) return { error: "Selecciona el archivo del certificado (.p12 o .pfx)." };
  if (file.size > 100_000) return { error: "Ese archivo es demasiado grande para ser un certificado digital." };
  if (!password) return { error: "Escribe la clave del certificado." };

  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { error: "Debes iniciar sesión." };
  const { data: company } = await supabase.from("companies").select("nit").eq("id", companyId).maybeSingle();
  if (!company) return { error: "No tienes acceso a esta empresa." };

  const bytes = Buffer.from(await file.arrayBuffer());
  const read = readCertificate(bytes, password);
  if (!read.ok) return { error: read.error };
  const { info } = read;
  const matches = nitMatches(info.nits, String(company.nit));
  const { error } = await supabase.rpc("dian_store_certificate", {
    p_company_id: companyId,
    p_p12_b64: bytes.toString("base64"),
    p_password: password,
    p_meta: {
      subject: info.subject,
      issuer: info.issuer,
      serial: info.serial,
      key_type: info.keyType,
      nit_in_cert: (matches ? info.nits.find((n) => nitMatches([n], String(company.nit))) : info.nits[0]) ?? null,
      nit_matches: matches,
      valid_from: info.validFrom,
      valid_to: info.validTo,
    },
  });
  if (error) return { error: error.message };
  return matches
    ? { ok: true }
    : { ok: true, warning: "No encontré el NIT de la empresa dentro del certificado. Confirma con la entidad que sea el certificado de facturación electrónica de esta empresa." };
}
