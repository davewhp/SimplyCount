-- SimplyCount: flujo de caja más rápido.
--
-- La primera versión de public.cash_flow_months (0031) revisaba, línea por línea, si el asiento tenía líneas
-- fuera de caja y bancos; con las políticas de seguridad de cada fila eso crecía al cuadrado. Esta lee las
-- líneas del periodo una sola vez y marca los asientos que solo mueven plata entre cuentas propias.
-- Mismo resultado: entradas y salidas de caja y bancos por mes, sin traslados entre cuentas propias ni saldos
-- iniciales.

set search_path = public, extensions;

create or replace function public.cash_flow_months(p_company_id uuid, p_months integer default 12)
returns table (month date, inflow numeric, outflow numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with months as (
    select (date_trunc('month', (now() at time zone 'America/Bogota')::date) - make_interval(months => n))::date as month
      from generate_series(0, least(greatest(p_months, 1), 36) - 1) as n
  ),
  caja as materialized (
    select distinct t.account_id from public.treasury_accounts t where t.company_id = p_company_id
  ),
  lineas as materialized (
    select jl.entry_id, je.entry_date, jl.debit, jl.credit, (c.account_id is not null) as es_caja
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      left join caja c on c.account_id = jl.account_id
     where jl.company_id = p_company_id
       and je.status = 'posted'
       and not je.is_opening
       and je.entry_date >= (select min(month) from months)
  ),
  -- Asientos que tocan caja o bancos y también otra cuenta (los demás son traslados entre cuentas propias)
  externos as (
    select entry_id from lineas group by entry_id having bool_or(es_caja) and bool_or(not es_caja)
  ),
  mov as (
    select date_trunc('month', l.entry_date)::date as month, l.debit, l.credit
      from lineas l
      join externos e on e.entry_id = l.entry_id
     where l.es_caja
  )
  select m.month,
         coalesce(sum(mov.debit), 0),
         coalesce(sum(mov.credit), 0)
    from months m
    left join mov on mov.month = m.month
   group by m.month
   order by m.month;
$$;

revoke all on function public.cash_flow_months(uuid, integer) from public, anon;
grant execute on function public.cash_flow_months(uuid, integer) to authenticated;
