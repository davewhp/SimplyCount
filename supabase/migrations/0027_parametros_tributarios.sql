-- SimplyCount: parámetros tributarios con fechas de vigencia.
--
-- Los valores que cambian por norma (UVT, salario mínimo, auxilio de transporte, bases y tarifas
-- de retención y topes de renta) salen del código y quedan aquí, cada uno con la fecha desde la
-- que rige, la fecha hasta la que rige (exclusiva) y la norma que lo respalda. Cada cálculo usa el
-- valor vigente en la fecha del documento. Si falta, la app se detiene: no usa el de otro año.
--
-- Solo los administradores de SimplyCount (platform_admins) agregan, aprueban o anulan valores.
-- Un valor en estado «proyecto» se muestra, pero ningún cálculo lo usa.
-- Una tarea diaria (cron de Vercel) revisa fuentes públicas y deja «cambios detectados».

-- 1. Administradores de SimplyCount ------------------------------------------------------------

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
drop policy if exists "cada usuario ve si es administrador" on public.platform_admins;
create policy "cada usuario ve si es administrador" on public.platform_admins
  for select to authenticated using (user_id = auth.uid());

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

-- 2. Parámetros con vigencia ---------------------------------------------------------------------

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
  end;
$$;

create table if not exists public.tax_parameters (
  id uuid primary key default gen_random_uuid(),
  key text not null check (public.tax_param_label(key) is not null),
  valid_from date not null,
  valid_to date, -- exclusiva; vacía = sin fecha final
  value numeric(18, 4) not null check (value >= 0),
  status text not null default 'vigente' check (status in ('proyecto', 'vigente', 'anulado')),
  source_title text not null check (length(trim(source_title)) > 0),
  source_url text check (source_url is null or source_url ~ '^https?://'),
  note text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  voided_by uuid references auth.users (id),
  voided_at timestamptz,
  check (valid_to is null or valid_to > valid_from)
);
create index if not exists tax_parameters_key_from on public.tax_parameters (key, valid_from) where status = 'vigente';

alter table public.tax_parameters enable row level security;
drop policy if exists "usuarios con sesión leen los parámetros" on public.tax_parameters;
create policy "usuarios con sesión leen los parámetros" on public.tax_parameters
  for select to authenticated using (status <> 'anulado' or public.is_platform_admin());

-- Valor vigente de un parámetro en una fecha (nulo si no hay)
create or replace function public.tax_value(p_key text, p_date date)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select value
    from public.tax_parameters
   where key = p_key
     and status = 'vigente'
     and valid_from <= p_date
     and (valid_to is null or p_date < valid_to)
   order by valid_from desc
   limit 1;
$$;

-- «a», «a y b», «a, b y c»
create or replace function public.tax_join_labels(p_labels text[])
returns text
language sql
immutable
as $$
  select case
    when cardinality(p_labels) = 0 then ''
    when cardinality(p_labels) = 1 then p_labels[1]
    else array_to_string(p_labels[1:cardinality(p_labels) - 1], ', ') || ' y ' || p_labels[cardinality(p_labels)]
  end;
$$;

-- Detiene la operación si falta alguno de los valores en esa fecha
create or replace function public.tax_require(p_date date, p_keys text[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  k text;
  missing text[] := '{}';
begin
  foreach k in array p_keys loop
    if public.tax_value(k, p_date) is null then
      missing := missing || public.tax_param_label(k);
    end if;
  end loop;
  if cardinality(missing) > 0 then
    raise exception '% % de % en SimplyCount. No calculamos con valores de otro año; te avisamos cuando quede cargado.',
      case when cardinality(missing) = 1 then 'Falta' else 'Faltan' end,
      public.tax_join_labels(missing),
      extract(year from p_date)::int;
  end if;
end;
$$;

-- 3. Freno en los documentos ------------------------------------------------------------------------
-- Una factura con retención en la fuente necesita la UVT de su fecha; una nómina, además, el
-- salario mínimo y el auxilio de transporte de su periodo. Los cambios de estado (contabilizar,
-- anular, pagar) no tocan estas columnas y no se frenan.

create or replace function public.tax_guard_sales_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(new.ret_goods, 0) + coalesce(new.ret_services, 0) + coalesce(new.ret_fees, 0) > 0 then
    perform public.tax_require(new.issue_date, array['uvt']);
  end if;
  return new;
end;
$$;
drop trigger if exists sales_invoices_tax_guard on public.sales_invoices;
create trigger sales_invoices_tax_guard
  before insert or update of issue_date, ret_goods, ret_services, ret_fees on public.sales_invoices
  for each row execute function public.tax_guard_sales_invoice();

create or replace function public.tax_guard_purchase_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(new.ret_goods, 0) + coalesce(new.ret_services, 0) + coalesce(new.ret_fees, 0) + coalesce(new.ret_rent, 0) > 0 then
    perform public.tax_require(new.issue_date, array['uvt']);
  end if;
  return new;
end;
$$;
drop trigger if exists purchase_invoices_tax_guard on public.purchase_invoices;
create trigger purchase_invoices_tax_guard
  before insert or update of issue_date, ret_goods, ret_services, ret_fees, ret_rent on public.purchase_invoices
  for each row execute function public.tax_guard_purchase_invoice();

create or replace function public.tax_guard_payroll_run()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.tax_require(new.period_end, array['uvt', 'smmlv', 'aux_transporte']);
  return new;
end;
$$;
drop trigger if exists payroll_runs_tax_guard on public.payroll_runs;
create trigger payroll_runs_tax_guard
  before insert or update of period_end on public.payroll_runs
  for each row execute function public.tax_guard_payroll_run();

-- 4. Administración de valores ---------------------------------------------------------------------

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
    ('aux_transporte', 50000, 3000000),
    ('renta_tope_ingresos_uvt', 100, 100000),
    ('renta_tope_patrimonio_uvt', 100, 100000)
  ) as t (k, l, h) where k = p_key;
  if lo is null then
    if p_key like 'ret\_%\_base\_uvt' then lo := 0; hi := 1000;
    elsif p_key like 'ret\_%\_tarifa' then lo := 0; hi := 50;
    end if;
  end if;
  if p_value < lo or p_value > hi then
    raise exception 'El valor de % parece errado: debe estar entre % y %. Revisa si sobra o falta un cero.',
      public.tax_param_label(p_key), lo, hi;
  end if;
end;
$$;

-- Cierra un valor sin fecha final que empezó antes y revisa que no se crucen fechas
create or replace function public.tax_fit_range(p_id uuid, p_key text, p_from date, p_to date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  clash record;
begin
  perform pg_advisory_xact_lock(hashtext('tax_parameters:' || p_key));
  if p_to is null then
    update public.tax_parameters
       set valid_to = p_from
     where key = p_key and status = 'vigente' and valid_to is null and valid_from < p_from
       and id is distinct from p_id;
  end if;
  select valid_from, valid_to into clash
    from public.tax_parameters
   where key = p_key and status = 'vigente' and id is distinct from p_id
     and daterange(valid_from, valid_to, '[)') && daterange(p_from, p_to, '[)')
   limit 1;
  if found then
    raise exception 'Ya hay un valor vigente de % desde el % que se cruza con esas fechas. Anúlalo o cambia las fechas.',
      public.tax_param_label(p_key), to_char(clash.valid_from, 'DD/MM/YYYY');
  end if;
end;
$$;

create or replace function public.save_tax_parameter(
  p_key text,
  p_valid_from date,
  p_valid_to date,
  p_value numeric,
  p_status text,
  p_source_title text,
  p_source_url text,
  p_note text,
  p_confirmed boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  url text := nullif(trim(coalesce(p_source_url, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Solo los administradores de SimplyCount pueden cambiar los parámetros tributarios';
  end if;
  if public.tax_param_label(p_key) is null then
    raise exception 'Ese parámetro no existe';
  end if;
  if p_status not in ('proyecto', 'vigente') then
    raise exception 'Escoge si el valor está vigente o es un proyecto';
  end if;
  if p_valid_from is null or (p_valid_to is not null and p_valid_to <= p_valid_from) then
    raise exception 'Revisa las fechas: la final debe ser posterior a la inicial';
  end if;
  if coalesce(trim(p_source_title), '') = '' then
    raise exception 'Escribe la norma que respalda el valor';
  end if;
  if url is not null and url !~ '^https?://' then
    raise exception 'El enlace de la norma debe empezar por https://';
  end if;
  perform public.tax_check_value(p_key, p_value);
  if p_status = 'vigente' then
    if not coalesce(p_confirmed, false) then
      raise exception 'Confirma que comparaste el valor con el documento oficial';
    end if;
    perform public.tax_fit_range(null, p_key, p_valid_from, p_valid_to);
  end if;

  insert into public.tax_parameters
    (key, valid_from, valid_to, value, status, source_title, source_url, note, created_by, approved_by, approved_at)
  values
    (p_key, p_valid_from, p_valid_to, p_value, p_status, trim(p_source_title), url, nullif(trim(coalesce(p_note, '')), ''),
     auth.uid(),
     case when p_status = 'vigente' then auth.uid() end,
     case when p_status = 'vigente' then now() end)
  returning id into new_id;
  return new_id;
end;
$$;

-- Aprueba un proyecto cuando sale la norma definitiva (puede corregir el valor y la fuente)
create or replace function public.approve_tax_parameter(
  p_id uuid,
  p_value numeric,
  p_source_title text,
  p_source_url text,
  p_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.tax_parameters%rowtype;
  v numeric;
  url text := nullif(trim(coalesce(p_source_url, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Solo los administradores de SimplyCount pueden aprobar parámetros tributarios';
  end if;
  select * into rec from public.tax_parameters where id = p_id for update;
  if not found then
    raise exception 'El valor no existe';
  end if;
  if rec.status <> 'proyecto' then
    raise exception 'Solo se aprueban valores en proyecto';
  end if;
  if not coalesce(p_confirmed, false) then
    raise exception 'Confirma que comparaste el valor con el documento oficial';
  end if;
  if coalesce(trim(p_source_title), '') = '' then
    raise exception 'Escribe la norma definitiva que respalda el valor';
  end if;
  if url is not null and url !~ '^https?://' then
    raise exception 'El enlace de la norma debe empezar por https://';
  end if;
  v := coalesce(p_value, rec.value);
  perform public.tax_check_value(rec.key, v);
  perform public.tax_fit_range(rec.id, rec.key, rec.valid_from, rec.valid_to);

  update public.tax_parameters
     set status = 'vigente',
         value = v,
         source_title = trim(p_source_title),
         source_url = url,
         approved_by = auth.uid(),
         approved_at = now()
   where id = rec.id;
end;
$$;

create or replace function public.void_tax_parameter(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.tax_parameters%rowtype;
begin
  if not public.is_platform_admin() then
    raise exception 'Solo los administradores de SimplyCount pueden anular parámetros tributarios';
  end if;
  select * into rec from public.tax_parameters where id = p_id for update;
  if not found then
    raise exception 'El valor no existe';
  end if;
  if rec.status = 'anulado' then
    raise exception 'Ese valor ya está anulado';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Escribe por qué lo anulas';
  end if;
  update public.tax_parameters
     set status = 'anulado',
         voided_by = auth.uid(),
         voided_at = now(),
         note = trim(both from coalesce(note || ' · ', '') || 'Anulado: ' || trim(p_note))
   where id = rec.id;
end;
$$;

-- 5. Fuentes vigiladas y cambios detectados ----------------------------------------------------------

create table if not exists public.tax_watch_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  url text not null check (url ~ '^https://'),
  kind text not null default 'rss' check (kind in ('rss', 'pagina')),
  keywords text[] not null default '{}',
  active boolean not null default true,
  last_checked_at timestamptz,
  last_ok boolean,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.tax_watch_sources enable row level security;
drop policy if exists "administradores ven las fuentes" on public.tax_watch_sources;
create policy "administradores ven las fuentes" on public.tax_watch_sources
  for select to authenticated using (public.is_platform_admin());

create table if not exists public.tax_change_alerts (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.tax_watch_sources (id) on delete set null,
  kind text not null check (kind in ('fuente', 'recordatorio')),
  title text not null,
  url text,
  detail text,
  status text not null default 'nuevo' check (status in ('nuevo', 'revisado', 'descartado')),
  dedupe text unique,
  detected_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz
);
create index if not exists tax_change_alerts_status on public.tax_change_alerts (status, detected_at desc);
alter table public.tax_change_alerts enable row level security;
drop policy if exists "administradores ven los cambios detectados" on public.tax_change_alerts;
create policy "administradores ven los cambios detectados" on public.tax_change_alerts
  for select to authenticated using (public.is_platform_admin());

create or replace function public.review_tax_alert(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Solo los administradores de SimplyCount revisan los cambios detectados';
  end if;
  if p_status not in ('nuevo', 'revisado', 'descartado') then
    raise exception 'Estado no válido';
  end if;
  update public.tax_change_alerts
     set status = p_status,
         reviewed_by = case when p_status = 'nuevo' then null else auth.uid() end,
         reviewed_at = case when p_status = 'nuevo' then null else now() end
   where id = p_id;
  if not found then
    raise exception 'El cambio detectado no existe';
  end if;
end;
$$;

create or replace function public.save_watch_source(p_id uuid, p_name text, p_url text, p_keywords text[], p_active boolean)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
  kw text[] := array(select distinct trim(k) from unnest(coalesce(p_keywords, '{}')) k where trim(k) <> '');
begin
  if not public.is_platform_admin() then
    raise exception 'Solo los administradores de SimplyCount cambian las fuentes vigiladas';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre de la fuente';
  end if;
  if coalesce(trim(p_url), '') !~ '^https://' then
    raise exception 'La dirección debe empezar por https://';
  end if;
  if cardinality(kw) = 0 then
    raise exception 'Escribe al menos una palabra para vigilar';
  end if;
  if p_id is null then
    insert into public.tax_watch_sources (name, url, kind, keywords, active)
    values (trim(p_name), trim(p_url), case when trim(p_url) ~* '(feed|rss|\.xml)' then 'rss' else 'pagina' end, kw, coalesce(p_active, true))
    returning id into sid;
  else
    update public.tax_watch_sources
       set name = trim(p_name), url = trim(p_url), keywords = kw, active = coalesce(p_active, true),
           kind = case when trim(p_url) ~* '(feed|rss|\.xml)' then 'rss' else 'pagina' end
     where id = p_id
    returning id into sid;
    if sid is null then
      raise exception 'La fuente no existe';
    end if;
  end if;
  return sid;
end;
$$;

-- 6. Funciones de la tarea diaria (protegidas con un token) -----------------------------------------
-- La tarea corre sin sesión de usuario. Cada función exige el token de la tarea; la base guarda
-- solo su huella SHA-256, en un esquema que la API no expone.

create schema if not exists private;
create table if not exists private.watch_secret (hash text primary key);

create or replace function public.watch_token_ok(p_token text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select length(coalesce(p_token, '')) >= 32
     and exists (select 1 from private.watch_secret where hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex'));
$$;

create or replace function public.watch_sources(p_token text)
returns table (id uuid, name text, url text, kind text, keywords text[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.watch_token_ok(p_token) then
    raise exception 'No autorizado';
  end if;
  return query
    select s.id, s.name, s.url, s.kind, s.keywords
      from public.tax_watch_sources s
     where s.active
     order by s.created_at;
end;
$$;

-- Registra la lectura de una fuente y crea un aviso por cada novedad que no se haya visto antes.
-- p_items: [{"title": "...", "url": "...", "detail": "..."}]. Devuelve las novedades creadas.
create or replace function public.watch_report(p_token text, p_source_id uuid, p_ok boolean, p_error text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb;
  created jsonb := '[]'::jsonb;
  t text;
  u text;
begin
  if not public.watch_token_ok(p_token) then
    raise exception 'No autorizado';
  end if;
  update public.tax_watch_sources
     set last_checked_at = now(),
         last_ok = coalesce(p_ok, false),
         last_error = case when coalesce(p_ok, false) then null else left(coalesce(p_error, 'Error desconocido'), 300) end
   where id = p_source_id;
  if not found then
    raise exception 'La fuente no existe';
  end if;
  if not coalesce(p_ok, false) then
    return created;
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) limit 10 loop
    t := left(trim(coalesce(it ->> 'title', '')), 300);
    u := nullif(left(trim(coalesce(it ->> 'url', '')), 500), '');
    continue when t = '';
    if u is not null and u !~ '^https?://' then
      u := null;
    end if;
    insert into public.tax_change_alerts (source_id, kind, title, url, detail, dedupe)
    values (p_source_id, 'fuente', t, u, left(nullif(trim(coalesce(it ->> 'detail', '')), ''), 600),
            'fuente:' || md5(coalesce(u, t)))
    on conflict (dedupe) do nothing;
    if found then
      created := created || jsonb_build_array(jsonb_build_object('title', t, 'url', u));
    end if;
  end loop;
  return created;
end;
$$;

-- Valores del año que faltan. Del año en curso, siempre; del siguiente, desde el 1 de diciembre.
-- Deja un aviso por día cuando falta algo del año en curso o, desde el 15 de diciembre, del siguiente.
create or replace function public.watch_reminders(p_token text, p_today date)
returns table (year integer, missing text[], urgent boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  y integer := extract(year from p_today)::int;
  yearly text[] := array['uvt', 'smmlv', 'aux_transporte'];
  cur text[];
  nxt text[];
begin
  if not public.watch_token_ok(p_token) then
    raise exception 'No autorizado';
  end if;
  cur := array(select k from unnest(yearly) k where public.tax_value(k, p_today) is null);
  if cardinality(cur) > 0 then
    insert into public.tax_change_alerts (kind, title, detail, dedupe)
    values ('recordatorio',
            'Faltan valores de ' || y || ': ' || public.tax_join_labels(array(select public.tax_param_label(k) from unnest(cur) k)),
            'Mientras falten, SimplyCount no liquida nóminas ni guarda facturas con retención de ' || y || '.',
            'recordatorio:' || y || ':' || p_today)
    on conflict (dedupe) do nothing;
    year := y; missing := cur; urgent := true;
    return next;
  end if;
  if p_today >= make_date(y, 12, 1) then
    nxt := array(select k from unnest(yearly) k where public.tax_value(k, make_date(y + 1, 1, 1)) is null);
    if cardinality(nxt) > 0 then
      if p_today >= make_date(y, 12, 15) then
        insert into public.tax_change_alerts (kind, title, detail, dedupe)
        values ('recordatorio',
                'Faltan valores de ' || (y + 1) || ': ' || public.tax_join_labels(array(select public.tax_param_label(k) from unnest(nxt) k)),
                'Desde el 1 de enero de ' || (y + 1) || ' la app no liquidará nóminas ni guardará facturas con retención hasta que estén aprobados.',
                'recordatorio:' || (y + 1) || ':' || p_today)
        on conflict (dedupe) do nothing;
      end if;
      year := y + 1; missing := nxt; urgent := p_today >= make_date(y, 12, 15);
      return next;
    end if;
  end if;
end;
$$;

create or replace function public.watch_admin_emails(p_token text)
returns setof text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.watch_token_ok(p_token) then
    raise exception 'No autorizado';
  end if;
  return query
    select u.email::text from public.platform_admins a join auth.users u on u.id = a.user_id where u.email is not null;
end;
$$;

-- 7. Permisos de ejecución --------------------------------------------------------------------------
-- Supabase da permiso de ejecución a anon por defecto: se quita y se da solo a quien corresponde.

revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.tax_value(text, date) from public, anon;
revoke all on function public.tax_require(date, text[]) from public, anon;
revoke all on function public.tax_fit_range(uuid, text, date, date) from public, anon, authenticated;
revoke all on function public.save_tax_parameter(text, date, date, numeric, text, text, text, text, boolean) from public, anon;
revoke all on function public.approve_tax_parameter(uuid, numeric, text, text, boolean) from public, anon;
revoke all on function public.void_tax_parameter(uuid, text) from public, anon;
revoke all on function public.review_tax_alert(uuid, text) from public, anon;
revoke all on function public.save_watch_source(uuid, text, text, text[], boolean) from public, anon;
revoke all on function public.watch_token_ok(text) from public, anon, authenticated;
revoke all on function public.watch_sources(text) from public, authenticated;
revoke all on function public.watch_report(text, uuid, boolean, text, jsonb) from public, authenticated;
revoke all on function public.watch_reminders(text, date) from public, authenticated;
revoke all on function public.watch_admin_emails(text) from public, authenticated;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.tax_value(text, date) to authenticated;
grant execute on function public.tax_require(date, text[]) to authenticated;
grant execute on function public.save_tax_parameter(text, date, date, numeric, text, text, text, text, boolean) to authenticated;
grant execute on function public.approve_tax_parameter(uuid, numeric, text, text, boolean) to authenticated;
grant execute on function public.void_tax_parameter(uuid, text) to authenticated;
grant execute on function public.review_tax_alert(uuid, text) to authenticated;
grant execute on function public.save_watch_source(uuid, text, text, text[], boolean) to authenticated;
grant execute on function public.watch_sources(text) to anon;
grant execute on function public.watch_report(text, uuid, boolean, text, jsonb) to anon;
grant execute on function public.watch_reminders(text, date) to anon;
grant execute on function public.watch_admin_emails(text) to anon;

-- 8. Carga inicial ------------------------------------------------------------------------------------
-- Valores verificados contra la norma el 26 de noviembre de 2026. Las bases de retención guardan los
-- tres cambios del Decreto 572 de 2025: rige el 1 de junio de 2025, se suspende el 8 de mayo de 2026 y
-- vuelve a regir el 1 de julio de 2026.

insert into public.tax_parameters (key, valid_from, valid_to, value, status, source_title, source_url, note, approved_at)
select key, valid_from::date, valid_to::date, value, status, source_title, source_url, 'Carga inicial (migración 0027)', case when status = 'vigente' then now() end
from (values
  ('uvt', '2025-01-01', '2026-01-01', 49799, 'vigente', 'Resolución DIAN 000193 de 2024', null),
  ('uvt', '2026-01-01', '2027-01-01', 52374, 'vigente', 'Resolución DIAN 000238 de 2025',
     'https://normograma.dian.gov.co/dian/compilacion/docs/resolucion_dian_0238_2025.htm'),
  ('uvt', '2027-01-01', '2028-01-01', 55673, 'proyecto', 'Proyecto de resolución de la DIAN (comentarios hasta el 4 de diciembre de 2026)',
     'https://incp.org.co/publicaciones/infoincp-publicaciones/impuestos/2026/11/la-unidad-de-valor-tributario-de-2027-de-fijaria-en-55-673/'),
  ('smmlv', '2025-01-01', '2026-01-01', 1423500, 'vigente', 'Decreto 1572 de 2024', null),
  ('smmlv', '2026-01-01', '2027-01-01', 1750905, 'vigente', 'Decreto 1469 de 2025, mantenido por el Decreto transitorio 0159 de 2026',
     'https://cancilleria.gov.co/normograma/compilacion/docs/decreto_0159_2026.htm'),
  ('aux_transporte', '2025-01-01', '2026-01-01', 200000, 'vigente', 'Decreto 1573 de 2024',
     'https://www.cancilleria.gov.co/normograma/compilacion/docs/decreto_1573_2024.htm'),
  ('aux_transporte', '2026-01-01', '2027-01-01', 249095, 'vigente', 'Decreto 1470 de 2025',
     'https://www.alcaldiabogota.gov.co/sisjur/normas/Norma1.jsp?dt=S&i=191926'),

  ('ret_compras_base_uvt', '2024-01-01', '2025-06-01', 27, 'vigente', 'Decreto 1625 de 2016, antes del Decreto 572 de 2025', null),
  ('ret_compras_base_uvt', '2025-06-01', '2026-05-08', 10, 'vigente', 'Decreto 572 de 2025',
     'https://www.funcionpublica.gov.co/eva/gestornormativo/norma_pdf.php?i=260016'),
  ('ret_compras_base_uvt', '2026-05-08', '2026-07-01', 27, 'vigente', 'Decreto 572 de 2025 suspendido por el Consejo de Estado (auto del 7 de mayo de 2026)',
     'https://www.dian.gov.co/Prensa/Paginas/NG-Comunicado-de-Prensa-070-2026.aspx'),
  ('ret_compras_base_uvt', '2026-07-01', null, 10, 'vigente', 'Decreto 572 de 2025, vuelve a regir (Consejo de Estado, auto 30229 del 2 de junio de 2026)',
     'https://incp.org.co/publicaciones/infoincp-publicaciones/impuestos/2026/06/el-1-de-julio-volveran-a-regir-las-tarifas-de-autorretencion-y-retencion-del-decreto-572-de-2025/'),

  ('ret_servicios_base_uvt', '2024-01-01', '2025-06-01', 4, 'vigente', 'Decreto 1625 de 2016, antes del Decreto 572 de 2025', null),
  ('ret_servicios_base_uvt', '2025-06-01', '2026-05-08', 2, 'vigente', 'Decreto 572 de 2025',
     'https://www.funcionpublica.gov.co/eva/gestornormativo/norma_pdf.php?i=260016'),
  ('ret_servicios_base_uvt', '2026-05-08', '2026-07-01', 4, 'vigente', 'Decreto 572 de 2025 suspendido por el Consejo de Estado (auto del 7 de mayo de 2026)',
     'https://www.dian.gov.co/Prensa/Paginas/NG-Comunicado-de-Prensa-070-2026.aspx'),
  ('ret_servicios_base_uvt', '2026-07-01', null, 2, 'vigente', 'Decreto 572 de 2025, vuelve a regir (Consejo de Estado, auto 30229 del 2 de junio de 2026)',
     'https://incp.org.co/publicaciones/infoincp-publicaciones/impuestos/2026/06/el-1-de-julio-volveran-a-regir-las-tarifas-de-autorretencion-y-retencion-del-decreto-572-de-2025/'),

  ('ret_arrendamientos_base_uvt', '2024-01-01', '2025-06-01', 27, 'vigente', 'Decreto 1625 de 2016, antes del Decreto 572 de 2025', null),
  ('ret_arrendamientos_base_uvt', '2025-06-01', '2026-05-08', 10, 'vigente', 'Decreto 572 de 2025',
     'https://www.funcionpublica.gov.co/eva/gestornormativo/norma_pdf.php?i=260016'),
  ('ret_arrendamientos_base_uvt', '2026-05-08', '2026-07-01', 27, 'vigente', 'Decreto 572 de 2025 suspendido por el Consejo de Estado (auto del 7 de mayo de 2026)',
     'https://www.dian.gov.co/Prensa/Paginas/NG-Comunicado-de-Prensa-070-2026.aspx'),
  ('ret_arrendamientos_base_uvt', '2026-07-01', null, 10, 'vigente', 'Decreto 572 de 2025, vuelve a regir (Consejo de Estado, auto 30229 del 2 de junio de 2026)',
     'https://incp.org.co/publicaciones/infoincp-publicaciones/impuestos/2026/06/el-1-de-julio-volveran-a-regir-las-tarifas-de-autorretencion-y-retencion-del-decreto-572-de-2025/'),

  ('ret_honorarios_base_uvt', '2024-01-01', null, 0, 'vigente', 'Decreto 1625 de 2016: los honorarios no tienen cuantía mínima', null),
  ('ret_compras_tarifa', '2024-01-01', null, 2.5, 'vigente', 'Decreto 1625 de 2016, tarifa para declarantes de renta', null),
  ('ret_servicios_tarifa', '2024-01-01', null, 4, 'vigente', 'Decreto 1625 de 2016, tarifa para declarantes de renta', null),
  ('ret_honorarios_tarifa', '2024-01-01', null, 11, 'vigente', 'Decreto 1625 de 2016, tarifa para personas jurídicas', null),
  ('ret_arrendamientos_tarifa', '2024-01-01', null, 3.5, 'vigente', 'Decreto 1625 de 2016, arrendamiento de bienes raíces', null),

  ('renta_tope_ingresos_uvt', '2024-01-01', null, 1400, 'vigente', 'Estatuto Tributario, artículos 592 a 594-3', null),
  ('renta_tope_patrimonio_uvt', '2024-01-01', null, 4500, 'vigente', 'Estatuto Tributario, artículos 592 a 594-3', null)
) as t (key, valid_from, valid_to, value, status, source_title, source_url)
where not exists (select 1 from public.tax_parameters);

insert into public.tax_watch_sources (name, url, kind, keywords)
select name, url, 'rss', array[
  'UVT', 'Unidad de Valor Tributario', 'salario mínimo', 'auxilio de transporte', 'retención en la fuente',
  'autorretención', 'calendario tributario', 'plazos para declarar', 'topes para declarar', 'reforma tributaria',
  'ley de financiamiento', 'rescate económico', 'tarifa del IVA', 'Decreto 572'
]
from (values
  ('INCP · Agenda tributaria', 'https://incp.org.co/feed/'),
  ('Actualícese', 'https://actualicese.com/feed/')
) as s (name, url)
where not exists (select 1 from public.tax_watch_sources);
