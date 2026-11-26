-- SimplyCount: propósito de la cuenta al registrarse (contabilidad personal o negocio).
-- Define qué pasos muestra el asistente. No cambia los asientos existentes.

alter table public.companies
  add column if not exists purpose text
  check (purpose in ('personal', 'negocio'));

create or replace function public.set_company_purpose(p_company_id uuid, p_purpose text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cambiar esta cuenta';
  end if;

  if p_purpose not in ('personal', 'negocio') then
    raise exception 'Escoge contabilidad personal o negocio';
  end if;

  update public.companies set purpose = p_purpose where id = p_company_id;
  return p_purpose;
end;
$$;

revoke all on function public.set_company_purpose(uuid, text) from public;
grant execute on function public.set_company_purpose(uuid, text) to authenticated;
