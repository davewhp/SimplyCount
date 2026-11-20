-- SimplyCount: tesorería (caja, bancos, ahorros, billeteras) y conceptos de entrada/salida.
-- Cada cuenta de tesorería es una subcuenta del PUC; su saldo sale de los asientos.

-- 1) Catálogo de bancos y billeteras (global, solo lectura).
--    Lista INICIAL: validar contra la lista oficial de la Superfinanciera antes de producción.
create type public.bank_kind as enum ('banco', 'sedpe', 'billetera');

create table public.banks (
  id    uuid primary key default gen_random_uuid(),
  name  text not null unique,
  kind  public.bank_kind not null
);

alter table public.banks enable row level security;
create policy "catálogo de bancos visible" on public.banks
  for select to authenticated using (true);

insert into public.banks (name, kind) values
  ('Bancolombia', 'banco'),
  ('Banco de Bogotá', 'banco'),
  ('Davivienda', 'banco'),
  ('BBVA Colombia', 'banco'),
  ('Banco de Occidente', 'banco'),
  ('Banco Popular', 'banco'),
  ('Banco Caja Social', 'banco'),
  ('Scotiabank Colpatria', 'banco'),
  ('Banco Agrario de Colombia', 'banco'),
  ('Itaú', 'banco'),
  ('Banco GNB Sudameris', 'banco'),
  ('Banco Falabella', 'banco'),
  ('Banco Pichincha', 'banco'),
  ('AV Villas', 'banco'),
  ('Banco Finandina', 'banco'),
  ('Banco W', 'banco'),
  ('Banco Mundo Mujer', 'banco'),
  ('Bancoomeva', 'banco'),
  ('Lulo Bank', 'banco'),
  ('Nequi', 'billetera'),
  ('Daviplata', 'billetera');

-- 2) Cuentas de tesorería por empresa
create type public.treasury_kind as enum ('caja', 'banco', 'ahorros', 'billetera');

create table public.treasury_accounts (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  kind        public.treasury_kind not null,
  bank_id     uuid references public.banks(id),
  name        text not null,
  last4       text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  account_id  uuid not null references public.accounts(id),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  -- la caja no lleva banco; las demás sí
  check ((kind = 'caja' and bank_id is null) or (kind <> 'caja' and bank_id is not null))
);

alter table public.treasury_accounts enable row level security;
create policy "miembros ven tesorería" on public.treasury_accounts
  for select using (public.is_member(company_id));
-- Las escrituras solo se hacen con la función create_treasury_account

-- 3) Conceptos de entrada y salida (catálogo del sistema + los que cree cada empresa)
create type public.concept_direction as enum ('entrada', 'salida');

create table public.movement_concepts (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid references public.companies(id) on delete cascade, -- null = catálogo del sistema
  code        text not null,
  name        text not null,
  direction   public.concept_direction not null,
  puc_code    text not null,           -- cuenta del PUC a la que se contabiliza el concepto
  is_active   boolean not null default true
);

create unique index movement_concepts_global_code
  on public.movement_concepts (code) where company_id is null;
create unique index movement_concepts_company_code
  on public.movement_concepts (company_id, code) where company_id is not null;

alter table public.movement_concepts enable row level security;
create policy "conceptos visibles" on public.movement_concepts
  for select using (company_id is null or public.is_member(company_id));

insert into public.movement_concepts (company_id, code, name, direction, puc_code) values
  (null, 'ING_VTA',  'Ingreso por ventas',        'entrada', '4135'),
  (null, 'ING_CLI',  'Cobro a clientes',          'entrada', '1305'),
  (null, 'ING_FIN',  'Ingreso financiero',        'entrada', '4210'),
  (null, 'ING_SOC',  'Aporte de socios',          'entrada', '3105'),
  (null, 'PAG_PROV', 'Pago a proveedor',          'salida',  '2205'),
  (null, 'PAG_PER',  'Pago de nómina o personal', 'salida',  '5105'),
  (null, 'PAG_SERV', 'Pago de servicios',         'salida',  '5135'),
  (null, 'PAG_RET',  'Pago de retención en la fuente', 'salida', '2365'),
  (null, 'PAG_IVA',  'Pago de IVA',               'salida',  '2408'),
  (null, 'GTO_DIV',  'Gasto diverso',             'salida',  '5195'),
  (null, 'GTO_FIN',  'Gasto financiero',          'salida',  '5305');

-- 4) Trazabilidad: asiento generado por una entrada o salida de tesorería
alter table public.journal_entries
  add column treasury_account_id uuid references public.treasury_accounts(id);

-- 5) Crear cuenta de tesorería: genera la subcuenta del PUC automáticamente
create or replace function public.create_treasury_account(
  p_company_id uuid,
  p_kind       public.treasury_kind,
  p_bank_id    uuid,
  p_name       text,
  p_last4      text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  prefix    text;
  next_seq  integer;
  new_code  text;
  acc_id    uuid;
  tr_id     uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para crear cuentas de tesorería en esta empresa';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'El nombre de la cuenta es obligatorio';
  end if;

  prefix := case p_kind
    when 'caja'      then '110505'  -- caja general
    when 'banco'     then '111005'  -- bancos moneda nacional
    when 'billetera' then '111005'  -- billeteras digitales, dentro de bancos
    when 'ahorros'   then '112005'  -- cuentas de ahorro en bancos
  end;

  -- Siguiente número de 2 dígitos dentro del prefijo (p. ej. 11100501, 11100502)
  select coalesce(max(right(code, 2)::integer), 0) + 1
    into next_seq
    from public.accounts
   where company_id = p_company_id
     and length(code) = 8
     and left(code, 6) = prefix;

  if next_seq > 99 then
    raise exception 'Se alcanzó el máximo de cuentas de este tipo';
  end if;

  new_code := prefix || lpad(next_seq::text, 2, '0');

  insert into public.accounts (company_id, code, name, nature)
  values (p_company_id, new_code, trim(p_name), 'debit')
  returning id into acc_id;

  insert into public.treasury_accounts (company_id, kind, bank_id, name, last4, account_id)
  values (p_company_id, p_kind, p_bank_id, trim(p_name), nullif(trim(p_last4), ''), acc_id)
  returning id into tr_id;

  return tr_id;
end;
$$;

-- 6) Registrar entrada o salida: arma el asiento de dos líneas automáticamente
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

  select id into concept_acc from public.accounts
   where company_id = p_company_id and code = c.puc_code;
  if concept_acc is null then
    raise exception 'La empresa no tiene la cuenta % que usa el concepto', c.puc_code;
  end if;

  insert into public.journal_entries
    (company_id, entry_date, description, status, created_by, treasury_account_id)
  values
    (p_company_id, p_date, coalesce(nullif(trim(p_description), ''), c.name), 'draft', auth.uid(), t.id)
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

revoke all on function public.create_treasury_account(uuid, public.treasury_kind, uuid, text, text) from public;
grant execute on function public.create_treasury_account(uuid, public.treasury_kind, uuid, text, text) to authenticated;

revoke all on function public.register_cash_movement(uuid, uuid, uuid, date, numeric, text) from public;
grant execute on function public.register_cash_movement(uuid, uuid, uuid, date, numeric, text) to authenticated;
