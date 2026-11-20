-- SimplyCount: cuota de empresas por cuenta.
-- Regla: 1 empresa gratis; las adicionales se compran a 50.000 COP cada una;
-- máximo 3 empresas por cuenta (es decir, como máximo 2 adicionales compradas).

alter table public.user_company_quota
  drop constraint if exists user_company_quota_extra_slots_check;
alter table public.user_company_quota
  add constraint user_company_quota_extra_slots_check check (extra_slots between 0 and 2);

create or replace function public.my_company_quota()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'allowed', least(1 + coalesce((select q.extra_slots from public.user_company_quota q where q.user_id = auth.uid()), 0), 3),
    'used',    (select count(*) from public.companies c where c.created_by = auth.uid())
  );
$$;

create or replace function public.create_company(p_name text, p_nit text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id  uuid;
  allowed integer;
  used    integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear una empresa';
  end if;

  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_nit), '') = '' then
    raise exception 'Nombre y NIT son obligatorios';
  end if;

  allowed := (public.my_company_quota() ->> 'allowed')::integer;
  used    := (public.my_company_quota() ->> 'used')::integer;
  if used >= allowed then
    if allowed >= 3 then
      raise exception 'Ya llegaste al máximo de 3 empresas por cuenta.';
    end if;
    raise exception 'Ya usaste las % empresas permitidas en tu cuenta. Cada empresa adicional cuesta 50.000 COP (pago único).', allowed;
  end if;

  insert into public.companies (name, nit, created_by)
  values (trim(p_name), trim(p_nit), auth.uid())
  returning id into new_id;

  insert into public.memberships (company_id, user_id, role)
  values (new_id, auth.uid(), 'owner');

  return new_id;
end;
$$;

revoke all on function public.create_company(text, text) from public;
grant execute on function public.create_company(text, text) to authenticated;
