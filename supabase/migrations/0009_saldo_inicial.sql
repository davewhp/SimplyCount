-- SimplyCount: saldo inicial por cuenta de tesorería.
-- Permite registrar el saldo de una cuenta creada después del asiento de apertura,
-- una sola vez por cuenta, aunque la empresa ya tenga movimientos.

-- 1) Trazabilidad: concepto usado por cada asiento de tesorería
alter table public.journal_entries
  add column concept_id uuid references public.movement_concepts(id);

-- 2) Concepto de saldo inicial (entrada, contrapartida en capital)
insert into public.movement_concepts (company_id, code, name, direction, puc_code)
values (null, 'SALDO_INI', 'Saldo inicial de cuenta', 'entrada', '3105');

-- 3) Registrar entrada o salida (reemplaza la versión anterior con las nuevas reglas)
create or replace function public.register_cash_movement(
  p_company_id   uuid,
  p_treasury_id  uuid,
  p_concept_id   uuid,
  p_date         date,
  p_amount       numeric,
  p_description  text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t           record;
  c           record;
  concept_acc uuid;
  amount      numeric(18,2);
  entry_id    uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar movimientos en esta empresa';
  end if;

  amount := round(coalesce(p_amount, 0), 2);
  if amount <= 0 then
    raise exception 'El monto debe ser mayor a cero';
  end if;

  select * into t from public.treasury_accounts
   where id = p_treasury_id and company_id = p_company_id and is_active;
  if not found then
    raise exception 'Cuenta de tesorería no válida';
  end if;

  select * into c from public.movement_concepts
   where id = p_concept_id
     and (company_id = p_company_id or company_id is null)
     and is_active;
  if not found then
    raise exception 'Concepto no válido';
  end if;

  -- Reglas del saldo inicial de cuenta
  if c.code = 'SALDO_INI' then
    if exists (
      select 1 from public.journal_entries
       where treasury_account_id = t.id
         and concept_id = c.id
         and status = 'posted'
    ) then
      raise exception 'Esta cuenta ya tiene saldo inicial registrado';
    end if;

    if exists (
      select 1 from public.journal_entries
       where treasury_account_id = t.id
         and status = 'posted'
         and (concept_id is null or concept_id <> c.id)
    ) then
      raise exception 'Registra el saldo inicial de esta cuenta antes de otros movimientos';
    end if;
  end if;

  select id into concept_acc from public.accounts
   where company_id = p_company_id and code = c.puc_code;
  if concept_acc is null then
    raise exception 'La empresa no tiene la cuenta % que usa el concepto', c.puc_code;
  end if;

  insert into public.journal_entries
    (company_id, entry_date, description, status, created_by, treasury_account_id, concept_id)
  values
    (p_company_id, p_date, coalesce(nullif(trim(p_description), ''), c.name), 'draft',
     auth.uid(), t.id, c.id)
  returning id into entry_id;

  if c.direction = 'entrada' then
    -- Entra dinero: débito en la tesorería, crédito en el concepto
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, t.account_id, amount, 0),
           (entry_id, p_company_id, concept_acc, 0, amount);
  else
    -- Sale dinero: débito en el concepto, crédito en la tesorería
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, concept_acc, amount, 0),
           (entry_id, p_company_id, t.account_id, 0, amount);
  end if;

  update public.journal_entries set status = 'posted' where id = entry_id;

  return entry_id;
end;
$$;

revoke all on function public.register_cash_movement(uuid, uuid, uuid, date, numeric, text) from public;
grant execute on function public.register_cash_movement(uuid, uuid, uuid, date, numeric, text) to authenticated;
