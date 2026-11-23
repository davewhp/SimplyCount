-- 0023 · Rentabilidad
-- Estado de resultados por mes (de una o varias empresas), rentabilidad por producto y por cliente, y los
-- totales del balance para el ROE y el ROA. Solo leen: cada función revisa que quien pregunta sea miembro
-- de la empresa y devuelve pocas filas (una por mes, producto o cliente).
-- También corrige balance_sheet (sin uso en la app): sumaba los gastos a la utilidad del ejercicio.
set search_path = public, extensions;

-- 1) Estado de resultados por empresa y mes, en positivo según la naturaleza de cada grupo del PUC.
--    depreciation e impairment ya están dentro de admin/selling: van aparte para el EBITDA y los avisos.
create or replace function public.profitability_months(p_company_ids uuid[], p_from date, p_to date)
returns table (
  company_id     uuid,
  month          text,
  sales          numeric,  -- 41 ingresos operacionales (neto de devoluciones)
  other_income   numeric,  -- 42 a 49
  cost           numeric,  -- 6 y 7 costos de ventas y de producción
  admin          numeric,  -- 51 gastos de administración
  selling        numeric,  -- 52 gastos de ventas
  other_expenses numeric,  -- 53 y 55 a 59
  income_tax     numeric,  -- 54 impuesto de renta
  depreciation   numeric,  -- 5160, 5165, 5260, 5265
  impairment     numeric   -- 5199, 5299 deterioro (provisiones)
)
language sql
stable
security definer
set search_path = public
as $$
  with ids as (
    select distinct c from unnest(coalesce(p_company_ids, '{}'::uuid[])) c where public.is_member(c)
  )
  select jl.company_id,
         to_char(je.entry_date, 'YYYY-MM'),
         coalesce(sum(jl.credit - jl.debit) filter (where left(a.code, 2) = '41'), 0),
         coalesce(sum(jl.credit - jl.debit) filter (where left(a.code, 1) = '4' and left(a.code, 2) <> '41'), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 1) in ('6', '7')), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 2) = '51'), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 2) = '52'), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 1) = '5' and left(a.code, 2) not in ('51', '52', '54')), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 2) = '54'), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 4) in ('5160', '5165', '5260', '5265')), 0),
         coalesce(sum(jl.debit - jl.credit) filter (where left(a.code, 4) in ('5199', '5299')), 0)
    from public.journal_lines jl
    join public.journal_entries je on je.id = jl.entry_id
    join public.accounts a on a.id = jl.account_id
   where jl.company_id in (select c from ids)
     and je.status = 'posted'
     and je.entry_date between p_from and p_to
     and left(a.code, 1) in ('4', '5', '6', '7')
   group by 1, 2
   order by 1, 2;
$$;

-- 2) Por producto: ventas sin IVA de las facturas del periodo y su costo según el kárdex (costo promedio)
create or replace function public.profitability_products(p_company_id uuid, p_from date, p_to date)
returns table (product_id uuid, name text, code text, kind text, quantity numeric, sales numeric, cost numeric, invoices bigint)
language sql
stable
security definer
set search_path = public
as $$
  with inv as (
    select i.id
      from public.sales_invoices i
     where i.company_id = p_company_id
       and (select public.is_member(p_company_id))
       and i.status in ('posted', 'written_off')
       and i.issue_date between p_from and p_to
  ),
  lines as (
    select l.product_id, coalesce(p.name, 'Otros conceptos') as name, p.code, coalesce(p.kind, l.kind) as kind,
           sum(l.quantity) as quantity, sum(l.base) as sales, count(distinct l.invoice_id) as invoices
      from public.sales_invoice_lines l
      join inv on inv.id = l.invoice_id
      left join public.products p on p.id = l.product_id
     group by 1, 2, 3, 4
  ),
  costs as (
    select m.product_id, -sum(m.total_cost) as cost
      from public.inventory_movements m
      join inv on inv.id = m.sales_invoice_id
     where m.kind = 'venta'
     group by 1
  )
  select l.product_id, l.name, l.code, l.kind, l.quantity, l.sales, coalesce(c.cost, 0), l.invoices
    from lines l
    left join costs c on c.product_id = l.product_id
   order by l.sales - coalesce(c.cost, 0) desc, l.name;
$$;

-- 3) Por cliente: lo que se le vendió en el periodo, su costo y lo que debe hoy (facturas contabilizadas)
create or replace function public.profitability_clients(p_company_id uuid, p_from date, p_to date)
returns table (tercero_id uuid, name text, invoices bigint, sales numeric, cost numeric, receivable numeric)
language sql
stable
security definer
set search_path = public
as $$
  with inv as (
    select i.id, i.tercero_id, i.subtotal - i.discount as base
      from public.sales_invoices i
     where i.company_id = p_company_id
       and (select public.is_member(p_company_id))
       and i.status in ('posted', 'written_off')
       and i.issue_date between p_from and p_to
  ),
  costs as (
    select m.sales_invoice_id, -sum(m.total_cost) as cost
      from public.inventory_movements m
      join inv on inv.id = m.sales_invoice_id
     where m.kind = 'venta'
     group by 1
  ),
  ar as (
    select i.tercero_id, sum(i.net_total - i.paid) as receivable
      from public.sales_invoices i
     where i.company_id = p_company_id
       and (select public.is_member(p_company_id))
       and i.status = 'posted'
     group by 1
  )
  select inv.tercero_id, t.name, count(*)::bigint, sum(inv.base), sum(coalesce(c.cost, 0)), coalesce(max(ar.receivable), 0)
    from inv
    join public.terceros t on t.id = inv.tercero_id
    left join costs c on c.sales_invoice_id = inv.id
    left join ar on ar.tercero_id = inv.tercero_id
   group by inv.tercero_id, t.name
   order by sum(inv.base) - sum(coalesce(c.cost, 0)) desc, t.name;
$$;

-- 4) Activo, pasivo y patrimonio a una fecha (el patrimonio incluye el resultado que no se ha cerrado)
create or replace function public.balance_totals(p_company_id uuid, p_date date)
returns table (assets numeric, liabilities numeric, equity numeric)
language sql
stable
security definer
set search_path = public
as $$
  with mov as (
    select left(a.code, 1) as cls, sum(jl.debit - jl.credit) as d
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id
       and (select public.is_member(p_company_id))
       and je.status = 'posted'
       and je.entry_date <= p_date
       and left(a.code, 1) in ('1', '2', '3', '4', '5', '6', '7')
     group by 1
  )
  select coalesce(sum(d) filter (where cls = '1'), 0),
         coalesce(-sum(d) filter (where cls = '2'), 0),
         coalesce(-sum(d) filter (where cls in ('3', '4', '5', '6', '7')), 0)
    from mov;
$$;

-- 5) balance_sheet: la utilidad del ejercicio es ingresos menos costos y gastos
create or replace function public.balance_sheet(p_company_id uuid, p_date date default null)
returns table (
  section text,
  code    text,
  name    text,
  amount  numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with tb as (
    select * from public.trial_balance(p_company_id, p_date)
  ),
  grp as (
    select
      left(code, 1) as cls,
      left(code, 2) as grp_code,
      sum(
        case when left(code, 1) = '1'
             then total_debit - total_credit
             else total_credit - total_debit
        end
      ) as amount
    from tb
    where left(code, 1) in ('1', '2', '3')
    group by 1, 2
  ),
  utilidad as (
    select coalesce(sum(total_credit - total_debit), 0) as amount
    from tb
    where left(code, 1) in ('4', '5', '6', '7')
  )
  select
    case cls when '1' then 'activo' when '2' then 'pasivo' else 'patrimonio' end,
    grp_code,
    coalesce((select t.name from public.puc_template t where t.code = grp_code), grp_code),
    amount
  from grp
  union all
  select 'patrimonio', '36', 'Utilidad del ejercicio', amount
    from utilidad
  order by 1, 2;
$$;

revoke all on function public.profitability_months(uuid[], date, date) from public, anon;
revoke all on function public.profitability_products(uuid, date, date) from public, anon;
revoke all on function public.profitability_clients(uuid, date, date) from public, anon;
revoke all on function public.balance_totals(uuid, date) from public, anon;
grant execute on function public.profitability_months(uuid[], date, date) to authenticated;
grant execute on function public.profitability_products(uuid, date, date) to authenticated;
grant execute on function public.profitability_clients(uuid, date, date) to authenticated;
grant execute on function public.balance_totals(uuid, date) to authenticated;

notify pgrst, 'reload schema';
