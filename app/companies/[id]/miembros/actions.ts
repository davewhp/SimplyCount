"use server";

// Invitar a un usuario: la base de datos valida que quien invita sea dueño,
// y después se envía el correo. Si el correo falla, la invitación ya quedó guardada.
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { sendMemberEmail } from "@/lib/mailer";

type Result = { message?: string; error?: string };

export async function inviteMember(
  companyId: string,
  email: string,
  role: "accountant" | "viewer",
): Promise<Result> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { error: "Debes iniciar sesión" };
  }

  const { data, error } = await supabase.rpc("invite_member", {
    p_company_id: companyId,
    p_email: email,
    p_role: role,
  });
  if (error) {
    return { error: error.message };
  }

  const message = String(data);
  const pending = message.startsWith("Invitación");

  const { data: company } = await supabase.from("companies").select("name").eq("id", companyId).single();

  try {
    await sendMemberEmail({
      to: email.trim().toLowerCase(),
      companyName: company?.name ?? "tu empresa",
      role,
      inviterEmail: userData.user.email ?? "Un dueño de empresa",
      pending,
    });
    return { message: `${message} Correo enviado a ${email}.` };
  } catch (mailError) {
    console.error("Error enviando correo de invitación:", mailError);
    return { message: `${message} Pero no se pudo enviar el correo; avísale a la persona manualmente.` };
  }
}
