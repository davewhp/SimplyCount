-- SimplyCount: asiento de apertura (saldos iniciales) por empresa.

-- 1) Marca de asiento de apertura
alter table public.journal_entries
  add column is_opening boolean not null default false;

-- Solo un asiento de apertura por empresa
create unique index journal_entries_one_opening_per_company
  on public.journal_entries (company_id)
  where is_opening;

-- 2) Reemplazo de la función: ahora acepta p_is_opening
drop function if exists public.create_journal_entry(uuid, date, text, jsonb, boolean);

create or replace function public.create_journal_entry(
  p_company_id  uuid,
  p_entry_date  date,
  p_description text,
  p_lines       jsonb,
  p_post        boolean default false,
  p_is_opening  boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_entry_id uuid;
  l jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar asientos en esta empresa';
  end if;

  if coalesce(trim(p_description), '') = '' then
    raise exception 'La descripción es obligatoria';
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'Un asiento necesita al menos dos líneas';
  end if;

  -- Solo cuentas imputables: código de 4 dígitos o más, activas y de esta empresa
  for l in select * from jsonb_array_elements(p_lines) loop
    if not exists (
      select 1 from public.accounts a
       where a.id = (l->>'account_id')::uuid
         and a.company_id = p_company_id
         and a.is_active
         and length(a.code) >= 4
    ) then
      raise exception 'Cuenta no válida para movimientos: %', l->>'account_id';
    end if;
  end loop;

  if p_is_opening then
    if exists (select 1 from public.journal_entries where company_id = p_company_id and is_opening) then
      raise exception 'Esta empresa ya tiene un asiento de apertura';
    end if;

    if exists (select 1 from public.journal_entries where company_id = p_company_id and status = 'posted') then
      raise exception 'Registra el asiento de apertura antes de otros movimientos';
    end if;

    -- El asiento de apertura solo usa cuentas de balance (clases 1, 2 y 3)
    for l in select * from jsonb_array_elements(p_lines) loop
      if not exists (
        select 1 from public.accounts a
         where a.id = (l->>'account_id')::uuid
           and left(a.code, 1) in ('1', '2', '3')
      ) then
        raise exception 'El asiento de apertura solo admite cuentas de balance (clases 1, 2 y 3)';
      end if;
    end loop;

    if not p_post then
      raise exception 'El asiento de apertura se contabiliza de inmediato';
    end if;
  end if;

  insert into public.journal_entries (company_id, entry_date, description, status, created_by, is_opening)
  values (p_company_id, p_entry_date, trim(p_description), 'draft', auth.uid(), p_is_opening)
  returning id into new_entry_id;

  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  select new_entry_id,
         p_company_id,
         (x->>'account_id')::uuid,
         coalesce((x->>'debit')::numeric, 0),
         coalesce((x->>'credit')::numeric, 0)
    from jsonb_array_elements(p_lines) as x;

  -- Al contabilizar, assert_entry_balanced valida que cuadre; si no, se revierte todo
  if p_post then
    update public.journal_entries set status = 'posted' where id = new_entry_id;
  end if;

  return new_entry_id;
end;
$$;

revoke all on function public.create_journal_entry(uuid, date, text, jsonb, boolean, boolean) from public;
grant execute on function public.create_journal_entry(uuid, date, text, jsonb, boolean, boolean) to authenticated;
