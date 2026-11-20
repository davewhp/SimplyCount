-- SimplyCount: balance de prueba y libro mayor.
-- Solo cuentan los asientos contabilizados (status = 'posted').
-- Son security invoker: respetan RLS, así que cada usuario solo ve sus empresas.

-- Balance de prueba: saldo por cuenta con movimiento o saldo, hasta una fecha opcional
create or replace function public.trial_balance(p_company_id uuid, p_date_to date default null)
returns table (
  account_id   uuid,
  code         text,
  name         text,
  nature       public.account_nature,
  total_debit  numeric,
  total_credit numeric,
  balance      numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    a.id,
    a.code,
    a.name,
    a.nature,
    coalesce(sum(m.debit), 0),
    coalesce(sum(m.credit), 0),
    coalesce(
      sum(case when a.nature = 'debit' then m.debit - m.credit else m.credit - m.debit end),
      0
    )
  from public.accounts a
  left join (
    select jl.account_id, jl.debit, jl.credit
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
     where je.company_id = p_company_id
       and je.status = 'posted'
       and (p_date_to is null or je.entry_date <= p_date_to)
  ) m on m.account_id = a.id
  where a.company_id = p_company_id
  group by a.id, a.code, a.name, a.nature
  order by a.code;
$$;

-- Libro mayor: movimientos de una cuenta con saldo acumulado
create or replace function public.account_ledger(p_company_id uuid, p_account_id uuid)
returns table (
  entry_id        uuid,
  entry_date      date,
  description     text,
  debit           numeric,
  credit          numeric,
  running_balance numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with movs as (
    select je.id as entry_id,
           je.entry_date,
           je.description,
           je.created_at,
           jl.id as line_id,
           jl.debit,
           jl.credit,
           a.nature
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id
       and jl.account_id = p_account_id
       and je.status = 'posted'
  )
  select
    entry_id,
    entry_date,
    description,
    debit,
    credit,
    sum(case when nature = 'debit' then debit - credit else credit - debit end)
      over (order by entry_date, created_at, line_id)
  from movs
  order by entry_date, created_at, line_id;
$$;

grant execute on function public.trial_balance(uuid, date) to authenticated;
grant execute on function public.account_ledger(uuid, uuid) to authenticated;
