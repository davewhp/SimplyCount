-- SimplyCount: miembros de una empresa con roles.
--   dueño:    administra la empresa, invita usuarios y cambia roles.
--   contador: registra asientos, ingresos y egresos, concilia y anula.
--   lector:   solo consulta.
-- Si el correo invitado ya tiene cuenta confirmada, se agrega de inmediato.
-- Si no, la invitación queda pendiente y se activa al confirmar la cuenta.

-- 1) Invitaciones pendientes
create table public.company_invitations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  email       text not null,
  role        public.company_role not null,
  invited_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now(),
  unique (company_id, email),
  check (role in ('accountant', 'viewer')),
  check (email = lower(email))
);

alter table public.company_invitations enable row level security;
create policy "dueño ve invitaciones" on public.company_invitations
  for select using (public.is_member(company_id, 'owner'));
create policy "dueño cancela invitaciones" on public.company_invitations
  for delete using (public.is_member(company_id, 'owner'));

-- 2) Invitar (o cambiar el rol de una invitación existente)
create or replace function public.invite_member(
  p_company_id uuid,
  p_email      text,
  p_role       public.company_role
)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  mail   text := lower(trim(coalesce(p_email, '')));
  target uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede invitar usuarios';
  end if;
  if mail = '' or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Correo no válido';
  end if;
  if p_role not in ('accountant', 'viewer') then
    raise exception 'El rol debe ser contador o lector';
  end if;
  if mail = (select lower(email) from auth.users where id = auth.uid()) then
    raise exception 'Ya eres dueño de esta empresa';
  end if;

  select id into target from auth.users
   where lower(email) = mail and email_confirmed_at is not null;

  if target is not null then
    if exists (select 1 from public.memberships m
                where m.company_id = p_company_id and m.user_id = target and m.role = 'owner') then
      raise exception 'Ese usuario ya es dueño de la empresa';
    end if;
    insert into public.memberships (company_id, user_id, role)
    values (p_company_id, target, p_role)
    on conflict (company_id, user_id) do update set role = excluded.role;
    return 'Usuario agregado con rol ' || p_role || '.';
  end if;

  insert into public.company_invitations (company_id, email, role, invited_by)
  values (p_company_id, mail, p_role, auth.uid())
  on conflict (company_id, email) do update set role = excluded.role;
  return 'Invitación creada. Se activará cuando ese correo confirme su cuenta en SimplyCount.';
end;
$$;

-- 3) Activar las invitaciones del usuario que inició sesión (se llama al entrar al panel)
create or replace function public.accept_my_invitations()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  mail text;
  inv  record;
  n    integer := 0;
begin
  if auth.uid() is null then
    return 0;
  end if;

  select lower(u.email) into mail from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null;
  if mail is null then
    return 0;
  end if;

  for inv in select * from public.company_invitations where email = mail loop
    insert into public.memberships (company_id, user_id, role)
    values (inv.company_id, auth.uid(), inv.role)
    on conflict (company_id, user_id) do nothing;
    delete from public.company_invitations where id = inv.id;
    n := n + 1;
  end loop;

  return n;
end;
$$;

-- 4) Lista de miembros con su correo (los correos están en auth.users, que el cliente no lee)
create or replace function public.list_company_members(p_company_id uuid)
returns table (user_id uuid, email text, role public.company_role)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null or not public.is_member(p_company_id) then
    raise exception 'Sin acceso a esta empresa';
  end if;

  return query
    select m.user_id, u.email::text, m.role
      from public.memberships m
      join auth.users u on u.id = m.user_id
     where m.company_id = p_company_id
     order by m.role, u.email;
end;
$$;

-- 5) Cambiar rol de un miembro (el dueño no cambia ni se quita a sí mismo como dueño)
create or replace function public.set_member_role(
  p_company_id uuid,
  p_user_id    uuid,
  p_role       public.company_role
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede cambiar roles';
  end if;
  if p_role not in ('accountant', 'viewer') then
    raise exception 'El rol debe ser contador o lector';
  end if;
  if exists (select 1 from public.memberships m
              where m.company_id = p_company_id and m.user_id = p_user_id and m.role = 'owner') then
    raise exception 'El rol de dueño no se puede cambiar';
  end if;

  update public.memberships set role = p_role
   where company_id = p_company_id and user_id = p_user_id;
end;
$$;

-- 6) Quitar un miembro (no se puede quitar al dueño)
create or replace function public.remove_member(p_company_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede quitar miembros';
  end if;
  if exists (select 1 from public.memberships m
              where m.company_id = p_company_id and m.user_id = p_user_id and m.role = 'owner') then
    raise exception 'No se puede quitar al dueño de la empresa';
  end if;

  delete from public.memberships
   where company_id = p_company_id and user_id = p_user_id;
end;
$$;

revoke all on function public.invite_member(uuid, text, public.company_role) from public;
revoke all on function public.accept_my_invitations() from public;
revoke all on function public.list_company_members(uuid) from public;
revoke all on function public.set_member_role(uuid, uuid, public.company_role) from public;
revoke all on function public.remove_member(uuid, uuid) from public;
grant execute on function public.invite_member(uuid, text, public.company_role) to authenticated;
grant execute on function public.accept_my_invitations() to authenticated;
grant execute on function public.list_company_members(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.company_role) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
