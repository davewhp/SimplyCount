-- SimplyCount: anulación de asientos (con asiento inverso) y estados financieros.
-- Principio: un asiento contabilizado nunca se borra ni se edita. Para anularlo se crea
-- un asiento inverso y ambos quedan en el libro, con trazabilidad entre sí.

-- 1) Trazabilidad de anulaciones
alter table public.journal_entries
  add column reversal_of uuid references public.journal_entries(id),
  add column reversed_by uuid references public.journal_entries(id);

-- 2) Anular un asiento: crea el asiento inverso (débitos y créditos intercambiados)
create or replace function public.reverse_journal_entry(
  p_entry_id uuid,
  p_date     date default null,
  p_reason   text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  e      public.journal_entries%rowtype;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into e from public.journal_entries where id = p_entry_id;
  if not found then
    raise exception 'El asiento no existe';
  end if;

  if not public.is_member(e.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular asientos en esta empresa';
  end if;
  if e.status <> 'posted' then
    raise exception 'Solo se pueden anular asientos contabilizados';
  end if;
  if e.is_opening then
    raise exception 'El asiento de apertura no se puede anular';
  end if;
  if e.reversed_by is not null then
    raise exception 'Este asiento ya fue anulado';
  end if;
  if e.reversal_of is not null then
    raise exception 'Un asiento de anulación no se puede volver a anular';
  end if;

  insert into public.journal_entries
    (company_id, entry_date, description, status, created_by, reversal_of)
  values
    (e.company_id,
     coalesce(p_date, current_date),
     'Anulación: ' || e.description || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''),
     'draft', auth.uid(), e.id)
  returning id into new_id;

  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  select new_id, company_id, account_id, credit, debit
    from public.journal_lines
   where entry_id = e.id;

  -- El trigger assert_entry_balanced valida el inverso; si algo falla, se revierte todo
  update public.journal_entries set status = 'posted' where id = new_id;
  update public.journal_entries set reversed_by = new_id where id = e.id;

  return new_id;
end;
$$;

revoke all on function public.reverse_journal_entry(uuid, date, text) from public;
grant execute on function public.reverse_journal_entry(uuid, date, text) to authenticated;

-- 3) Balance general resumido por grupo del PUC (1 = activo, 2 = pasivo, 3 = patrimonio).
--    La utilidad del ejercicio (clases 4 a 7) se suma al patrimonio, porque aún no hay cierre.
--    Security invoker: cada usuario solo ve lo que su RLS permite.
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
    select coalesce(sum(
             case when left(code, 1) = '4'
                  then total_credit - total_debit
                  else total_debit - total_credit
             end), 0) as amount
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

-- 4) Estado de resultados por grupo del PUC en un rango de fechas
create or replace function public.income_statement(
  p_company_id uuid,
  p_from       date,
  p_to         date
)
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
  with mov as (
    select a.code, jl.debit, jl.credit
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id
       and je.status = 'posted'
       and je.entry_date between p_from and p_to
       and left(a.code, 1) in ('4', '5', '6', '7')
  )
  select
    case left(code, 1)
      when '4' then 'ingresos'
      when '5' then 'gastos'
      else 'costos'
    end,
    left(code, 2),
    coalesce((select t.name from public.puc_template t where t.code = left(code, 2)), left(code, 2)),
    sum(case when left(code, 1) = '4' then credit - debit else debit - credit end)
  from mov
  group by 1, 2
  order by 1, 2;
$$;

grant execute on function public.balance_sheet(uuid, date) to authenticated;
grant execute on function public.income_statement(uuid, date, date) to authenticated;
