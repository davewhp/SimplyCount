-- SimplyCount: conciliación bancaria básica, saldos iniciales de otras cuentas
-- y cuota de empresas por cuenta (2 incluidas; las adicionales se cobran aparte).

-- 1) Conciliación: marca los movimientos que ya aparecen en el extracto
alter table public.journal_lines
  add column reconciled_on date;

create or replace function public.mark_reconciled(
  p_company_id uuid,
  p_line_ids   uuid[],
  p_date       date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para conciliar en esta empresa';
  end if;

  -- p_date null desmarca los movimientos. Solo afecta líneas de asientos contabilizados.
  update public.journal_lines jl
     set reconciled_on = p_date
   where jl.company_id = p_company_id
     and jl.id = any(p_line_ids)
     and exists (
       select 1 from public.journal_entries je
        where je.id = jl.entry_id and je.status = 'posted'
     );

  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.mark_reconciled(uuid, uuid[], date) from public;
grant execute on function public.mark_reconciled(uuid, uuid[], date) to authenticated;

-- 2) Saldos iniciales de cuentas que no son de tesorería (cartera, inventarios, proveedores,
--    capital, etc.). Se registran en UN asiento a la fecha de corte; la diferencia va a capital (3105).
alter table public.companies
  add column other_balances_done boolean not null default false;

create or replace function public.register_other_opening_balances(
  p_company_id uuid,
  p_lines      jsonb   -- [{"account_id": "...", "amount": 1000}, ...] montos positivos en su naturaleza
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff  date;
  v_done    boolean;
  l         jsonb;
  acc       public.accounts%rowtype;
  capital   uuid;
  amt       numeric(18,2);
  net       numeric(18,2) := 0;
  n_lines   integer := 0;
  entry_id  uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede cargar saldos iniciales';
  end if;

  select cutoff_date, other_balances_done into v_cutoff, v_done
    from public.companies where id = p_company_id;
  if v_cutoff is null then
    raise exception 'Primero completa la configuración inicial de la empresa';
  end if;
  if v_done then
    raise exception 'Los saldos iniciales de otras cuentas ya fueron registrados';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Ingresa al menos un saldo';
  end if;

  select id into capital from public.accounts
   where company_id = p_company_id and code = '3105';
  if capital is null then
    raise exception 'La empresa no tiene la cuenta 3105 (capital)';
  end if;

  insert into public.journal_entries (company_id, entry_date, description, status, created_by)
  values (p_company_id, v_cutoff, 'Saldos iniciales a fecha de corte (otras cuentas)', 'draft', auth.uid())
  returning id into entry_id;

  for l in select * from jsonb_array_elements(p_lines) loop
    amt := round(coalesce((l->>'amount')::numeric, 0), 2);
    if amt = 0 then
      continue;
    end if;
    if amt < 0 then
      raise exception 'Los saldos no pueden ser negativos';
    end if;

    select * into acc from public.accounts
     where id = (l->>'account_id')::uuid
       and company_id = p_company_id
       and length(code) >= 4
       and left(code, 1) in ('1', '2', '3')
       and code <> '3105';
    if not found then
      raise exception 'Cuenta no válida para saldo inicial (solo cuentas de balance imputables)';
    end if;
    if exists (select 1 from public.treasury_accounts t where t.account_id = acc.id) then
      raise exception 'Las cuentas de tesorería se registran en la configuración inicial';
    end if;

    if acc.nature = 'debit' then
      insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
      values (entry_id, p_company_id, acc.id, amt, 0);
      net := net + amt;
    else
      insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
      values (entry_id, p_company_id, acc.id, 0, amt);
      net := net - amt;
    end if;
    n_lines := n_lines + 1;
  end loop;

  if n_lines = 0 then
    raise exception 'Ingresa al menos un saldo mayor a cero';
  end if;

  -- Contrapartida en capital: si el neto es débito, capital recibe crédito, y viceversa
  if net > 0 then
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, capital, 0, net);
  elsif net < 0 then
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, capital, -net, 0);
  end if;

  update public.journal_entries set status = 'posted' where id = entry_id;
  update public.companies set other_balances_done = true where id = p_company_id;

  return entry_id;
end;
$$;

revoke all on function public.register_other_opening_balances(uuid, jsonb) from public;
grant execute on function public.register_other_opening_balances(uuid, jsonb) to authenticated;

-- 3) Cuota de empresas: cada cuenta incluye 2 empresas. Las adicionales se habilitan
--    con un pago único de 50.000 COP por empresa (el cobro con Wompi se conecta después;
--    mientras tanto, el dueño de la plataforma aumenta extra_slots manualmente).
create table public.user_company_quota (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  extra_slots  integer not null default 0 check (extra_slots >= 0)
);

alter table public.user_company_quota enable row level security;
create policy "usuario ve su cuota" on public.user_company_quota
  for select using (user_id = auth.uid());

create or replace function public.my_company_quota()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'allowed', 2 + coalesce((select q.extra_slots from public.user_company_quota q where q.user_id = auth.uid()), 0),
    'used',    (select count(*) from public.companies c where c.created_by = auth.uid())
  );
$$;

revoke all on function public.my_company_quota() from public;
grant execute on function public.my_company_quota() to authenticated;

-- create_company ahora respeta la cuota
create or replace function public.create_company(p_name text, p_nit text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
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
    raise exception 'Ya usaste tus % empresas incluidas. Cada empresa adicional cuesta 50.000 COP (pago único).', allowed;
  end if;

  insert into public.companies (name, nit, created_by)
  values (trim(p_name), trim(p_nit), auth.uid())
  returning id into new_id;

  insert into public.memberships (company_id, user_id, role)
  values (new_id, auth.uid(), 'owner');

  return new_id;
end;
$$;

revoke all on function public.create_company(text, text) from public;
grant execute on function public.create_company(text, text) to authenticated;
