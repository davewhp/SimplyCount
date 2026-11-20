-- SimplyCount: configuración inicial de la empresa.
-- Al registrar una empresa se piden sus cuentas de tesorería y el saldo de cada una
-- a una fecha de corte (anterior a hoy). Todo en una sola transacción.

-- 1) Estado de la configuración inicial
alter table public.companies
  add column cutoff_date date,
  add column setup_completed boolean not null default false;

-- 2) Completar la configuración: crea el PUC si falta, las cuentas y sus saldos iniciales
create or replace function public.complete_company_setup(
  p_company_id  uuid,
  p_cutoff_date date,
  p_accounts    jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  a            jsonb;
  tr_id        uuid;
  saldo_ini_id uuid;
  amount       numeric(18,2);
  already_done boolean;
  total        integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede configurar la empresa';
  end if;

  select setup_completed into already_done
    from public.companies where id = p_company_id;
  if already_done then
    raise exception 'La configuración inicial ya fue completada';
  end if;

  -- La fecha de corte es anterior a hoy: los movimientos de hoy quedan pendientes
  if p_cutoff_date is null or p_cutoff_date >= current_date then
    raise exception 'La fecha de corte debe ser anterior a hoy';
  end if;

  if jsonb_typeof(p_accounts) <> 'array' or jsonb_array_length(p_accounts) = 0 then
    raise exception 'Agrega al menos una cuenta de tesorería';
  end if;

  -- El PUC se carga si la empresa todavía no tiene cuentas
  if not exists (select 1 from public.accounts where company_id = p_company_id) then
    perform public.seed_company_puc(p_company_id);
  end if;

  select id into saldo_ini_id from public.movement_concepts
   where code = 'SALDO_INI' and company_id is null;

  for a in select * from jsonb_array_elements(p_accounts) loop
    amount := round(coalesce((a->>'balance')::numeric, 0), 2);
    if amount < 0 then
      raise exception 'El saldo de "%" no puede ser negativo', a->>'name';
    end if;

    tr_id := public.create_treasury_account(
      p_company_id,
      (a->>'kind')::public.treasury_kind,
      nullif(a->>'bank_id', '')::uuid,
      a->>'name',
      nullif(a->>'last4', '')
    );

    if amount > 0 then
      perform public.register_cash_movement(
        p_company_id,
        tr_id,
        saldo_ini_id,
        p_cutoff_date,
        amount,
        'Saldo inicial a fecha de corte'
      );
    end if;

    total := total + 1;
  end loop;

  update public.companies
     set cutoff_date = p_cutoff_date,
         setup_completed = true
   where id = p_company_id;

  return total;
end;
$$;

revoke all on function public.complete_company_setup(uuid, date, jsonb) from public;
grant execute on function public.complete_company_setup(uuid, date, jsonb) to authenticated;
