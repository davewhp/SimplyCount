-- Para crear una cuenta Simply hay que elegir un plan (en EcoSimply). La regla vive en la base:
-- aplica aunque alguien llame a Supabase directamente.
-- Excepción: quien fue invitado a una empresa, un restaurante o un edificio puede crear su cuenta sin plan
-- (los contadores, meseros, porteros y demás miembros del equipo no pagan).
-- El plan llega en los datos del registro: options.data = { plan, meses, cajas_extra }.

-- Invitaciones de SimplyBuildings (antes solo se podía agregar a quien ya tenía cuenta)
create table if not exists public.sb_invitaciones (
  id             uuid primary key default gen_random_uuid(),
  copropiedad_id uuid not null references public.sb_copropiedades(id) on delete cascade,
  email          text not null,
  rol            public.sb_rol not null,
  creado_por     uuid references auth.users(id) on delete set null,
  creado_en      timestamptz not null default now(),
  unique (copropiedad_id, email)
);
alter table public.sb_invitaciones enable row level security;
drop policy if exists "ver invitaciones de mi cuenta" on public.sb_invitaciones;
create policy "ver invitaciones de mi cuenta" on public.sb_invitaciones for select to authenticated
  using (public.sb_es_miembro(copropiedad_id));
revoke all on public.sb_invitaciones from anon;
revoke insert, update, delete on public.sb_invitaciones from authenticated;
grant select on public.sb_invitaciones to authenticated;

-- Agregar a alguien: si ya tiene cuenta entra de una vez; si no, queda invitado y entra al crear su cuenta
create or replace function public.sb_agregar_miembro(p_cuenta uuid, p_correo text, p_rol public.sb_rol)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid;
  v_correo text := lower(trim(coalesce(p_correo, '')));
begin
  perform public.sb_exigir(p_cuenta, array['administrador']::public.sb_rol[]);
  if v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  select id into v_usuario from auth.users where lower(email) = v_correo;
  if v_usuario is null then
    insert into public.sb_invitaciones (copropiedad_id, email, rol, creado_por)
    values (p_cuenta, v_correo, p_rol, auth.uid())
    on conflict (copropiedad_id, email) do update set rol = excluded.rol;
    return;
  end if;
  insert into public.sb_miembros (copropiedad_id, usuario_id, rol) values (p_cuenta, v_usuario, p_rol)
  on conflict (copropiedad_id, usuario_id) do update set rol = excluded.rol;
end;
$$;

-- ¿Este correo tiene una invitación pendiente en alguna herramienta Simply?
create or replace function public.simply_correo_invitado(p_correo text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_invitations where email = lower(p_correo))
      or exists (select 1 from public.sr_invitaciones where email = lower(p_correo))
      or exists (select 1 from public.sb_invitaciones where email = lower(p_correo));
$$;
revoke execute on function public.simply_correo_invitado(text) from public, anon, authenticated;

-- Antes de crear la cuenta: exige un plan válido o una invitación
create or replace function public.simply_exigir_plan_al_registrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_plan text := new.raw_user_meta_data ->> 'plan';
  v_meses text := new.raw_user_meta_data ->> 'meses';
begin
  if v_plan is not null and v_meses in ('3', '6', '12')
     and exists (select 1 from public.simply_planes where id = v_plan and activo) then
    return new;
  end if;
  if public.simply_correo_invitado(new.email) then
    return new;
  end if;
  raise exception 'SIMPLY_SIN_PLAN: para crear una cuenta primero elige un plan en EcoSimply'
    using errcode = 'P0001';
end;
$$;

-- Después de crear la cuenta: deja el plan en prueba gratis
create or replace function public.simply_plan_al_registrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_plan public.simply_planes;
  v_meses integer;
  v_cajas integer := 0;
  v_extra integer := 0;
begin
  select * into v_plan from public.simply_planes where id = new.raw_user_meta_data ->> 'plan' and activo;
  if not found then return new; end if;
  v_meses := (new.raw_user_meta_data ->> 'meses')::integer;
  if v_meses not in (3, 6, 12) then return new; end if;
  if v_plan.id = 'rest-local' then
    v_cajas := least(greatest(coalesce((new.raw_user_meta_data ->> 'cajas_extra')::integer, 0), 0), 20);
    select precio_mes into v_extra from public.simply_adicionales where id = 'rest-caja';
  end if;
  insert into public.simply_suscripciones (user_id, plan_id, producto, meses, cajas_extra, valor)
  values (new.id, v_plan.id, v_plan.producto, v_meses, v_cajas,
          (v_plan.precio_mes + v_cajas * coalesce(v_extra, 0)) * public.simply_meses_a_pagar(v_meses));
  return new;
exception when others then
  -- Nunca impedir el registro por un dato raro en el plan: la persona puede elegirlo luego en EcoSimply
  return new;
end;
$$;

-- Al confirmar el correo, entra a los edificios donde la invitaron
create or replace function public.sb_aceptar_invitaciones_al_confirmar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    insert into public.sb_miembros (copropiedad_id, usuario_id, rol)
    select i.copropiedad_id, new.id, i.rol from public.sb_invitaciones i where i.email = lower(new.email)
    on conflict (copropiedad_id, usuario_id) do nothing;
    delete from public.sb_invitaciones where email = lower(new.email);
  end if;
  return new;
end;
$$;

revoke execute on function public.simply_exigir_plan_al_registrar() from public, anon, authenticated;
revoke execute on function public.simply_plan_al_registrar() from public, anon, authenticated;
revoke execute on function public.sb_aceptar_invitaciones_al_confirmar() from public, anon, authenticated;

drop trigger if exists simply_exigir_plan on auth.users;
create trigger simply_exigir_plan before insert on auth.users
  for each row execute function public.simply_exigir_plan_al_registrar();

drop trigger if exists simply_plan_inicial on auth.users;
create trigger simply_plan_inicial after insert on auth.users
  for each row execute function public.simply_plan_al_registrar();

drop trigger if exists sb_invitaciones_al_confirmar on auth.users;
create trigger sb_invitaciones_al_confirmar after insert or update of email_confirmed_at on auth.users
  for each row execute function public.sb_aceptar_invitaciones_al_confirmar();
