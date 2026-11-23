-- 0024 · Tu panel: los módulos que usa cada empresa
-- La persona natural escoge libremente (al menos uno). La persona jurídica siempre tiene ventas y cobros,
-- compras y gastos, tesorería, impuestos y vencimientos, facturación electrónica y contabilidad; solo apaga
-- inventario, nómina, rentabilidad y conciliación bancaria. Apagar un módulo no borra nada: solo lo quita del menú.
-- modules en null = todo encendido (así quedan las empresas que ya existían).
set search_path = public, extensions;

alter table public.companies add column if not exists modules text[];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'companies_modules_ck') then
    alter table public.companies add constraint companies_modules_ck check (
      modules is null
      or (cardinality(modules) >= 1
          and modules <@ array['ventas', 'compras', 'inventario', 'tesoreria', 'nomina', 'rentabilidad', 'impuestos', 'fe', 'contabilidad', 'conciliacion']::text[]));
  end if;
end $$;

-- Los módulos solo cambian con set_company_modules; en persona jurídica lo básico queda siempre encendido
-- (también si el perfil tributario la cambia de natural a jurídica) y se guardan en el orden del menú.
create or replace function public.company_modules_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_all text[] := array['ventas', 'compras', 'inventario', 'tesoreria', 'nomina', 'rentabilidad', 'impuestos', 'fe', 'contabilidad', 'conciliacion'];
begin
  if tg_op = 'UPDATE' and new.modules is distinct from old.modules
     and coalesce(current_setting('simplycount.modules', true), '') <> 'on' then
    raise exception 'Los módulos de la empresa solo se cambian desde Tu panel';
  end if;
  if new.modules is not null then
    if new.person_type = 'juridica' then
      new.modules := new.modules || array['ventas', 'compras', 'tesoreria', 'impuestos', 'fe', 'contabilidad'];
    end if;
    new.modules := array(select a.k from unnest(v_all) with ordinality as a(k, i) where a.k = any(new.modules) order by a.i);
  end if;
  return new;
end;
$$;
drop trigger if exists companies_modules_guard on public.companies;
create trigger companies_modules_guard before insert or update on public.companies
  for each row execute function public.company_modules_guard();

-- Guarda los módulos (dueño o contador). Mientras el perfil tributario no esté completo, el asistente también
-- guarda el tipo de persona que escogió en el paso 1, porque de él depende qué es fijo.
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
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'Solo el dueño o el contador pueden cambiar los módulos de la empresa';
  end if;
  v_mods := array(select distinct trim(k) from unnest(coalesce(p_modules, '{}'::text[])) k where trim(k) <> '');
  if exists (select 1 from unnest(v_mods) k
              where k <> all (array['ventas', 'compras', 'inventario', 'tesoreria', 'nomina', 'rentabilidad', 'impuestos', 'fe', 'contabilidad', 'conciliacion'])) then
    raise exception 'Uno de los módulos no existe';
  end if;
  if cardinality(v_mods) = 0 then
    raise exception 'Escoge al menos un módulo';
  end if;
  if v_type is not null and v_type not in ('juridica', 'natural') then
    raise exception 'Escoge si la empresa es persona jurídica o persona natural';
  end if;
  select tax_profile_completed_at is not null into v_done from public.companies where id = p_company_id;

  perform set_config('simplycount.modules', 'on', true);
  update public.companies
     set modules = v_mods,
         person_type = case when v_type is not null and not v_done then v_type else person_type end
   where id = p_company_id
  returning modules into v_mods;
  perform set_config('simplycount.modules', 'off', true);
  return v_mods;
end;
$$;

revoke all on function public.company_modules_guard() from public, anon, authenticated;
revoke all on function public.set_company_modules(uuid, text[], text) from public, anon;
grant execute on function public.set_company_modules(uuid, text[], text) to authenticated;

notify pgrst, 'reload schema';
