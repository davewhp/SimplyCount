-- Planes y suscripciones de todas las herramientas Simply (SimplyCount es la base).
-- Se eligen en EcoSimply. Periodos: 3 meses, 6 meses o 1 año (el año paga 10 meses: 2 gratis).
-- Toda suscripción empieza con 14 días de prueba; el cobro en línea se conecta después.

create table if not exists public.simply_planes (
  id          text primary key,
  producto    text not null check (producto in ('count', 'rest', 'buildings')),
  nombre      text not null,
  para        text not null,
  precio_mes  integer not null check (precio_mes >= 0),
  empresas    integer not null default 1,
  incluye_count_base boolean not null default false,
  orden       integer not null default 0,
  activo      boolean not null default true
);

alter table public.simply_planes enable row level security;
drop policy if exists "planes visibles" on public.simply_planes;
create policy "planes visibles" on public.simply_planes for select to anon, authenticated using (activo);
revoke insert, update, delete on public.simply_planes from anon, authenticated;
grant select on public.simply_planes to anon, authenticated;

insert into public.simply_planes (id, producto, nombre, para, precio_mes, empresas, incluye_count_base, orden) values
  ('count-personal',     'count',     'Personal',        'Tu declaración de renta y tus finanzas personales', 19000, 1, false, 10),
  ('count-emprendedor',  'count',     'Emprendedor',     'Una empresa que empieza: ventas, compras e informes', 49000, 1, false, 20),
  ('count-empresa',      'count',     'Empresa',         'Todos los módulos: inventario, nómina e impuestos',  89000, 1, false, 30),
  ('count-contador',     'count',     'Contador',        'Hasta 10 empresas de tus clientes en una cuenta',   149000, 10, false, 40),
  ('rest-local',         'rest',      'Restaurante',     'Un local con una caja; cada caja adicional suma',     79000, 1, true, 50),
  ('build-arriendos',    'buildings', 'Arriendos',       'Hasta 10 contratos de arriendo',                     39000, 1, true, 60),
  ('build-50',           'buildings', 'Conjunto pequeño','Hasta 50 unidades',                                  69000, 1, true, 70),
  ('build-200',          'buildings', 'Conjunto mediano','De 51 a 200 unidades',                              129000, 1, true, 80),
  ('build-grande',       'buildings', 'Conjunto grande', 'Más de 200 unidades',                               199000, 1, true, 90)
on conflict (id) do update set producto = excluded.producto, nombre = excluded.nombre, para = excluded.para,
  precio_mes = excluded.precio_mes, empresas = excluded.empresas, incluye_count_base = excluded.incluye_count_base, orden = excluded.orden;

-- Caja adicional de SimplyRest: precio por mes, se suma al plan
create table if not exists public.simply_adicionales (
  id         text primary key,
  plan_id    text not null references public.simply_planes(id),
  nombre     text not null,
  precio_mes integer not null check (precio_mes >= 0)
);
alter table public.simply_adicionales enable row level security;
drop policy if exists "adicionales visibles" on public.simply_adicionales;
create policy "adicionales visibles" on public.simply_adicionales for select to anon, authenticated using (true);
revoke insert, update, delete on public.simply_adicionales from anon, authenticated;
grant select on public.simply_adicionales to anon, authenticated;
insert into public.simply_adicionales (id, plan_id, nombre, precio_mes) values ('rest-caja', 'rest-local', 'Caja adicional', 29000)
on conflict (id) do update set precio_mes = excluded.precio_mes, nombre = excluded.nombre;

-- Precio de un periodo: 3 meses = 3, 6 meses = 6, 1 año = 10 meses
create or replace function public.simply_meses_a_pagar(p_meses integer)
returns integer language sql immutable set search_path = public as $$
  select case p_meses when 3 then 3 when 6 then 6 when 12 then 10 end;
$$;

do $$ begin
  create type public.simply_estado as enum ('prueba', 'pendiente_pago', 'activa', 'vencida', 'cancelada');
exception when duplicate_object then null; end $$;

create table if not exists public.simply_suscripciones (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  plan_id       text not null references public.simply_planes(id),
  producto      text not null,
  meses         integer not null check (meses in (3, 6, 12)),
  cajas_extra   integer not null default 0 check (cajas_extra between 0 and 20),
  valor         integer not null check (valor >= 0),
  estado        public.simply_estado not null default 'prueba',
  prueba_hasta  date not null default (current_date + 14),
  vence         date,
  pasarela_ref  text,
  creado_en     timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists simply_suscripciones_user on public.simply_suscripciones (user_id);
-- Una suscripción vigente por producto y por persona
create unique index if not exists simply_suscripciones_una_por_producto
  on public.simply_suscripciones (user_id, producto) where estado in ('prueba', 'pendiente_pago', 'activa');

alter table public.simply_suscripciones enable row level security;
drop policy if exists "ver mis suscripciones" on public.simply_suscripciones;
create policy "ver mis suscripciones" on public.simply_suscripciones for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.platform_admins a where a.user_id = auth.uid()));
revoke insert, update, delete on public.simply_suscripciones from anon, authenticated;
revoke all on public.simply_suscripciones from anon;
grant select on public.simply_suscripciones to authenticated;

-- Elegir (o cambiar) el plan de un producto. Calcula el valor en el servidor: nadie puede poner su propio precio.
create or replace function public.simply_elegir_plan(p_plan text, p_meses integer, p_cajas_extra integer default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_plan public.simply_planes;
  v_extra integer := 0;
  v_cajas integer := greatest(coalesce(p_cajas_extra, 0), 0);
  v_valor integer;
  v_id uuid;
  v_actual public.simply_suscripciones;
begin
  if auth.uid() is null then raise exception 'Inicia sesión para elegir un plan'; end if;
  if p_meses not in (3, 6, 12) then raise exception 'Elige 3 meses, 6 meses o 1 año'; end if;
  select * into v_plan from public.simply_planes where id = p_plan and activo;
  if not found then raise exception 'Ese plan no existe'; end if;
  if v_cajas > 20 then raise exception 'Máximo 20 cajas adicionales'; end if;
  if v_plan.id = 'rest-local' then
    select precio_mes into v_extra from public.simply_adicionales where id = 'rest-caja';
  else
    v_cajas := 0;
  end if;
  v_valor := (v_plan.precio_mes + v_cajas * coalesce(v_extra, 0)) * public.simply_meses_a_pagar(p_meses);

  select * into v_actual from public.simply_suscripciones
   where user_id = auth.uid() and producto = v_plan.producto and estado in ('prueba', 'pendiente_pago', 'activa')
   for update;

  if found then
    -- Cambia de plan: si ya está activa (pagada) el cambio queda pendiente de pago; si está en prueba, sigue la prueba
    update public.simply_suscripciones
       set plan_id = v_plan.id, meses = p_meses, cajas_extra = v_cajas, valor = v_valor,
           estado = case when v_actual.estado = 'activa' then 'activa'::public.simply_estado else v_actual.estado end,
           actualizado_en = now()
     where id = v_actual.id
     returning id into v_id;
  else
    insert into public.simply_suscripciones (user_id, plan_id, producto, meses, cajas_extra, valor)
    values (auth.uid(), v_plan.id, v_plan.producto, p_meses, v_cajas, v_valor)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.simply_elegir_plan(text, integer, integer) from public, anon;
grant execute on function public.simply_elegir_plan(text, integer, integer) to authenticated;

-- Cancelar mi suscripción de un producto
create or replace function public.simply_cancelar(p_producto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  update public.simply_suscripciones set estado = 'cancelada', actualizado_en = now()
   where user_id = auth.uid() and producto = p_producto and estado in ('prueba', 'pendiente_pago', 'activa');
end;
$$;
revoke execute on function public.simply_cancelar(text) from public, anon;
grant execute on function public.simply_cancelar(text) to authenticated;

-- Empresas permitidas: el plan Contador da 10; los demás, 1 más las empresas adicionales compradas (máximo 3)
create or replace function public.my_company_quota()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'allowed', greatest(
      least(1 + coalesce((select q.extra_slots from public.user_company_quota q where q.user_id = auth.uid()), 0), 3),
      coalesce((select max(p.empresas) from public.simply_suscripciones s join public.simply_planes p on p.id = s.plan_id
                 where s.user_id = auth.uid() and s.producto = 'count' and s.estado in ('prueba', 'activa')), 0)
    ),
    'used', (select count(*) from public.companies c where c.created_by = auth.uid())
  );
$$;
revoke execute on function public.my_company_quota() from public, anon;
grant execute on function public.my_company_quota() to authenticated;

create or replace function public.create_company(p_name text, p_nit text)
returns uuid language plpgsql security definer set search_path = public as $$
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
    if allowed >= 10 then
      raise exception 'Ya llegaste al máximo de % empresas de tu plan.', allowed;
    end if;
    raise exception 'Ya usaste las % empresas permitidas en tu cuenta. Con el plan Contador puedes llevar hasta 10.', allowed;
  end if;
  insert into public.companies (name, nit, created_by)
  values (trim(p_name), trim(p_nit), auth.uid())
  returning id into new_id;
  insert into public.memberships (company_id, user_id, role)
  values (new_id, auth.uid(), 'owner');
  return new_id;
end;
$$;
