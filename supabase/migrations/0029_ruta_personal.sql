-- SimplyCount: ruta de contabilidad personal.
--
-- La cuenta personal lleva sus ingresos y sus facturas electrónicas y sabe si debe declarar renta. Nada de
-- esto crea asientos contables: son registros de la persona que lee la pantalla «Mi renta».
--   · personal_profiles: si tiene RUT y si es responsable de IVA.
--   · personal_incomes: ingresos que no llegan con factura (salario, arriendo…), con el valor del año y si
--     ya tiene el soporte (certificado 220, contrato…).
--   · personal_invoices: facturas electrónicas leídas de los XML o ZIP. Las que la persona emite cuentan
--     como ingreso; las que le emiten, como compra; si su documento no aparece, quedan por revisar.
--   · personal_renta_inputs: lo que la persona indica para la renta de cada año (patrimonio bruto,
--     consignaciones y consumos con tarjeta de crédito).
-- Además, los topes de tarjeta, compras y consignaciones pasan a ser parámetros tributarios con fecha,
-- como los de ingresos y patrimonio, y la cuenta personal puede quedar sin módulos de negocio.

set search_path = public, extensions;

-- 1. Fecha y autor del último cambio -----------------------------------------------------------------

create or replace function public.personal_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- 2. Perfil personal ----------------------------------------------------------------------------------

create table if not exists public.personal_profiles (
  company_id uuid primary key references public.companies (id) on delete cascade,
  has_rut boolean,
  iva_responsible boolean,
  updated_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  -- Sin RUT no se puede ser responsable de IVA en la app
  check (has_rut is true or iva_responsible is not true)
);
drop trigger if exists personal_profiles_touch on public.personal_profiles;
create trigger personal_profiles_touch before update on public.personal_profiles
  for each row execute function public.personal_touch();

alter table public.personal_profiles enable row level security;
drop policy if exists "miembros ven el perfil personal" on public.personal_profiles;
create policy "miembros ven el perfil personal" on public.personal_profiles
  for select using (public.is_member(company_id));
drop policy if exists "contador crea el perfil personal" on public.personal_profiles;
create policy "contador crea el perfil personal" on public.personal_profiles
  for insert with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador cambia el perfil personal" on public.personal_profiles;
create policy "contador cambia el perfil personal" on public.personal_profiles
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

-- 3. Ingresos que no llegan con factura ----------------------------------------------------------------

create table if not exists public.personal_incomes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  origin text not null check (origin in ('salario', 'honorarios', 'arriendo', 'pension', 'rendimientos', 'dividendos', 'otro')),
  payer text not null check (length(trim(payer)) between 1 and 160),
  amount numeric(16, 2) not null check (amount > 0),
  has_support boolean not null default false,
  note text check (note is null or length(note) <= 300),
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists personal_incomes_company_year on public.personal_incomes (company_id, year);

alter table public.personal_incomes enable row level security;
drop policy if exists "miembros ven los ingresos personales" on public.personal_incomes;
create policy "miembros ven los ingresos personales" on public.personal_incomes
  for select using (public.is_member(company_id));
drop policy if exists "contador crea ingresos personales" on public.personal_incomes;
create policy "contador crea ingresos personales" on public.personal_incomes
  for insert with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador cambia ingresos personales" on public.personal_incomes;
create policy "contador cambia ingresos personales" on public.personal_incomes
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador elimina ingresos personales" on public.personal_incomes;
create policy "contador elimina ingresos personales" on public.personal_incomes
  for delete using (public.is_member(company_id, 'accountant'));

-- 4. Facturas electrónicas leídas de los XML o ZIP --------------------------------------------------------

create table if not exists public.personal_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  cufe text not null check (length(cufe) between 8 and 200),
  doc_type text not null default 'factura' check (doc_type in ('factura', 'nota_credito', 'nota_debito', 'documento_soporte')),
  kind text not null check (kind in ('ingreso', 'compra', 'revisar', 'descartada')),
  number text check (number is null or length(number) <= 60),
  issue_date date not null,
  issuer_id text check (issuer_id is null or length(issuer_id) <= 30),
  issuer_name text check (issuer_name is null or length(issuer_name) <= 300),
  customer_id text check (customer_id is null or length(customer_id) <= 30),
  customer_name text check (customer_name is null or length(customer_name) <= 300),
  currency text not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(16, 2) not null default 0 check (subtotal >= 0),
  taxes numeric(16, 2) not null default 0 check (taxes >= 0),
  total numeric(16, 2) not null default 0 check (total >= 0),
  category text not null default 'otros' check (category in (
    'alimentacion', 'salud', 'educacion', 'vivienda', 'servicios', 'transporte', 'vestuario', 'tecnologia', 'entretenimiento', 'otros')),
  description text check (description is null or length(description) <= 500),
  file_name text check (file_name is null or length(file_name) <= 200),
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (company_id, cufe)
);
create index if not exists personal_invoices_company_date on public.personal_invoices (company_id, issue_date);

alter table public.personal_invoices enable row level security;
drop policy if exists "miembros ven las facturas personales" on public.personal_invoices;
create policy "miembros ven las facturas personales" on public.personal_invoices
  for select using (public.is_member(company_id));
drop policy if exists "contador sube facturas personales" on public.personal_invoices;
create policy "contador sube facturas personales" on public.personal_invoices
  for insert with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador cambia facturas personales" on public.personal_invoices;
create policy "contador cambia facturas personales" on public.personal_invoices
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador elimina facturas personales" on public.personal_invoices;
create policy "contador elimina facturas personales" on public.personal_invoices
  for delete using (public.is_member(company_id, 'accountant'));

-- 5. Lo que la persona indica para la renta de cada año ----------------------------------------------------

create table if not exists public.personal_renta_inputs (
  company_id uuid not null references public.companies (id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  patrimonio_bruto numeric(16, 2) check (patrimonio_bruto >= 0),
  consignaciones numeric(16, 2) check (consignaciones >= 0),
  consumos_tarjeta numeric(16, 2) check (consumos_tarjeta >= 0),
  updated_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (company_id, year)
);
drop trigger if exists personal_renta_inputs_touch on public.personal_renta_inputs;
create trigger personal_renta_inputs_touch before update on public.personal_renta_inputs
  for each row execute function public.personal_touch();

alter table public.personal_renta_inputs enable row level security;
drop policy if exists "miembros ven los datos de renta" on public.personal_renta_inputs;
create policy "miembros ven los datos de renta" on public.personal_renta_inputs
  for select using (public.is_member(company_id));
drop policy if exists "contador crea los datos de renta" on public.personal_renta_inputs;
create policy "contador crea los datos de renta" on public.personal_renta_inputs
  for insert with check (public.is_member(company_id, 'accountant'));
drop policy if exists "contador cambia los datos de renta" on public.personal_renta_inputs;
create policy "contador cambia los datos de renta" on public.personal_renta_inputs
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

-- 6. La cuenta personal es persona natural -------------------------------------------------------------------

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

  update public.companies
     set purpose = p_purpose,
         person_type = case when p_purpose = 'personal' then 'natural' else person_type end
   where id = p_company_id;
  return p_purpose;
end;
$$;

revoke all on function public.set_company_purpose(uuid, text) from public, anon;
grant execute on function public.set_company_purpose(uuid, text) to authenticated;

-- 7. Tu panel: la cuenta personal puede quedar sin módulos de negocio (modules en null) -------------------------

create or replace function public.set_company_modules(p_company_id uuid, p_modules text[], p_person_type text default null)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mods text[];
  v_type text := nullif(lower(trim(coalesce(p_person_type, ''))), '');
  v_done boolean;
  v_personal boolean;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'Solo el dueño o el contador pueden cambiar los módulos de la empresa';
  end if;
  v_mods := array(select distinct trim(k) from unnest(coalesce(p_modules, '{}'::text[])) k where trim(k) <> '');
  if exists (select 1 from unnest(v_mods) k
              where k <> all (array['ventas', 'compras', 'inventario', 'tesoreria', 'nomina', 'rentabilidad', 'impuestos', 'fe', 'contabilidad', 'conciliacion'])) then
    raise exception 'Uno de los módulos no existe';
  end if;
  if v_type is not null and v_type not in ('juridica', 'natural') then
    raise exception 'Escoge si la empresa es persona jurídica o persona natural';
  end if;
  select tax_profile_completed_at is not null, coalesce(purpose = 'personal', false)
    into v_done, v_personal
    from public.companies where id = p_company_id;
  if cardinality(v_mods) = 0 then
    if not v_personal then
      raise exception 'Escoge al menos un módulo';
    end if;
    -- En la cuenta personal, sin módulos de negocio: solo Ingresos y facturas y Mi renta
    v_mods := null;
  end if;

  perform set_config('simplycount.modules', 'on', true);
  update public.companies
     set modules = v_mods,
         person_type = case when v_type is not null and not v_done then v_type else person_type end
   where id = p_company_id
  returning modules into v_mods;
  perform set_config('simplycount.modules', 'off', true);
  return coalesce(v_mods, '{}'::text[]);
end;
$$;

revoke all on function public.set_company_modules(uuid, text[], text) from public, anon;
grant execute on function public.set_company_modules(uuid, text[], text) to authenticated;

-- 8. Topes de tarjeta, compras y consignaciones como parámetros tributarios -----------------------------------

create or replace function public.tax_param_label(p_key text)
returns text
language sql
immutable
as $$
  select case p_key
    when 'uvt' then 'la UVT'
    when 'smmlv' then 'el salario mínimo'
    when 'aux_transporte' then 'el auxilio de transporte'
    when 'ret_compras_base_uvt' then 'la base de retención por compras'
    when 'ret_compras_tarifa' then 'la tarifa de retención por compras'
    when 'ret_servicios_base_uvt' then 'la base de retención por servicios'
    when 'ret_servicios_tarifa' then 'la tarifa de retención por servicios'
    when 'ret_honorarios_base_uvt' then 'la base de retención por honorarios'
    when 'ret_honorarios_tarifa' then 'la tarifa de retención por honorarios'
    when 'ret_arrendamientos_base_uvt' then 'la base de retención por arrendamientos'
    when 'ret_arrendamientos_tarifa' then 'la tarifa de retención por arrendamientos'
    when 'renta_tope_ingresos_uvt' then 'el tope de ingresos para declarar renta'
    when 'renta_tope_patrimonio_uvt' then 'el tope de patrimonio para declarar renta'
    when 'renta_tope_tarjeta_uvt' then 'el tope de consumos con tarjeta de crédito para declarar renta'
    when 'renta_tope_compras_uvt' then 'el tope de compras y consumos para declarar renta'
    when 'renta_tope_consignaciones_uvt' then 'el tope de consignaciones e inversiones para declarar renta'
  end;
$$;

create or replace function public.tax_check_value(p_key text, p_value numeric)
returns void
language plpgsql
immutable
as $$
declare
  lo numeric;
  hi numeric;
begin
  if p_value is null then
    raise exception 'Escribe el valor';
  end if;
  select l, h into lo, hi from (values
    ('uvt', 20000, 500000),
    ('smmlv', 500000, 20000000),
    ('aux_transporte', 50000, 3000000)
  ) as t (k, l, h) where k = p_key;
  if lo is null then
    if p_key like 'ret\_%\_base\_uvt' then lo := 0; hi := 1000;
    elsif p_key like 'ret\_%\_tarifa' then lo := 0; hi := 50;
    elsif p_key like 'renta\_tope\_%\_uvt' then lo := 100; hi := 100000;
    end if;
  end if;
  if p_value < lo or p_value > hi then
    raise exception 'El valor de % parece errado: debe estar entre % y %. Revisa si sobra o falta un cero.',
      public.tax_param_label(p_key), lo, hi;
  end if;
end;
$$;

insert into public.tax_parameters (key, valid_from, valid_to, value, status, source_title, source_url, note, approved_at)
select k, date '2024-01-01', null, 1400, 'vigente', 'Estatuto Tributario, artículo 594-3', null, 'Carga inicial (migración 0029)', now()
  from unnest(array['renta_tope_tarjeta_uvt', 'renta_tope_compras_uvt', 'renta_tope_consignaciones_uvt']) as k
 where not exists (select 1 from public.tax_parameters p where p.key = k);

notify pgrst, 'reload schema';
