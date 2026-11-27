"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { inviteMember } from "./actions";

type Role = "owner" | "accountant" | "viewer";
type Member = { user_id: string; email: string; role: Role };
type Invitation = { id: string; email: string; role: "accountant" | "viewer" };

const ROLE_LABEL: Record<Role, string> = {
  owner: "Dueño",
  accountant: "Contador",
  viewer: "Lector",
};
const ROLE_HELP: Record<"accountant" | "viewer", string> = {
  accountant: "Registra asientos, ingresos y egresos, concilia y anula.",
  viewer: "Solo consulta reportes y movimientos.",
};

export default function MiembrosClient({ companyId }: { companyId: string }) {
  const [me, setMe] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"accountant" | "viewer">("accountant");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const myRole = members.find((m) => m.user_id === me)?.role ?? null;
  const isOwner = myRole === "owner";

  // Solo consulta datos; el estado se actualiza en quien llama, después del await
  async function fetchData() {
    const supabase = createSupabaseBrowserClient();
    const [userRes, mem, inv] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("list_company_members", { p_company_id: companyId }),
      supabase.from("company_invitations").select("id, email, role").eq("company_id", companyId).order("email"),
    ]);
    return { userId: userRes.data.user?.id ?? null, mem, inv };
  }

  function apply(result: Awaited<ReturnType<typeof fetchData>>) {
    if (result.mem.error) {
      setError(result.mem.error.message);
      return;
    }
    setMe(result.userId);
    setMembers((result.mem.data as Member[]) ?? []);
    setInvitations((result.inv.data as Invitation[]) ?? []);
  }

  async function load() {
    apply(await fetchData());
  }

  useEffect(() => {
    let active = true;
    fetchData().then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
    // fetchData y apply dependen solo de companyId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  async function handleInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);
    const result = await inviteMember(companyId, email, role);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setStatus(result.message ?? "Invitación enviada.");
    setEmail("");
    load();
  }

  async function handleRoleChange(userId: string, newRole: "accountant" | "viewer") {
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("set_member_role", {
      p_company_id: companyId,
      p_user_id: userId,
      p_role: newRole,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus("Rol actualizado.");
    load();
  }

  async function handleRemove(userId: string, mail: string) {
    if (!window.confirm(`¿Quitar a ${mail} de esta empresa?`)) return;
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcError } = await supabase.rpc("remove_member", {
      p_company_id: companyId,
      p_user_id: userId,
    });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setStatus("Miembro quitado.");
    load();
  }

  async function handleCancelInvitation(id: string) {
    setError(null);
    setStatus(null);
    const supabase = createSupabaseBrowserClient();
    const { error: delError } = await supabase.from("company_invitations").delete().eq("id", id);
    if (delError) {
      setError(delError.message);
      return;
    }
    setStatus("Invitación cancelada.");
    load();
  }

  return (
    <main className="sc-page gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl">Usuarios de la empresa</h1>
        <p className="text-sm text-gray-600">
          El dueño invita personas por correo y les asigna un rol. Si la persona aún no tiene cuenta, la invitación
          se activa cuando confirme su correo.
        </p>
      </header>

      {isOwner && (
        <section className="sc-card flex flex-col gap-4">
          <h2 className="text-xl">Invitar usuario</h2>
          <form onSubmit={handleInvite} className="grid gap-4 md:grid-cols-[1fr_200px_auto] md:items-end">
            <label className="flex flex-col gap-1 text-sm">
              Correo
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="sc-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Rol
              <select value={role} onChange={(e) => setRole(e.target.value as "accountant" | "viewer")} className="sc-input">
                <option value="accountant">Contador</option>
                <option value="viewer">Lector</option>
              </select>
            </label>
            <button type="submit" disabled={busy} className="sc-btn-primary">
              {busy ? "Enviando..." : "Invitar"}
            </button>
          </form>
          <p className="text-sm text-gray-600">
            <strong>Contador:</strong> {ROLE_HELP.accountant} <br />
            <strong>Lector:</strong> {ROLE_HELP.viewer}
          </p>
        </section>
      )}

      {status && <p className="text-green-700">{status}</p>}
      {error && <p className="text-red-700">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Miembros</h2>
        <div className="sc-card sc-table-box p-0">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Correo</th>
                <th className="text-left">Rol</th>
                {isOwner && <th className="text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id}>
                  <td>
                    {m.email}
                    {m.user_id === me && <span className="sc-tag ml-2">Tú</span>}
                  </td>
                  <td>
                    {isOwner && m.role !== "owner" ? (
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.user_id, e.target.value as "accountant" | "viewer")}
                        className="sc-input"
                      >
                        <option value="accountant">Contador</option>
                        <option value="viewer">Lector</option>
                      </select>
                    ) : (
                      ROLE_LABEL[m.role]
                    )}
                  </td>
                  {isOwner && (
                    <td className="text-right">
                      {m.role !== "owner" && (
                        <button type="button" onClick={() => handleRemove(m.user_id, m.email)} className="sc-btn text-sm">
                          Quitar
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {isOwner && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl">Invitaciones pendientes</h2>
          {invitations.length === 0 ? (
            <p className="text-gray-600">No hay invitaciones pendientes.</p>
          ) : (
            <div className="sc-card sc-table-box p-0">
              <table className="w-full text-sm">
                <tbody>
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td>{inv.email}</td>
                      <td>{ROLE_LABEL[inv.role]}</td>
                      <td className="text-right">
                        <button type="button" onClick={() => handleCancelInvitation(inv.id)} className="sc-btn text-sm">
                          Cancelar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
