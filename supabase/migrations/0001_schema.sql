-- SimplyCount: esquema base multiempresa con Row Level Security (RLS)
-- Cada empresa (company) solo es visible para sus miembros.

create extension if not exists "pgcrypto";

-- Empresas (cada cliente tiene su propia contabilidad)
create table public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  nit         text not null,
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now(),
  unique (nit)
);

-- Miembros de cada empresa con su rol
create type public.company_role as enum ('owner', 'accountant', 'viewer');

create table public.memberships (
  company_id  uuid not null references public.companies(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.company_role not null default 'viewer',
  created_at  timestamptz not null default now(),
  primary key (company_id, user_id)
);

-- Plan de cuentas (PUC)
create type public.account_nature as enum ('debit', 'credit');

create table public.accounts (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  code        text not null,
  name        text not null,
  nature      public.account_nature not null,
  parent_id   uuid references public.accounts(id),
  is_active   boolean not null default true,
  unique (company_id, code)
);

-- Asientos contables (partida doble)
create type public.entry_status as enum ('draft', 'posted', 'voided');

create table public.journal_entries (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  entry_date  date not null,
  description text not null,
  status      public.entry_status not null default 'draft',
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now()
);

create table public.journal_lines (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid not null references public.journal_entries(id) on delete cascade,
  company_id  uuid not null references public.companies(id) on delete cascade,
  account_id  uuid not null references public.accounts(id),
  debit       numeric(18,2) not null default 0 check (debit >= 0),
  credit      numeric(18,2) not null default 0 check (credit >= 0),
  check (not (debit > 0 and credit > 0)),
  check (debit > 0 or credit > 0)
);

-- Un asiento solo se puede contabilizar si sus débitos y créditos cuadran
create or replace function public.assert_entry_balanced()
returns trigger
language plpgsql
as $$
declare
  total_debit  numeric(18,2);
  total_credit numeric(18,2);
begin
  if new.status = 'posted' then
    select coalesce(sum(debit),0), coalesce(sum(credit),0)
      into total_debit, total_credit
      from public.journal_lines
     where entry_id = new.id;
    if total_debit <> total_credit or total_debit = 0 then
      raise exception 'El asiento no cuadra: débitos % créditos %', total_debit, total_credit;
    end if;
  end if;
  return new;
end;
$$;

create trigger journal_entries_balanced
  before insert or update on public.journal_entries
  for each row execute function public.assert_entry_balanced();

-- Función de pertenencia, usada por las políticas RLS
create or replace function public.is_member(cid uuid, min_role public.company_role default 'viewer')
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
     where m.company_id = cid
       and m.user_id = auth.uid()
       and (
         m.role = 'owner'
         or (min_role = 'viewer')
         or (min_role = 'accountant' and m.role = 'accountant')
       )
  );
$$;

-- Suscripciones anuales (cobro vía Wompi)
create type public.subscription_status as enum ('pending', 'active', 'expired', 'cancelled');

create table public.subscriptions (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  status        public.subscription_status not null default 'pending',
  period_start  date,
  period_end    date,
  wompi_ref     text unique,
  created_at    timestamptz not null default now()
);

-- Row Level Security: nada es visible sin pertenecer a la empresa
alter table public.companies        enable row level security;
alter table public.memberships      enable row level security;
alter table public.accounts         enable row level security;
alter table public.journal_entries  enable row level security;
alter table public.journal_lines    enable row level security;
alter table public.subscriptions    enable row level security;

create policy "miembros ven su empresa" on public.companies
  for select using (public.is_member(id));
create policy "dueño edita su empresa" on public.companies
  for update using (public.is_member(id, 'owner'));
create policy "usuario crea empresa" on public.companies
  for insert with check (created_by = auth.uid());

create policy "miembros ven membresías" on public.memberships
  for select using (public.is_member(company_id));
create policy "dueño gestiona membresías" on public.memberships
  for all using (public.is_member(company_id, 'owner'))
  with check (public.is_member(company_id, 'owner'));

create policy "miembros ven cuentas" on public.accounts
  for select using (public.is_member(company_id));
create policy "contador gestiona cuentas" on public.accounts
  for all using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

create policy "miembros ven asientos" on public.journal_entries
  for select using (public.is_member(company_id));
create policy "contador gestiona asientos" on public.journal_entries
  for all using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

create policy "miembros ven líneas" on public.journal_lines
  for select using (public.is_member(company_id));
create policy "contador gestiona líneas" on public.journal_lines
  for all using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

create policy "miembros ven suscripción" on public.subscriptions
  for select using (public.is_member(company_id));
-- Las suscripciones solo se escriben desde el servidor (service role / webhook de Wompi)
