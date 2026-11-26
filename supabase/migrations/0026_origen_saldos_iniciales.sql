-- SimplyCount: origen y soporte de cada saldo inicial.
-- Solo guarda la información para explicar el saldo; no cambia el asiento de apertura.

create table if not exists public.opening_balance_sources (
  company_id uuid not null references public.companies(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  origin text not null check (origin in ('venta', 'salarios', 'pagos', 'prestamo', 'otro')),
  has_support boolean not null default false,
  primary key (company_id, account_id)
);

alter table public.opening_balance_sources enable row level security;

create policy "miembros ven el origen de los saldos"
  on public.opening_balance_sources for select
  using (public.is_member(company_id));

create or replace function public.save_opening_balance_sources(p_company_id uuid, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  line jsonb;
  done boolean;
  saved integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cambiar los saldos de esta empresa';
  end if;

  select other_balances_done into done from public.companies where id = p_company_id;
  if done then
    raise exception 'Los saldos iniciales ya fueron registrados';
  end if;

  for line in select * from jsonb_array_elements(p_lines) loop
    insert into public.opening_balance_sources (company_id, account_id, origin, has_support)
    values (
      p_company_id,
      (line ->> 'account_id')::uuid,
      line ->> 'origin',
      coalesce((line ->> 'has_support')::boolean, false)
    )
    on conflict (company_id, account_id)
    do update set origin = excluded.origin, has_support = excluded.has_support;
    saved := saved + 1;
  end loop;

  return saved;
end;
$$;

revoke all on function public.save_opening_balance_sources(uuid, jsonb) from public;
grant execute on function public.save_opening_balance_sources(uuid, jsonb) to authenticated;
