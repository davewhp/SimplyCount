-- SimplyCount: Inicio a tu medida.
--
-- Cada persona arma su Inicio en cada empresa: qué tableros ve, en qué orden y de qué tamaño. Se guarda en
-- public.home_layouts, una fila por persona y empresa; sin fila, la persona ve el Inicio de siempre
-- («Restablecer» borra su fila). Nadie ve ni cambia el Inicio de otro, ni siquiera el dueño.
-- También dos consultas para tableros nuevos: en qué se va la plata (gastos y costos por cuenta) y el flujo
-- de caja de cada mes.

set search_path = public, extensions;

-- 1. El Inicio de cada persona en cada empresa -------------------------------------------------------------

create table public.home_layouts (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  layout     jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id),
  constraint home_layouts_layout_check check (jsonb_typeof(layout) = 'object' and length(layout::text) <= 8000)
);

comment on table public.home_layouts is 'Inicio a tu medida: los tableros que cada persona ve en el Inicio de cada empresa.';

create index home_layouts_user on public.home_layouts (user_id);

alter table public.home_layouts enable row level security;

create policy "cada quien ve su Inicio" on public.home_layouts
  for select to authenticated
  using (user_id = auth.uid() and public.is_member(company_id));

create policy "cada quien guarda su Inicio" on public.home_layouts
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(company_id));

create policy "cada quien cambia su Inicio" on public.home_layouts
  for update to authenticated
  using (user_id = auth.uid() and public.is_member(company_id))
  with check (user_id = auth.uid() and public.is_member(company_id));

create policy "cada quien vuelve al Inicio de siempre" on public.home_layouts
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.home_layouts from public, anon, authenticated;
grant select, insert, update, delete on public.home_layouts to authenticated;

create or replace function private.home_layouts_al_dia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger home_layouts_al_dia
  before update on public.home_layouts
  for each row execute function private.home_layouts_al_dia();

revoke all on function private.home_layouts_al_dia() from public, anon, authenticated;

-- 2. En qué se va la plata: gastos y costos por cuenta (4 dígitos) en un rango de fechas --------------------
-- Solo asientos contabilizados, como el estado de resultados.

create or replace function public.expense_breakdown(p_company_id uuid, p_from date, p_to date)
returns table (code text, name text, amount numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with mov as (
    select left(a.code, 4) as code, sum(jl.debit - jl.credit) as amount
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id
       and je.status = 'posted'
       and je.entry_date between p_from and p_to
       and left(a.code, 1) in ('5', '6', '7')
     group by left(a.code, 4)
  )
  select mov.code,
         coalesce((select t.name from public.puc_template t where t.code = mov.code),
                  (select c.name from public.accounts c where c.company_id = p_company_id and c.code = mov.code limit 1),
                  mov.code),
         mov.amount
    from mov
   where mov.amount <> 0
   order by mov.amount desc;
$$;

revoke all on function public.expense_breakdown(uuid, date, date) from public, anon;
grant execute on function public.expense_breakdown(uuid, date, date) to authenticated;

-- 3. Flujo de caja: lo que entra y sale de caja y bancos cada mes ------------------------------------------
-- Sin los traslados entre cuentas propias (asientos que solo tocan caja y bancos) ni los saldos iniciales.

create or replace function public.cash_flow_months(p_company_id uuid, p_months integer default 12)
returns table (month date, inflow numeric, outflow numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with caja as (
    select t.account_id from public.treasury_accounts t where t.company_id = p_company_id
  ),
  months as (
    select (date_trunc('month', (now() at time zone 'America/Bogota')::date) - make_interval(months => n))::date as month
      from generate_series(0, least(greatest(p_months, 1), 36) - 1) as n
  ),
  mov as (
    select date_trunc('month', je.entry_date)::date as month, jl.debit, jl.credit
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
     where jl.company_id = p_company_id
       and je.status = 'posted'
       and not je.is_opening
       and je.entry_date >= (select min(month) from months)
       and jl.account_id in (select account_id from caja)
       and exists (select 1 from public.journal_lines o
                    where o.entry_id = jl.entry_id
                      and o.account_id not in (select account_id from caja))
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
