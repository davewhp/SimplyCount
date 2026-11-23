-- 0022 · Perfil tributario de la empresa
-- Las responsabilidades de la casilla 53 del RUT, el plazo de 5 días para completarlas (a las empresas que ya
-- existían se les cuenta desde hoy) y la función que las guarda. De ahí salen los datos que ya usaban Impuestos
-- (IVA, periodicidad, agente de retención, gran contribuyente) y Facturación electrónica (responsabilidades O-xx).
set search_path = public, extensions;

alter table public.companies
  add column if not exists rut_responsibilities     text[] not null default '{}',
  add column if not exists tax_profile_completed_at timestamptz,
  add column if not exists tax_profile_due_at       timestamptz not null default (now() + interval '5 days');

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'companies_rut_codes_ck') then
    alter table public.companies add constraint companies_rut_codes_ck check (
      rut_responsibilities <@ array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '13', '14', '15', '16', '17', '18', '19',
                                    '20', '21', '22', '23', '26', '32', '33', '36', '39', '41', '42', '45', '46', '47', '48', '49', '50',
                                    '51', '52', '53', '54', '55', '56', '58', '59', '60', '61', '62', '63', '64', '65', '66']::text[]);
  end if;
end $$;

-- El plazo, la fecha en que se completó y los códigos del RUT solo cambian con las funciones de abajo
-- (así nadie se salta el plazo editando la fila directamente)
create or replace function public.protect_tax_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.rut_responsibilities is distinct from old.rut_responsibilities
      or new.tax_profile_completed_at is distinct from old.tax_profile_completed_at
      or new.tax_profile_due_at is distinct from old.tax_profile_due_at)
     and coalesce(current_setting('simplycount.tax_profile', true), '') <> 'on' then
    raise exception 'El perfil tributario solo se cambia desde Perfil tributario';
  end if;
  return new;
end;
$$;
drop trigger if exists companies_protect_tax_profile on public.companies;
create trigger companies_protect_tax_profile before update on public.companies
  for each row execute function public.protect_tax_profile();

-- Guarda el perfil y deja sincronizado lo que dependía de él
create or replace function public.save_tax_profile(p_company_id uuid, p_profile jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := trim(coalesce(p_profile ->> 'name', ''));
  v_type  text := lower(trim(coalesce(p_profile ->> 'person_type', '')));
  v_ciiu  text := trim(coalesce(p_profile ->> 'ciiu', ''));
  v_addr  text := trim(coalesce(p_profile ->> 'address', ''));
  v_mun   text := trim(coalesce(p_profile ->> 'municipality_code', ''));
  v_mname text := trim(coalesce(p_profile ->> 'municipality_name', ''));
  v_mail  text := lower(trim(coalesce(p_profile ->> 'invoice_email', '')));
  v_phone text := nullif(trim(coalesce(p_profile ->> 'phone', '')), '');
  v_per   text := lower(trim(coalesce(p_profile ->> 'vat_period', '')));
  v_rut   text[];
  v_ubl   text[];
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'Solo el dueño o el contador pueden cambiar el perfil tributario de la empresa';
  end if;
  if length(v_name) < 2 or length(v_name) > 200 then
    raise exception 'Escribe la razón social como aparece en el RUT';
  end if;
  if v_type not in ('juridica', 'natural') then
    raise exception 'Escoge si la empresa es persona jurídica o persona natural';
  end if;
  if v_ciiu !~ '^[0-9]{4}$' then
    raise exception 'La actividad económica (CIIU) son 4 números, como aparece en la casilla 46 del RUT';
  end if;
  if length(v_addr) < 5 or length(v_addr) > 200 then
    raise exception 'Escribe la dirección de la empresa como aparece en el RUT';
  end if;
  if v_mun !~ '^[0-9]{5}$' or left(v_mun, 2) <> all (array['05','08','11','13','15','17','18','19','20','23','25','27','41','44','47','50','52','54','63','66','68','70','73','76','81','85','86','88','91','94','95','97','99']) then
    raise exception 'El código del municipio (DANE) son 5 números y debe empezar por el código del departamento';
  end if;
  if length(v_mname) < 2 then
    raise exception 'Escoge el municipio';
  end if;
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Escribe un correo válido para la empresa';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9 +()-]{7,20}$' then
    raise exception 'El teléfono solo lleva números (de 7 a 20)';
  end if;

  select coalesce(array_agg(distinct trim(x) order by trim(x)), '{}') into v_rut
    from jsonb_array_elements_text(coalesce(p_profile -> 'rut', '[]'::jsonb)) x;
  if exists (select 1 from unnest(v_rut) x where x !~ '^[0-9]{2}$') then
    raise exception 'Los códigos del RUT son de dos números, como aparecen en la casilla 53';
  end if;
  if (select count(*) from unnest(v_rut) x where x in ('04', '05', '47')) > 1 then
    raise exception 'En renta se marca una sola opción: régimen ordinario, Simple o especial';
  end if;
  if v_type = 'juridica' and not (v_rut && array['04', '05', '47']) then
    raise exception 'Escoge cómo declara renta la empresa';
  end if;
  if (select count(*) from unnest(v_rut) x where x in ('48', '49', '53')) <> 1 then
    raise exception 'Indica si la empresa cobra IVA o no';
  end if;
  if '49' = any(v_rut) and v_type = 'juridica' then
    raise exception 'Una persona jurídica que no cobra IVA tiene el código 53, no el 49';
  end if;
  if '53' = any(v_rut) and v_type = 'natural' then
    raise exception 'El código 53 es solo para personas jurídicas; una persona natural que no cobra IVA tiene el 49';
  end if;
  if '13' = any(v_rut) then
    v_per := 'bimestral'; -- los grandes contribuyentes siempre declaran IVA cada 2 meses
  elsif '48' = any(v_rut) and not '47' = any(v_rut) and v_per not in ('bimestral', 'cuatrimestral') then
    raise exception 'Indica si declaras IVA cada 2 o cada 4 meses';
  end if;
  if v_per not in ('bimestral', 'cuatrimestral') then
    v_per := null;
  end if;

  v_ubl := array(select 'O-' || x from unnest(v_rut) x where x in ('13', '15', '23', '47') order by x);
  if cardinality(v_ubl) = 0 then
    v_ubl := '{R-99-PN}';
  end if;

  perform set_config('simplycount.tax_profile', 'on', true);
  update public.companies
     set name = v_name, person_type = v_type, ciiu = v_ciiu, address = v_addr, municipality_code = v_mun,
         municipality_name = v_mname, invoice_email = v_mail, phone = v_phone, rut_responsibilities = v_rut,
         vat_responsible = '48' = any(v_rut), vat_period = coalesce(v_per, vat_period),
         withholding_agent = v_rut && array['07', '15', '23'], large_taxpayer = '13' = any(v_rut),
         fiscal_responsibilities = v_ubl, tax_profile_completed_at = coalesce(tax_profile_completed_at, now())
   where id = p_company_id;
  perform set_config('simplycount.tax_profile', 'off', true);
  perform private.audit(p_company_id, 'perfil', 'Perfil tributario actualizado');
end;
$$;

-- Impuestos › configuración (versión anterior de la pantalla): también mantiene al día los códigos del RUT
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
declare
  v_resp text[];
  v_rut  text[];
  v_type text;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cambiar la configuración de impuestos';
  end if;
  if p_vat_period not in ('bimestral', 'cuatrimestral') then
    raise exception 'El periodo de IVA es bimestral o cuatrimestral';
  end if;
  select fiscal_responsibilities, rut_responsibilities, person_type into v_resp, v_rut, v_type from public.companies where id = p_company_id;
  v_resp := array_remove(array_remove(coalesce(v_resp, '{}'), 'O-13'), case when coalesce(p_large_taxpayer, false) then 'R-99-PN' end);
  if coalesce(p_large_taxpayer, false) then
    v_resp := array_append(v_resp, 'O-13');
  end if;
  if cardinality(v_resp) = 0 then
    v_resp := '{R-99-PN}';
  end if;
  v_rut := array(select x from unnest(coalesce(v_rut, '{}')) x where x not in ('48', '49', '53', '13', '07'));
  v_rut := v_rut || case when coalesce(p_vat_responsible, true) then '48' when v_type = 'natural' then '49' else '53' end;
  if coalesce(p_large_taxpayer, false) then
    v_rut := v_rut || '13'::text;
  end if;
  if coalesce(p_withholding_agent, true) then
    v_rut := v_rut || '07'::text;
  end if;
  perform set_config('simplycount.tax_profile', 'on', true);
  update public.companies
     set vat_responsible = coalesce(p_vat_responsible, true), vat_period = p_vat_period,
         withholding_agent = coalesce(p_withholding_agent, true), large_taxpayer = coalesce(p_large_taxpayer, false),
         fiscal_responsibilities = (select array_agg(distinct x order by x) from unnest(v_resp) x),
         rut_responsibilities = (select array_agg(distinct x order by x) from unnest(v_rut) x)
   where id = p_company_id;
  perform set_config('simplycount.tax_profile', 'off', true);
end;
$$;

revoke all on function public.protect_tax_profile() from public, anon, authenticated;
revoke all on function public.save_tax_profile(uuid, jsonb) from public, anon;
revoke all on function public.set_tax_settings(uuid, boolean, text, boolean, boolean) from public, anon;
grant execute on function public.save_tax_profile(uuid, jsonb) to authenticated;
grant execute on function public.set_tax_settings(uuid, boolean, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
