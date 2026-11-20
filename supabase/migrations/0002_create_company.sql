-- SimplyCount: crear una empresa y asignar al usuario como dueño, en una sola transacción.
-- Se hace con una función (RPC) y no con un INSERT directo porque, al insertar la empresa,
-- el usuario todavía no es miembro. Sin membresía, la política de lectura (RLS) bloquearía
-- el RETURNING del insert. La función corre como security definer y hace ambas cosas juntas.

create or replace function public.create_company(p_name text, p_nit text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear una empresa';
  end if;

  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_nit), '') = '' then
    raise exception 'Nombre y NIT son obligatorios';
  end if;

  insert into public.companies (name, nit, created_by)
  values (trim(p_name), trim(p_nit), auth.uid())
  returning id into new_id;

  insert into public.memberships (company_id, user_id, role)
  values (new_id, auth.uid(), 'owner');

  return new_id;
end;
$$;

-- Solo usuarios autenticados pueden llamar la función
revoke all on function public.create_company(text, text) from public;
grant execute on function public.create_company(text, text) to authenticated;
