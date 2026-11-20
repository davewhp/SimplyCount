-- SimplyCount: registro de asientos contables (partida doble) en una sola transacción.

-- 1) Guardia: una línea solo puede usar cuentas de la MISMA empresa.
--    Cierra el hueco de insertar líneas directo con un account_id ajeno.
create or replace function public.assert_line_account_company()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.accounts a
     where a.id = new.account_id
       and a.company_id = new.company_id
  ) then
    raise exception 'La cuenta no pertenece a esta empresa';
  end if;
  return new;
end;
$$;

create trigger journal_lines_account_company
  before insert or update on public.journal_lines
  for each row execute function public.assert_line_account_company();

-- 2) Crear asiento: valida permisos, cuentas y partida doble; todo o nada.
--    p_lines: [{"account_id": "...", "debit": 100, "credit": 0}, ...]
create or replace function public.create_journal_entry(
  p_company_id  uuid,
  p_entry_date  date,
  p_description text,
  p_lines       jsonb,
  p_post        boolean default false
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

  insert into public.journal_entries (company_id, entry_date, description, status, created_by)
  values (p_company_id, p_entry_date, trim(p_description), 'draft', auth.uid())
  returning id into new_entry_id;

  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  select new_entry_id,
         p_company_id,
         (x->>'account_id')::uuid,
         coalesce((x->>'debit')::numeric, 0),
         coalesce((x->>'credit')::numeric, 0)
    from jsonb_array_elements(p_lines) as x;

  -- Al contabilizar, el trigger assert_entry_balanced valida que cuadre; si no, se revierte todo
  if p_post then
    update public.journal_entries set status = 'posted' where id = new_entry_id;
  end if;

  return new_entry_id;
end;
$$;

revoke all on function public.create_journal_entry(uuid, date, text, jsonb, boolean) from public;
grant execute on function public.create_journal_entry(uuid, date, text, jsonb, boolean) to authenticated;
