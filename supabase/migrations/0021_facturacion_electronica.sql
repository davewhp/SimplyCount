-- SimplyCount: facturación y nómina electrónica, lado nuestro (todavía no envía nada a la DIAN).
-- Perfil fiscal de la empresa, inscripción del software ante la DIAN (factura y nómina), numeración
-- autorizada y certificado digital. El certificado, su clave, los PIN y las claves técnicas se guardan
-- cifrados con una llave que se genera dentro de la base y vive en Supabase Vault: nunca sale de aquí,
-- nadie la ve y ninguna función devuelve el material descifrado a los usuarios.
-- Idempotente: se puede volver a ejecutar.
set search_path = public, extensions;

-- 1) Esquema privado (no se expone en la API) y llave de cifrado en Vault
create schema if not exists private;  -- sin permisos para anon ni authenticated: la API no lo ve

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'simplycount_dian_key') then
    perform vault.create_secret(encode(gen_random_bytes(32), 'base64'), 'simplycount_dian_key',
      'Cifra certificados digitales, PIN y claves técnicas de la DIAN (SimplyCount)');
  end if;
end $$;

create or replace function private.dian_key()
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'simplycount_dian_key'
$$;
create or replace function private.enc(p text)
returns bytea language sql stable security definer set search_path = public, extensions as $$
  select case when p is null then null else pgp_sym_encrypt(p, private.dian_key(), 'cipher-algo=aes256') end
$$;
create or replace function private.dec(p bytea)
returns text language sql stable security definer set search_path = public, extensions as $$
  select case when p is null then null else pgp_sym_decrypt(p, private.dian_key()) end
$$;

-- 2) Perfil fiscal de la empresa (lo que va en cada factura y en la nómina)
alter table public.companies
  add column if not exists person_type             text not null default 'juridica',
  add column if not exists fiscal_responsibilities text[] not null default '{R-99-PN}',
  add column if not exists trade_name              text,
  add column if not exists ciiu                    text,
  add column if not exists address                 text,
  add column if not exists municipality_code       text,
  add column if not exists municipality_name       text,
  add column if not exists invoice_email           text,
  add column if not exists phone                   text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'companies_person_type_ck') then
    alter table public.companies add constraint companies_person_type_ck check (person_type in ('juridica', 'natural'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'companies_fiscal_resp_ck') then
    alter table public.companies add constraint companies_fiscal_resp_ck check (
      cardinality(fiscal_responsibilities) > 0
      and fiscal_responsibilities <@ array['O-13', 'O-15', 'O-23', 'O-47', 'R-99-PN']::text[]);
  end if;
end $$;


-- 3) Inscripción del software ante la DIAN, numeración y bitácora
create table if not exists public.dian_software (
  company_id  uuid not null references public.companies(id) on delete cascade,
  doc_type    text not null check (doc_type in ('factura', 'nomina')),
  software_id text not null check (software_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  test_set_id text check (test_set_id is null or test_set_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  status      text not null default 'inscrito' check (status in ('inscrito', 'en_pruebas', 'habilitado')),
  environment text not null default 'habilitacion' check (environment in ('habilitacion', 'produccion')),
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  primary key (company_id, doc_type)
);

create table if not exists public.dian_numbering (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  doc_type          text not null default 'factura' check (doc_type = 'factura'),
  prefix            text not null default '' check (prefix ~ '^[A-Z0-9]{0,4}$'),
  resolution_number text not null check (resolution_number ~ '^[0-9]{6,20}$'),
  resolution_date   date not null,
  range_from        bigint not null check (range_from >= 1),
  range_to          bigint not null,
  valid_from        date not null,
  valid_to          date not null,
  is_active         boolean not null default true,
  created_by        uuid references auth.users(id),
  created_at        timestamptz not null default now(),
  check (range_to >= range_from),
  check (valid_to >= valid_from)
);
create unique index if not exists dian_numbering_active on public.dian_numbering (company_id, doc_type) where is_active;

create table if not exists public.dian_audit (
  id         bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  action     text not null,
  detail     text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists dian_audit_company on public.dian_audit (company_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['dian_software', 'dian_numbering', 'dian_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'miembros ven ' || t) then
      execute format('create policy "miembros ven %1$s" on public.%1$I for select to authenticated using (public.is_member(company_id))', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;

-- 4) Material secreto: solo en el esquema privado y cifrado
create table if not exists private.dian_certificates (
  company_id   uuid primary key references public.companies(id) on delete cascade,
  p12_enc      bytea not null,
  password_enc bytea not null,
  subject      text not null,
  issuer       text not null,
  serial       text not null,
  key_type     text,
  nit_in_cert  text,
  nit_matches  boolean not null default false,
  valid_from   timestamptz not null,
  valid_to     timestamptz not null,
  uploaded_by  uuid references auth.users(id),
  uploaded_at  timestamptz not null default now()
);
create table if not exists private.dian_secrets (
  company_id uuid not null references public.companies(id) on delete cascade,
  kind       text not null,  -- pin_factura, pin_nomina, clave_tecnica:<id de la numeración>
  value_enc  bytea not null,
  updated_at timestamptz not null default now(),
  primary key (company_id, kind)
);

create or replace function private.audit(p_company_id uuid, p_action text, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into public.dian_audit (company_id, action, detail, created_by) values (p_company_id, p_action, p_detail, auth.uid())
$$;

-- 5) Guardar el perfil fiscal (dueño o contador)
create or replace function public.save_fiscal_profile(p_company_id uuid, p_profile jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type  text := lower(trim(coalesce(p_profile ->> 'person_type', '')));
  v_resp  text[];
  v_ciiu  text := nullif(trim(coalesce(p_profile ->> 'ciiu', '')), '');
  v_addr  text := trim(coalesce(p_profile ->> 'address', ''));
  v_mun   text := trim(coalesce(p_profile ->> 'municipality_code', ''));
  v_mname text := trim(coalesce(p_profile ->> 'municipality_name', ''));
  v_mail  text := lower(trim(coalesce(p_profile ->> 'invoice_email', '')));
  v_phone text := nullif(trim(coalesce(p_profile ->> 'phone', '')), '');
  v_trade text := nullif(trim(coalesce(p_profile ->> 'trade_name', '')), '');
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'Solo el dueño o el contador pueden cambiar los datos fiscales de la empresa';
  end if;
  if v_type not in ('juridica', 'natural') then
    raise exception 'Escoge si la empresa es persona jurídica o persona natural';
  end if;
  select coalesce(array_agg(distinct upper(trim(x)) order by upper(trim(x))), '{}') into v_resp
    from jsonb_array_elements_text(coalesce(p_profile -> 'fiscal_responsibilities', '[]'::jsonb)) x;
  if cardinality(v_resp) = 0 then
    raise exception 'Marca las responsabilidades de la casilla 53 del RUT (o «Ninguna de las anteriores»)';
  end if;
  if not v_resp <@ array['O-13', 'O-15', 'O-23', 'O-47', 'R-99-PN']::text[] then
    raise exception 'Hay una responsabilidad fiscal que no es válida para la factura electrónica';
  end if;
  if 'R-99-PN' = any(v_resp) and cardinality(v_resp) > 1 then
    raise exception '«Ninguna de las anteriores» no se puede marcar junto con otras responsabilidades';
  end if;
  if v_ciiu is not null and v_ciiu !~ '^[0-9]{4}$' then
    raise exception 'La actividad económica (CIIU) son 4 números, como aparece en la casilla 46 del RUT';
  end if;
  if length(v_addr) < 5 or length(v_addr) > 200 then
    raise exception 'Escribe la dirección de la empresa como aparece en el RUT';
  end if;
  if v_mun !~ '^[0-9]{5}$' or left(v_mun, 2) <> all (array['05','08','11','13','15','17','18','19','20','23','25','27','41','44','47','50','52','54','63','66','68','70','73','76','81','85','86','88','91','94','95','97','99']) then
    raise exception 'El código del municipio (DANE) son 5 números y debe empezar por el código del departamento';
  end if;
  if length(v_mname) < 2 then
    raise exception 'Escribe el nombre del municipio';
  end if;
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Escribe un correo válido para la facturación electrónica';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9 +()-]{7,20}$' then
    raise exception 'El teléfono solo lleva números (de 7 a 20)';
  end if;
  update public.companies
     set person_type = v_type, fiscal_responsibilities = v_resp, ciiu = v_ciiu, address = v_addr,
         municipality_code = v_mun, municipality_name = v_mname, invoice_email = v_mail, phone = v_phone,
         trade_name = v_trade, large_taxpayer = ('O-13' = any(v_resp))
   where id = p_company_id;
  perform private.audit(p_company_id, 'perfil', 'Datos fiscales de la empresa actualizados');
end;
$$;

-- Impuestos y perfil fiscal dicen lo mismo sobre «gran contribuyente» (O-13)
create or replace function public.set_tax_settings(
  p_company_id        uuid,
  p_vat_responsible   boolean,
  p_vat_period        text,
  p_withholding_agent boolean,
  p_large_taxpayer    boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_resp text[];
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cambiar la configuración de impuestos';
  end if;
  if p_vat_period not in ('bimestral', 'cuatrimestral') then
    raise exception 'El periodo de IVA es bimestral o cuatrimestral';
  end if;
  select fiscal_responsibilities into v_resp from public.companies where id = p_company_id;
  v_resp := array_remove(array_remove(coalesce(v_resp, '{}'), 'O-13'), case when coalesce(p_large_taxpayer, false) then 'R-99-PN' end);
  if coalesce(p_large_taxpayer, false) then
    v_resp := array_append(v_resp, 'O-13');
  end if;
  if cardinality(v_resp) = 0 then
    v_resp := '{R-99-PN}';
  end if;
  update public.companies
     set vat_responsible = coalesce(p_vat_responsible, true), vat_period = p_vat_period,
         withholding_agent = coalesce(p_withholding_agent, true), large_taxpayer = coalesce(p_large_taxpayer, false),
         fiscal_responsibilities = (select array_agg(distinct x order by x) from unnest(v_resp) x)
   where id = p_company_id;
end;
$$;

-- 6) Certificado digital (solo el dueño). La ruta del servidor ya validó la clave y leyó estos datos.
create or replace function public.dian_store_certificate(p_company_id uuid, p_p12_b64 text, p_password text, p_meta jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bytes bytea;
  v_to    timestamptz;
  v_from  timestamptz;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño de la empresa puede subir el certificado digital';
  end if;
  begin
    v_bytes := decode(coalesce(p_p12_b64, ''), 'base64');
  exception when others then
    raise exception 'El archivo del certificado no llegó completo; vuelve a subirlo';
  end;
  if octet_length(v_bytes) < 500 or octet_length(v_bytes) > 100000 then
    raise exception 'Ese archivo no parece un certificado digital (.p12 o .pfx)';
  end if;
  if coalesce(p_password, '') = '' then
    raise exception 'Falta la clave del certificado';
  end if;
  begin
    v_from := (p_meta ->> 'valid_from')::timestamptz;
    v_to := (p_meta ->> 'valid_to')::timestamptz;
  exception when others then
    raise exception 'No se pudo leer la vigencia del certificado';
  end;
  if v_to is null or v_from is null or v_to <= now() then
    raise exception 'El certificado ya venció; pide uno nuevo a la entidad de certificación';
  end if;
  if coalesce(p_meta ->> 'subject', '') = '' or coalesce(p_meta ->> 'issuer', '') = '' or coalesce(p_meta ->> 'serial', '') = '' then
    raise exception 'No se pudieron leer los datos del certificado';
  end if;
  insert into private.dian_certificates (company_id, p12_enc, password_enc, subject, issuer, serial, key_type, nit_in_cert,
                                         nit_matches, valid_from, valid_to, uploaded_by, uploaded_at)
  values (p_company_id, private.enc(p_p12_b64), private.enc(p_password), left(p_meta ->> 'subject', 500), left(p_meta ->> 'issuer', 500),
          left(p_meta ->> 'serial', 100), left(p_meta ->> 'key_type', 60), left(p_meta ->> 'nit_in_cert', 20),
          coalesce((p_meta ->> 'nit_matches')::boolean, false), v_from, v_to, auth.uid(), now())
  on conflict (company_id) do update
     set p12_enc = excluded.p12_enc, password_enc = excluded.password_enc, subject = excluded.subject, issuer = excluded.issuer,
         serial = excluded.serial, key_type = excluded.key_type, nit_in_cert = excluded.nit_in_cert, nit_matches = excluded.nit_matches,
         valid_from = excluded.valid_from, valid_to = excluded.valid_to, uploaded_by = excluded.uploaded_by, uploaded_at = excluded.uploaded_at;
  perform private.audit(p_company_id, 'certificado', format('Certificado digital cargado (vence el %s)', to_char(v_to at time zone 'America/Bogota', 'DD/MM/YYYY')));
end;
$$;

create or replace function public.dian_delete_certificate(p_company_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño de la empresa puede quitar el certificado digital';
  end if;
  delete from private.dian_certificates where company_id = p_company_id;
  if found then
    perform private.audit(p_company_id, 'certificado', 'Certificado digital eliminado');
  end if;
end;
$$;

-- 7) Inscripción del software (solo el dueño). Si el PIN viene vacío se conserva el anterior.
create or replace function public.dian_save_software(p_company_id uuid, p_doc_type text, p_software_id text, p_pin text, p_test_set_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sid  text := lower(trim(coalesce(p_software_id, '')));
  v_set  text := nullif(lower(trim(coalesce(p_test_set_id, ''))), '');
  v_pin  text := nullif(trim(coalesce(p_pin, '')), '');
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño de la empresa puede hacer la inscripción ante la DIAN';
  end if;
  if p_doc_type not in ('factura', 'nomina') then
    raise exception 'La inscripción es para factura o para nómina electrónica';
  end if;
  if v_sid !~ v_uuid then
    raise exception 'El ID del software tiene el formato 8-4-4-4-12 (letras y números), como lo muestra la DIAN';
  end if;
  if v_set is not null and v_set !~ v_uuid then
    raise exception 'El código del set de pruebas (TestSetId) tiene el formato 8-4-4-4-12, como lo muestra la DIAN';
  end if;
  if v_pin is not null and v_pin !~ '^[0-9A-Za-z]{4,20}$' then
    raise exception 'El PIN son de 4 a 20 letras o números, el mismo que creaste en el portal de la DIAN';
  end if;
  if v_pin is null and not exists (select 1 from private.dian_secrets where company_id = p_company_id and kind = 'pin_' || p_doc_type) then
    raise exception 'Escribe el PIN del software';
  end if;
  insert into public.dian_software (company_id, doc_type, software_id, test_set_id, updated_by, updated_at)
  values (p_company_id, p_doc_type, v_sid, v_set, auth.uid(), now())
  on conflict (company_id, doc_type) do update
     set software_id = excluded.software_id, test_set_id = excluded.test_set_id, updated_by = excluded.updated_by, updated_at = now();
  if v_pin is not null then
    insert into private.dian_secrets (company_id, kind, value_enc, updated_at) values (p_company_id, 'pin_' || p_doc_type, private.enc(v_pin), now())
    on conflict (company_id, kind) do update set value_enc = excluded.value_enc, updated_at = now();
  end if;
  perform private.audit(p_company_id, 'inscripcion', format('Inscripción de %s electrónica guardada', p_doc_type));
end;
$$;

-- 8) Numeración autorizada (solo el dueño). Una nueva reemplaza a la activa y queda el historial.
create or replace function public.dian_save_numbering(p_company_id uuid, p_numbering jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id     uuid;
  v_prefix text := upper(trim(coalesce(p_numbering ->> 'prefix', '')));
  v_res    text := regexp_replace(coalesce(p_numbering ->> 'resolution_number', ''), '\s', '', 'g');
  v_key    text := trim(coalesce(p_numbering ->> 'technical_key', ''));
  v_rdate  date;
  v_from   bigint;
  v_to     bigint;
  v_vfrom  date;
  v_vto    date;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño de la empresa puede registrar la numeración de la DIAN';
  end if;
  if v_prefix !~ '^[A-Z0-9]{0,4}$' then
    raise exception 'El prefijo son hasta 4 letras o números, sin espacios';
  end if;
  if v_res !~ '^[0-9]{6,20}$' then
    raise exception 'El número de la resolución son solo números, como aparece en el MUISCA';
  end if;
  begin
    v_rdate := (p_numbering ->> 'resolution_date')::date;
    v_from := (p_numbering ->> 'range_from')::bigint;
    v_to := (p_numbering ->> 'range_to')::bigint;
    v_vfrom := (p_numbering ->> 'valid_from')::date;
    v_vto := (p_numbering ->> 'valid_to')::date;
  exception when others then
    raise exception 'Revisa las fechas y los números del rango';
  end;
  if v_rdate is null or v_from is null or v_to is null or v_vfrom is null or v_vto is null then
    raise exception 'Completa todos los datos de la numeración';
  end if;
  if v_from < 1 or v_to < v_from then
    raise exception 'El rango debe ir de un número a otro mayor (por ejemplo, del 1 al 5000)';
  end if;
  if v_vto < v_vfrom then
    raise exception 'La fecha final de la vigencia debe ser posterior a la inicial';
  end if;
  if v_vto < (now() at time zone 'America/Bogota')::date then
    raise exception 'Esa numeración ya venció; pide una nueva en el MUISCA';
  end if;
  if v_key !~ '^[0-9A-Za-z]{10,200}$' then
    raise exception 'Copia la clave técnica tal cual aparece en el portal de la DIAN';
  end if;
  update public.dian_numbering set is_active = false where company_id = p_company_id and doc_type = 'factura' and is_active;
  insert into public.dian_numbering (company_id, doc_type, prefix, resolution_number, resolution_date, range_from, range_to, valid_from, valid_to, created_by)
  values (p_company_id, 'factura', v_prefix, v_res, v_rdate, v_from, v_to, v_vfrom, v_vto, auth.uid())
  returning id into v_id;
  insert into private.dian_secrets (company_id, kind, value_enc, updated_at) values (p_company_id, 'clave_tecnica:' || v_id, private.enc(v_key), now());
  perform private.audit(p_company_id, 'numeracion',
    format('Numeración %sdel %s al %s guardada (resolución %s)', case when v_prefix <> '' then v_prefix || ' ' else '' end, v_from, v_to, v_res));
  return v_id;
end;
$$;

-- 9) Resumen para el asistente: sin ningún dato secreto
create or replace function public.dian_overview(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  r      jsonb;
begin
  if auth.uid() is null or not public.is_member(p_company_id) then
    raise exception 'No tienes acceso a esta empresa';
  end if;
  select m.role::text into v_role from public.memberships m where m.company_id = p_company_id and m.user_id = auth.uid();
  select jsonb_build_object(
    'role', v_role,
    'company', jsonb_build_object('name', c.name, 'nit', c.nit, 'person_type', c.person_type, 'fiscal_responsibilities', to_jsonb(case when c.large_taxpayer and c.fiscal_responsibilities = '{R-99-PN}' then '{O-13}'::text[] else c.fiscal_responsibilities end),
                                  'trade_name', c.trade_name, 'ciiu', c.ciiu, 'address', c.address, 'municipality_code', c.municipality_code,
                                  'municipality_name', c.municipality_name, 'invoice_email', c.invoice_email, 'phone', c.phone,
                                  'vat_responsible', c.vat_responsible),
    'certificate', (select jsonb_build_object('subject', d.subject, 'issuer', d.issuer, 'serial', d.serial, 'key_type', d.key_type,
                                              'nit_in_cert', d.nit_in_cert, 'nit_matches', d.nit_matches, 'valid_from', d.valid_from,
                                              'valid_to', d.valid_to, 'uploaded_at', d.uploaded_at, 'uploaded_by', u.email)
                      from private.dian_certificates d left join auth.users u on u.id = d.uploaded_by where d.company_id = c.id),
    'software', coalesce((select jsonb_agg(jsonb_build_object('doc_type', s.doc_type, 'software_id', s.software_id, 'test_set_id', s.test_set_id,
                                                              'status', s.status, 'environment', s.environment, 'updated_at', s.updated_at,
                                                              'has_pin', exists (select 1 from private.dian_secrets k where k.company_id = c.id and k.kind = 'pin_' || s.doc_type)))
                            from public.dian_software s where s.company_id = c.id), '[]'::jsonb),
    'numbering', (select jsonb_build_object('id', n.id, 'prefix', n.prefix, 'resolution_number', n.resolution_number, 'resolution_date', n.resolution_date,
                                            'range_from', n.range_from, 'range_to', n.range_to, 'valid_from', n.valid_from, 'valid_to', n.valid_to,
                                            'has_technical_key', exists (select 1 from private.dian_secrets k where k.company_id = c.id and k.kind = 'clave_tecnica:' || n.id))
                    from public.dian_numbering n where n.company_id = c.id and n.is_active),
    'audit', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
                          select jsonb_build_object('action', a.action, 'detail', a.detail, 'at', a.created_at, 'by', u.email) x
                            from public.dian_audit a left join auth.users u on u.id = a.created_by
                           where a.company_id = c.id order by a.created_at desc limit 12) t), '[]'::jsonb)
  ) into r
  from public.companies c where c.id = p_company_id;
  return r;
end;
$$;

-- 10) Permisos
-- Las funciones internas solo las usan las de arriba (corren como dueño): nadie más puede llamarlas
revoke all on all functions in schema private from public;
revoke all on function public.save_fiscal_profile(uuid, jsonb) from public, anon;
revoke all on function public.dian_store_certificate(uuid, text, text, jsonb) from public, anon;
revoke all on function public.dian_delete_certificate(uuid) from public, anon;
revoke all on function public.dian_save_software(uuid, text, text, text, text) from public, anon;
revoke all on function public.dian_save_numbering(uuid, jsonb) from public, anon;
revoke all on function public.dian_overview(uuid) from public, anon;
revoke all on function public.set_tax_settings(uuid, boolean, text, boolean, boolean) from public, anon;
grant execute on function public.save_fiscal_profile(uuid, jsonb) to authenticated;
grant execute on function public.dian_store_certificate(uuid, text, text, jsonb) to authenticated;
grant execute on function public.dian_delete_certificate(uuid) to authenticated;
grant execute on function public.dian_save_software(uuid, text, text, text, text) to authenticated;
grant execute on function public.dian_save_numbering(uuid, jsonb) to authenticated;
grant execute on function public.dian_overview(uuid) to authenticated;
grant execute on function public.set_tax_settings(uuid, boolean, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
