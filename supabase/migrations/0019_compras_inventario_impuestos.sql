-- SimplyCount 0019: inventario con kardex (costo promedio), compras y gastos, cuentas por pagar,
-- pagos a proveedores, impuestos (IVA y retenciones), cierre de periodos, contacto de la página
-- de inicio y permisos más estrictos.
--
-- Inventario: cada producto con "controlar inventario" lleva su cantidad, su valor y su costo
--   promedio ponderado. Compras: entran al costo. Ventas: salen al costo promedio y crean el asiento
--   del costo de ventas (débito 6135, crédito 1435). El valor del kardex siempre es igual al saldo de 1435.
-- Compras: débito inventario (1435) o la cuenta del gasto, débito IVA descontable (2408); crédito
--   retenciones practicadas (2365xx, 2367, 2368) y proveedores (220505) o costos y gastos por pagar (233595).
-- Cierre: ningún asiento se puede crear, contabilizar, cambiar ni borrar con fecha igual o anterior
--   a companies.closed_through.

-- 0) Quien no ha iniciado sesión no puede llamar funciones que cambian datos
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef and p.proname not in ('is_member', 'mfa_ok', 'my_company_quota')
  loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from anon;

-- 1) Catálogo de nombres del PUC para las cuentas que la app crea al vuelo (cuentas y subcuentas)
create table if not exists public.puc_catalog (
  code   text primary key check (code ~ '^[0-9]{4}([0-9]{2}){0,2}$'),
  name   text not null,
  nature public.account_nature not null
);
alter table public.puc_catalog enable row level security;
drop policy if exists "todos ven el catálogo" on public.puc_catalog;
create policy "todos ven el catálogo" on public.puc_catalog for select using (auth.uid() is not null);
revoke insert, update, delete on public.puc_catalog from anon, authenticated;

insert into public.puc_catalog (code, name, nature) values
  ('1305', 'Clientes', 'debit'), ('1355', 'Anticipo de impuestos y contribuciones o saldos a favor', 'debit'),
  ('1435', 'Mercancías no fabricadas por la empresa', 'debit'),
  ('1524', 'Equipo de oficina', 'debit'), ('152405', 'Muebles y enseres', 'debit'),
  ('1528', 'Equipo de computación y comunicación', 'debit'), ('152805', 'Equipos de procesamiento de datos', 'debit'),
  ('2205', 'Proveedores nacionales', 'credit'), ('220505', 'Proveedores nacionales', 'credit'),
  ('2335', 'Costos y gastos por pagar', 'credit'), ('233595', 'Otros costos y gastos por pagar', 'credit'),
  ('2365', 'Retención en la fuente', 'credit'), ('236505', 'Retención en la fuente · salarios y pagos laborales', 'credit'),
  ('236515', 'Retención en la fuente · honorarios', 'credit'), ('236525', 'Retención en la fuente · servicios', 'credit'),
  ('236530', 'Retención en la fuente · arrendamientos', 'credit'), ('236540', 'Retención en la fuente · compras', 'credit'),
  ('2367', 'Impuesto a las ventas retenido', 'credit'), ('2368', 'Impuesto de industria y comercio retenido', 'credit'),
  ('2408', 'Impuesto sobre las ventas por pagar', 'credit'),
  ('3605', 'Utilidad del ejercicio', 'credit'), ('3610', 'Pérdida del ejercicio', 'debit'),
  ('5110', 'Honorarios', 'debit'), ('511010', 'Revisoría fiscal', 'debit'), ('511025', 'Asesoría jurídica', 'debit'),
  ('511030', 'Asesoría financiera y contable', 'debit'), ('511095', 'Otros honorarios', 'debit'),
  ('5120', 'Arrendamientos', 'debit'), ('512010', 'Arrendamiento de construcciones y edificaciones', 'debit'),
  ('5125', 'Contribuciones y afiliaciones', 'debit'), ('5130', 'Seguros', 'debit'),
  ('5135', 'Servicios', 'debit'), ('513505', 'Aseo y vigilancia', 'debit'), ('513520', 'Procesamiento electrónico de datos', 'debit'),
  ('513525', 'Acueducto y alcantarillado', 'debit'), ('513530', 'Energía eléctrica', 'debit'), ('513535', 'Teléfono e internet', 'debit'),
  ('513550', 'Transporte, fletes y acarreos', 'debit'), ('513555', 'Gas', 'debit'), ('513595', 'Otros servicios', 'debit'),
  ('5140', 'Gastos legales', 'debit'), ('5145', 'Mantenimiento y reparaciones', 'debit'), ('5155', 'Gastos de viaje', 'debit'),
  ('5195', 'Diversos', 'debit'), ('519525', 'Elementos de aseo y cafetería', 'debit'), ('519530', 'Útiles, papelería y fotocopias', 'debit'),
  ('519545', 'Taxis y buses', 'debit'), ('519595', 'Otros gastos diversos', 'debit'),
  ('5235', 'Servicios (gastos de ventas)', 'debit'), ('523560', 'Publicidad, propaganda y promoción', 'debit'),
  ('5305', 'Financieros', 'debit'), ('530505', 'Gastos bancarios', 'debit'), ('530515', 'Comisiones bancarias', 'debit'),
  ('6135', 'Comercio al por mayor y al por menor', 'debit'), ('6205', 'Compras de mercancías', 'debit')
on conflict (code) do update set name = excluded.name, nature = excluded.nature;

-- Línea de asiento en cualquier cuenta: crea la cuenta (y su cuenta de 4 dígitos) con el nombre del catálogo
create or replace function public.post_line(
  p_entry_id   uuid,
  p_company_id uuid,
  p_code       text,
  p_debit      numeric,
  p_credit     numeric,
  p_name       text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text;
  v_nature  public.account_nature;
  p_cat     record;
begin
  if coalesce(p_debit, 0) = 0 and coalesce(p_credit, 0) = 0 then
    return;
  end if;
  select name, nature into v_name, v_nature from public.puc_catalog where code = p_code;
  v_name := coalesce(nullif(trim(p_name), ''), v_name, p_code);
  v_nature := coalesce(v_nature, case when left(p_code, 1) in ('1', '5', '6', '7') then 'debit' else 'credit' end::public.account_nature);
  if length(p_code) > 4 and not exists (select 1 from public.accounts where company_id = p_company_id and code = left(p_code, 4)) then
    select name, nature into p_cat from public.puc_catalog where code = left(p_code, 4);
    perform public.ensure_account(p_company_id, left(p_code, 4), coalesce(p_cat.name, v_name), coalesce(p_cat.nature, v_nature));
  end if;
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (p_entry_id, p_company_id, public.ensure_account(p_company_id, p_code, v_name, v_nature),
          coalesce(p_debit, 0), coalesce(p_credit, 0));
end;
$$;

-- Asiento en borrador: se llena con post_line y se contabiliza con finish_entry
create or replace function public.start_entry(p_company_id uuid, p_date date, p_description text, p_treasury_id uuid default null)
returns uuid
language sql
security definer
set search_path = public
as $$
  insert into public.journal_entries (company_id, entry_date, description, status, created_by, treasury_account_id)
  values (p_company_id, p_date, left(p_description, 300), 'draft', auth.uid(), p_treasury_id)
  returning id;
$$;

create or replace function public.finish_entry(p_entry_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.journal_entries set status = 'posted' where id = p_entry_id;
$$;

-- 2) Configuración de impuestos y cierre en la empresa
alter table public.companies
  add column if not exists vat_responsible   boolean not null default true,
  add column if not exists vat_period        text not null default 'cuatrimestral',
  add column if not exists withholding_agent boolean not null default true,
  add column if not exists large_taxpayer    boolean not null default false,
  add column if not exists closed_through    date;
alter table public.companies drop constraint if exists companies_vat_period_check;
alter table public.companies add constraint companies_vat_period_check check (vat_period in ('bimestral', 'cuatrimestral'));

-- La fecha de cierre solo cambia con close_period y reopen_period
create or replace function public.protect_company_closing()
returns trigger
language plpgsql
as $$
begin
  if new.closed_through is distinct from old.closed_through
     and coalesce(current_setting('simplycount.closing', true), '') <> 'on' then
    raise exception 'La fecha de cierre solo se cambia desde Cierre de mes';
  end if;
  return new;
end;
$$;
drop trigger if exists companies_protect_closing on public.companies;
create trigger companies_protect_closing before update on public.companies
  for each row execute function public.protect_company_closing();

create or replace function public.set_tax_settings(
  p_company_id        uuid,
  p_vat_responsible   boolean,
  p_vat_period        text,
  p_withholding_agent boolean,
  p_large_taxpayer    boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cambiar la configuración de impuestos';
  end if;
  if p_vat_period not in ('bimestral', 'cuatrimestral') then
    raise exception 'El periodo de IVA es bimestral o cuatrimestral';
  end if;
  update public.companies
     set vat_responsible = coalesce(p_vat_responsible, true), vat_period = p_vat_period,
         withholding_agent = coalesce(p_withholding_agent, true), large_taxpayer = coalesce(p_large_taxpayer, false)
   where id = p_company_id;
end;
$$;

-- 3) Cierre de periodos
create table if not exists public.period_closings (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  action         text not null check (action in ('close', 'reopen')),
  closed_through date,
  previous       date,
  note           text check (note is null or length(note) <= 300),
  created_by     uuid not null references auth.users(id),
  created_at     timestamptz not null default now()
);
create index if not exists period_closings_empresa on public.period_closings (company_id, created_at);
alter table public.period_closings enable row level security;
drop policy if exists "miembros ven cierres" on public.period_closings;
create policy "miembros ven cierres" on public.period_closings for select using (public.is_member(company_id));
revoke insert, update, delete on public.period_closings from anon, authenticated;

create or replace function public.check_closed_period()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_closed date;
  v_row    public.journal_entries%rowtype;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  select closed_through into v_closed from public.companies where id = v_row.company_id;
  if v_closed is null then
    return v_row;
  end if;
  if (tg_op = 'INSERT' and new.entry_date <= v_closed)
     or (tg_op = 'DELETE' and old.entry_date <= v_closed)
     or (tg_op = 'UPDATE' and (old.entry_date <= v_closed or new.entry_date <= v_closed)
         and (new.status is distinct from old.status or new.entry_date is distinct from old.entry_date
              or new.description is distinct from old.description)) then
    raise exception 'El periodo está cerrado hasta el %: no se puede registrar ni cambiar nada con esa fecha o antes. Usa una fecha posterior o pide al dueño que reabra el periodo.',
      to_char(v_closed, 'DD/MM/YYYY');
  end if;
  return v_row;
end;
$$;
drop trigger if exists journal_entries_closed on public.journal_entries;
create trigger journal_entries_closed before insert or update or delete on public.journal_entries
  for each row execute function public.check_closed_period();

create or replace function public.close_period(p_company_id uuid, p_date date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.companies%rowtype;
  n integer;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para cerrar periodos en esta empresa';
  end if;
  select * into c from public.companies where id = p_company_id for update;
  if p_date is null or p_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'La fecha de cierre no puede ser futura';
  end if;
  if c.cutoff_date is not null and p_date < c.cutoff_date then
    raise exception 'No puedes cerrar antes de la fecha de corte (%)', to_char(c.cutoff_date, 'DD/MM/YYYY');
  end if;
  if c.closed_through is not null and p_date <= c.closed_through then
    raise exception 'Ese periodo ya está cerrado: el último cierre es hasta el %', to_char(c.closed_through, 'DD/MM/YYYY');
  end if;
  select count(*) into n from public.journal_entries where company_id = p_company_id and status = 'draft' and entry_date <= p_date;
  if n > 0 then
    raise exception 'Hay % asiento(s) en borrador con fecha hasta el %: contabilízalos o bórralos antes de cerrar', n, to_char(p_date, 'DD/MM/YYYY');
  end if;
  perform set_config('simplycount.closing', 'on', true);
  update public.companies set closed_through = p_date where id = p_company_id;
  perform set_config('simplycount.closing', 'off', true);
  insert into public.period_closings (company_id, action, closed_through, previous, note, created_by)
  values (p_company_id, 'close', p_date, c.closed_through, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid());
end;
$$;

-- Reabrir: solo el dueño. p_date null reabre todo; si no, el cierre queda en esa fecha (anterior).
create or replace function public.reopen_period(p_company_id uuid, p_date date default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.companies%rowtype;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño de la empresa puede reabrir un periodo cerrado';
  end if;
  select * into c from public.companies where id = p_company_id for update;
  if c.closed_through is null then
    raise exception 'No hay ningún periodo cerrado';
  end if;
  if p_date is not null and p_date >= c.closed_through then
    raise exception 'Para reabrir, elige una fecha anterior al cierre actual (%)', to_char(c.closed_through, 'DD/MM/YYYY');
  end if;
  perform set_config('simplycount.closing', 'on', true);
  update public.companies set closed_through = p_date where id = p_company_id;
  perform set_config('simplycount.closing', 'off', true);
  insert into public.period_closings (company_id, action, closed_through, previous, note, created_by)
  values (p_company_id, 'reopen', p_date, c.closed_through, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid());
end;
$$;

-- 4) Inventario
alter table public.products
  add column if not exists track_stock boolean not null default false,
  add column if not exists min_stock   numeric(14,4) not null default 0 check (min_stock >= 0);
alter table public.products drop constraint if exists products_track_stock_kind;
alter table public.products add constraint products_track_stock_kind check (not track_stock or kind = 'producto');

create table if not exists public.inventory_items (
  product_id uuid primary key references public.products(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  quantity   numeric(14,4) not null default 0 check (quantity >= 0),
  value      numeric(18,2) not null default 0 check (value >= 0),
  avg_cost   numeric(18,4) not null default 0 check (avg_cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_adjustments (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  number           integer not null,
  adjustment_date  date not null,
  reason           text not null check (length(trim(reason)) between 1 and 200),
  value_in         numeric(18,2) not null default 0,
  value_out        numeric(18,2) not null default 0,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_by       uuid not null references auth.users(id),
  created_at       timestamptz not null default now(),
  unique (company_id, number)
);

-- 5) Compras y gastos (facturas de proveedor)
create table if not exists public.purchase_invoices (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  tercero_id       uuid not null references public.terceros(id),
  number           integer not null,
  supplier_number  text not null check (length(trim(supplier_number)) between 1 and 60),
  issue_date       date not null,
  due_date         date not null,
  payment_form     text not null default 'credito' check (payment_form in ('credito', 'contado')),
  term_days        integer not null default 0 check (term_days between 0 and 365),
  is_opening       boolean not null default false,
  status           text not null default 'draft' check (status in ('draft', 'posted', 'voided')),
  subtotal         numeric(18,2) not null default 0,
  discount         numeric(18,2) not null default 0,
  base             numeric(18,2) not null default 0,
  vat              numeric(18,2) not null default 0,
  total            numeric(18,2) not null default 0,
  vat_deductible   boolean not null default true,
  ret_goods        numeric(18,2) not null default 0 check (ret_goods >= 0),
  ret_services     numeric(18,2) not null default 0 check (ret_services >= 0),
  ret_fees         numeric(18,2) not null default 0 check (ret_fees >= 0),
  ret_rent         numeric(18,2) not null default 0 check (ret_rent >= 0),
  ret_vat          numeric(18,2) not null default 0 check (ret_vat >= 0),
  ret_ica          numeric(18,2) not null default 0 check (ret_ica >= 0),
  ica_rate         numeric(8,3) not null default 0 check (ica_rate >= 0),
  net_total        numeric(18,2) not null default 0,
  paid             numeric(18,2) not null default 0 check (paid >= 0),
  payable_account  text not null default '220505' check (payable_account in ('220505', '233595')),
  notes            text check (notes is null or length(notes) <= 1000),
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_by       uuid not null references auth.users(id),
  created_at       timestamptz not null default now(),
  posted_at        timestamptz,
  voided_at        timestamptz,
  unique (company_id, number),
  check (due_date >= issue_date),
  check (not (is_opening and payment_form = 'contado')),
  check (paid <= net_total)
);
create unique index if not exists purchase_invoices_doc_proveedor
  on public.purchase_invoices (company_id, tercero_id, upper(trim(supplier_number))) where status <> 'voided';
create index if not exists purchase_invoices_empresa on public.purchase_invoices (company_id, issue_date);

create table if not exists public.purchase_invoice_lines (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references public.purchase_invoices(id) on delete cascade,
  company_id   uuid not null references public.companies(id) on delete cascade,
  position     integer not null,
  line_type    text not null check (line_type in ('inventario', 'gasto')),
  product_id   uuid references public.products(id),
  account_code text not null check (account_code ~ '^[1567][0-9]{3}([0-9]{2}){0,2}$'),
  account_name text not null check (length(trim(account_name)) between 2 and 120),
  description  text not null check (length(trim(description)) between 1 and 300),
  withholding  text not null check (withholding in ('compras', 'servicios', 'honorarios', 'arrendamientos', 'ninguna')),
  quantity     numeric(14,4) not null check (quantity > 0),
  unit_price   numeric(18,2) not null check (unit_price >= 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  vat          text not null check (vat in ('19', '5', 'exento', 'excluido')),
  gross        numeric(18,2) not null,
  discount     numeric(18,2) not null,
  base         numeric(18,2) not null,
  vat_amount   numeric(18,2) not null,
  total        numeric(18,2) not null,
  cost         numeric(18,2) not null,  -- lo que va al inventario o al gasto (con el IVA si no es descontable)
  check (line_type <> 'inventario' or product_id is not null)
);

-- Movimientos del kardex (en el orden en que se registran)
create table if not exists public.inventory_movements (
  id                  uuid primary key default gen_random_uuid(),
  seq                 bigint generated always as identity,
  company_id          uuid not null references public.companies(id) on delete cascade,
  product_id          uuid not null references public.products(id) on delete restrict,
  movement_date       date not null,
  kind                text not null check (kind in ('inicial', 'compra', 'venta', 'ajuste', 'anulacion_venta', 'anulacion_compra')),
  quantity            numeric(14,4) not null check (quantity <> 0),  -- positiva entra, negativa sale
  unit_cost           numeric(18,4) not null check (unit_cost >= 0),
  total_cost          numeric(18,2) not null,                        -- con el mismo signo de la cantidad
  balance_qty         numeric(14,4) not null,
  balance_value       numeric(18,2) not null,
  sales_invoice_id    uuid references public.sales_invoices(id) on delete cascade,
  purchase_invoice_id uuid references public.purchase_invoices(id) on delete cascade,
  adjustment_id       uuid references public.inventory_adjustments(id) on delete cascade,
  note                text,
  journal_entry_id    uuid references public.journal_entries(id) on delete set null,
  created_by          uuid references auth.users(id),
  created_at          timestamptz not null default now()
);
create index if not exists inventory_movements_producto on public.inventory_movements (product_id, seq);
create index if not exists inventory_movements_empresa on public.inventory_movements (company_id, movement_date);

-- 6) Pagos a proveedores (comprobantes de egreso)
create table if not exists public.supplier_payments (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete cascade,
  number              integer not null,
  tercero_id          uuid not null references public.terceros(id),
  payment_date        date not null,
  treasury_account_id uuid not null references public.treasury_accounts(id),
  amount              numeric(18,2) not null check (amount > 0),
  method              text not null default 'transferencia' check (method in ('transferencia', 'efectivo', 'cheque', 'tarjeta', 'otro')),
  reference           text check (reference is null or length(reference) <= 120),
  status              text not null default 'posted' check (status in ('posted', 'voided')),
  journal_entry_id    uuid references public.journal_entries(id) on delete set null,
  created_by          uuid not null references auth.users(id),
  created_at          timestamptz not null default now(),
  voided_at           timestamptz,
  unique (company_id, number)
);
create table if not exists public.supplier_payment_applications (
  payment_id uuid not null references public.supplier_payments(id) on delete cascade,
  invoice_id uuid not null references public.purchase_invoices(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  amount     numeric(18,2) not null check (amount > 0),
  primary key (payment_id, invoice_id)
);

-- 7) Pagos de impuestos
create table if not exists public.tax_payments (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete cascade,
  tax                 text not null check (tax in ('iva', 'retencion', 'ica')),
  period_start        date not null,
  period_end          date not null,
  payment_date        date not null,
  treasury_account_id uuid not null references public.treasury_accounts(id),
  amount              numeric(18,2) not null check (amount > 0),
  reference           text check (reference is null or length(reference) <= 120),
  status              text not null default 'posted' check (status in ('posted', 'voided')),
  journal_entry_id    uuid references public.journal_entries(id) on delete set null,
  created_by          uuid not null references auth.users(id),
  created_at          timestamptz not null default now(),
  voided_at           timestamptz,
  check (period_end >= period_start)
);
create unique index if not exists tax_payments_periodo on public.tax_payments (company_id, tax, period_start) where status = 'posted';

-- 8) Contacto desde la página de inicio (solo se ven en el panel de Supabase)
create table if not exists public.contact_requests (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  company    text,
  email      text,
  phone      text,
  role       text not null,
  companies  text,
  message    text,
  created_at timestamptz not null default now()
);
alter table public.contact_requests enable row level security;
revoke all on public.contact_requests from anon, authenticated;

-- Lectura para los miembros; nadie escribe directo (solo con las funciones)
alter table public.sales_invoices
  add column if not exists cost_total    numeric(18,2) not null default 0,
  add column if not exists cost_entry_id uuid references public.journal_entries(id) on delete set null;

do $$
declare
  t text;
begin
  foreach t in array array['inventory_items', 'inventory_adjustments', 'inventory_movements', 'purchase_invoices',
                           'purchase_invoice_lines', 'supplier_payments', 'supplier_payment_applications', 'tax_payments']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "miembros ven %s" on public.%I', t, t);
    execute format('create policy "miembros ven %s" on public.%I for select using (public.is_member(company_id))', t, t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 9) Kardex: un movimiento (entrada al costo dado; salida al costo promedio). Devuelve el valor con signo.
create or replace function public.inventory_move(
  p_company_id  uuid,
  p_product_id  uuid,
  p_date        date,
  p_kind        text,
  p_qty         numeric,
  p_value       numeric default null,   -- valor exacto (con signo); si es null: entrada = qty × p_unit_cost, salida = al promedio
  p_unit_cost   numeric default null,
  p_sales_id    uuid default null,
  p_purchase_id uuid default null,
  p_adjust_id   uuid default null,
  p_note        text default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  pr  public.products%rowtype;
  it  public.inventory_items%rowtype;
  v   numeric;
  nq  numeric;
  nv  numeric;
  uc  numeric;
begin
  select * into pr from public.products where id = p_product_id and company_id = p_company_id;
  if not found or not pr.track_stock then
    raise exception 'El producto no controla inventario';
  end if;
  insert into public.inventory_items (product_id, company_id) values (p_product_id, p_company_id) on conflict do nothing;
  select * into it from public.inventory_items where product_id = p_product_id for update;
  p_qty := round(p_qty, 4);
  if p_qty = 0 then
    return 0;
  end if;
  nq := it.quantity + p_qty;
  if nq < 0 then
    raise exception 'No hay suficiente inventario de «%»: tienes % y necesitas %. Registra la compra o el inventario inicial primero.',
      pr.name, trim_scale(it.quantity), trim_scale(-p_qty);
  end if;
  if p_value is not null then
    v := round(p_value, 2);
  elsif p_qty > 0 then
    v := round(p_qty * coalesce(p_unit_cost, 0), 2);
  elsif nq = 0 then
    v := -it.value;
  else
    v := -round(-p_qty * it.avg_cost, 2);
  end if;
  nv := it.value + v;
  if nq = 0 then
    nv := 0;
    v := -it.value;
  end if;
  if nv < 0 then
    raise exception 'El movimiento deja el inventario de «%» con valor negativo', pr.name;
  end if;
  uc := round(abs(v) / abs(p_qty), 4);
  update public.inventory_items
     set quantity = nq, value = nv,
         avg_cost = case when nq > 0 then round(nv / nq, 4) else it.avg_cost end,
         updated_at = now()
   where product_id = p_product_id;
  insert into public.inventory_movements
    (company_id, product_id, movement_date, kind, quantity, unit_cost, total_cost, balance_qty, balance_value,
     sales_invoice_id, purchase_invoice_id, adjustment_id, note, created_by)
  values
    (p_company_id, p_product_id, p_date, p_kind, p_qty, uc, v, nq, nv,
     p_sales_id, p_purchase_id, p_adjust_id, nullif(left(trim(coalesce(p_note, '')), 200), ''), auth.uid());
  return v;
end;
$$;

-- Al marcar o desmarcar "controlar inventario"
create or replace function public.products_track_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.track_stock then
    insert into public.inventory_items (product_id, company_id) values (new.id, new.company_id) on conflict do nothing;
  elsif tg_op = 'UPDATE' and old.track_stock and exists (
    select 1 from public.inventory_items where product_id = new.id and (quantity <> 0 or value <> 0)
  ) then
    raise exception 'Este producto tiene inventario: para dejar de controlarlo, primero deja su existencia en cero con un ajuste';
  end if;
  return new;
end;
$$;
drop trigger if exists products_track_stock on public.products;
create trigger products_track_stock after insert or update of track_stock on public.products
  for each row execute function public.products_track_stock();

-- Ventas: al contabilizar sale el inventario y se registra el costo; al anular vuelve
create or replace function public.sales_invoice_inventory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  l        record;
  m        record;
  v        numeric;
  v_total  numeric := 0;
  e        uuid;
  rev_date date;
begin
  if new.is_opening then
    return new;
  end if;
  if old.status = 'draft' and new.status = 'posted' then
    for l in
      select sl.product_id, sl.quantity
        from public.sales_invoice_lines sl
        join public.products p on p.id = sl.product_id
       where sl.invoice_id = new.id and p.track_stock
       order by sl.position
    loop
      v := public.inventory_move(new.company_id, l.product_id, new.issue_date, 'venta', -l.quantity, null, null, new.id);
      v_total := v_total - v;
    end loop;
    if v_total > 0 then
      e := public.start_entry(new.company_id, new.issue_date,
             'Costo de ventas ' || new.number || ' · ' || coalesce((select name from public.terceros where id = new.tercero_id), ''));
      perform public.post_line(e, new.company_id, '6135', v_total, 0);
      perform public.post_line(e, new.company_id, '1435', 0, v_total);
      perform public.finish_entry(e);
      update public.inventory_movements set journal_entry_id = e where sales_invoice_id = new.id and kind = 'venta';
      update public.sales_invoices set cost_total = v_total, cost_entry_id = e where id = new.id;
    end if;
  elsif old.status = 'posted' and new.status = 'voided' and new.cost_entry_id is not null then
    select entry_date into rev_date from public.journal_entries
     where reversal_of = new.journal_entry_id order by created_at desc limit 1;
    rev_date := coalesce(rev_date, (now() at time zone 'America/Bogota')::date);
    perform public.reverse_journal_entry(new.cost_entry_id, rev_date, 'Anulación de factura');
    for m in select * from public.inventory_movements where sales_invoice_id = new.id and kind = 'venta' order by seq loop
      perform public.inventory_move(new.company_id, m.product_id, rev_date, 'anulacion_venta', -m.quantity, -m.total_cost, null, new.id);
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists sales_invoices_inventory on public.sales_invoices;
create trigger sales_invoices_inventory after update of status on public.sales_invoices
  for each row when (old.status is distinct from new.status) execute function public.sales_invoice_inventory();

-- Inventario inicial (sin asiento: su valor ya está en los saldos iniciales de la cuenta 1435)
create or replace function public.set_opening_stock(p_company_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c   public.companies%rowtype;
  i   jsonb;
  q   numeric;
  uc  numeric;
  n   integer := 0;
  pname text;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar inventario en esta empresa';
  end if;
  select * into c from public.companies where id = p_company_id;
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    q := round(coalesce((i->>'quantity')::numeric, 0), 4);
    uc := round(coalesce((i->>'unit_cost')::numeric, 0), 4);
    continue when q = 0;
    select name into pname from public.products where id = (i->>'product_id')::uuid and company_id = p_company_id;
    if q < 0 or uc < 0 then
      raise exception 'Revisa la cantidad y el costo de «%»', coalesce(pname, 'un producto');
    end if;
    if exists (select 1 from public.inventory_movements where product_id = (i->>'product_id')::uuid) then
      raise exception '«%» ya tiene movimientos: corrige su existencia con un ajuste por conteo', coalesce(pname, 'Un producto');
    end if;
    perform public.inventory_move(p_company_id, (i->>'product_id')::uuid,
      coalesce(c.cutoff_date, (now() at time zone 'America/Bogota')::date), 'inicial', q, round(q * uc, 2), uc,
      null, null, null, 'Inventario inicial');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Ajuste por conteo físico: deja cada producto en la cantidad contada (diferencia al costo promedio)
create or replace function public.adjust_inventory(p_company_id uuid, p_date date, p_reason text, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  adj   uuid;
  num   integer;
  i     jsonb;
  it    public.inventory_items%rowtype;
  pr    public.products%rowtype;
  cnt   numeric;
  v     numeric;
  v_in  numeric := 0;
  v_out numeric := 0;
  e     uuid;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para ajustar el inventario de esta empresa';
  end if;
  if p_date is null or p_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'La fecha del ajuste no puede ser futura';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Escribe el motivo del ajuste';
  end if;
  select coalesce(max(number), 0) + 1 into num from public.inventory_adjustments where company_id = p_company_id;
  insert into public.inventory_adjustments (company_id, number, adjustment_date, reason, created_by)
  values (p_company_id, num, p_date, left(trim(p_reason), 200), auth.uid())
  returning id into adj;
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select * into pr from public.products where id = (i->>'product_id')::uuid and company_id = p_company_id;
    if not found or not pr.track_stock then
      raise exception 'Uno de los productos no controla inventario';
    end if;
    cnt := round((i->>'counted')::numeric, 4);
    if cnt is null or cnt < 0 then
      raise exception 'Revisa la cantidad contada de «%»', pr.name;
    end if;
    select * into it from public.inventory_items where product_id = pr.id;
    continue when coalesce(it.quantity, 0) = cnt;
    if cnt > coalesce(it.quantity, 0) and coalesce(it.avg_cost, 0) = 0 then
      raise exception '«%» todavía no tiene costo: registra su inventario inicial o una compra', pr.name;
    end if;
    v := public.inventory_move(p_company_id, pr.id, p_date, 'ajuste', cnt - coalesce(it.quantity, 0),
           case when cnt > coalesce(it.quantity, 0) then round((cnt - it.quantity) * it.avg_cost, 2) end, it.avg_cost,
           null, null, adj, left(trim(p_reason), 200));
    if v > 0 then v_in := v_in + v; else v_out := v_out - v; end if;
  end loop;
  if v_in = 0 and v_out = 0 then
    raise exception 'Las cantidades contadas son iguales a las del sistema: no hay nada que ajustar';
  end if;
  e := public.start_entry(p_company_id, p_date, 'Ajuste de inventario AJ-' || lpad(num::text, 4, '0') || ' · ' || left(trim(p_reason), 120));
  if v_in > v_out then
    perform public.post_line(e, p_company_id, '1435', v_in - v_out, 0);
    perform public.post_line(e, p_company_id, '6135', 0, v_in - v_out, 'Comercio al por mayor y al por menor');
  else
    perform public.post_line(e, p_company_id, '6135', v_out - v_in, 0, 'Comercio al por mayor y al por menor');
    perform public.post_line(e, p_company_id, '1435', 0, v_out - v_in);
  end if;
  perform public.finish_entry(e);
  update public.inventory_movements set journal_entry_id = e where adjustment_id = adj;
  update public.inventory_adjustments set value_in = v_in, value_out = v_out, journal_entry_id = e where id = adj;
  return adj;
end;
$$;

-- Cuadre del kardex con la contabilidad (cuenta 1435)
create or replace function public.inventory_reconciliation(p_company_id uuid)
returns table (kardex_value numeric, ledger_value numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select
    (select coalesce(sum(value), 0) from public.inventory_items where company_id = p_company_id),
    (select coalesce(sum(jl.debit - jl.credit), 0)
       from public.journal_lines jl
       join public.journal_entries je on je.id = jl.entry_id
       join public.accounts a on a.id = jl.account_id
      where jl.company_id = p_company_id and je.status = 'posted' and a.code like '1435%');
$$;

-- 10) Facturas de proveedor
create or replace function public.save_purchase_invoice(
  p_company_id uuid,
  p_invoice_id uuid,
  p_header     jsonb,
  p_lines      jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv_id  uuid := p_invoice_id;
  cur     public.purchase_invoices%rowtype;
  c       public.companies%rowtype;
  t       public.terceros%rowtype;
  pr      public.products%rowtype;
  l       jsonb;
  pos     integer := 0;
  q       numeric;
  price   numeric;
  pct     numeric;
  g       numeric;
  d       numeric;
  b       numeric;
  v       numeric;
  rate    numeric;
  v_kind  text;
  v_code  text;
  v_aname text;
  wh      text;
  s       record;
  r_goods numeric := round(coalesce((p_header->>'ret_goods')::numeric, 0));
  r_serv  numeric := round(coalesce((p_header->>'ret_services')::numeric, 0));
  r_fees  numeric := round(coalesce((p_header->>'ret_fees')::numeric, 0));
  r_rent  numeric := round(coalesce((p_header->>'ret_rent')::numeric, 0));
  r_vat   numeric := round(coalesce((p_header->>'ret_vat')::numeric, 0));
  r_ica   numeric := round(coalesce((p_header->>'ret_ica')::numeric, 0));
  issue   date := (p_header->>'issue_date')::date;
  due     date := (p_header->>'due_date')::date;
  form    text := coalesce(p_header->>'payment_form', 'credito');
  opening boolean := coalesce((p_header->>'is_opening')::boolean, false);
  supnum  text := trim(coalesce(p_header->>'supplier_number', ''));
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar compras en esta empresa';
  end if;
  select * into c from public.companies where id = p_company_id;
  select * into t from public.terceros where id = (p_header->>'tercero_id')::uuid and company_id = p_company_id;
  if not found or not t.is_supplier then
    raise exception 'Elige un proveedor de esta empresa';
  end if;
  if issue is null or due is null or due < issue then
    raise exception 'Revisa la fecha de la factura y su vencimiento';
  end if;
  if supnum = '' then
    raise exception 'Escribe el número de la factura del proveedor';
  end if;
  if form not in ('credito', 'contado') then
    raise exception 'Elige la forma de pago';
  end if;
  if opening and form = 'contado' then
    raise exception 'Una factura anterior (de saldos iniciales) no puede ser de contado';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Agrega al menos una línea a la factura';
  end if;
  if least(r_goods, r_serv, r_fees, r_rent, r_vat, r_ica) < 0 then
    raise exception 'Las retenciones no pueden ser negativas';
  end if;
  if exists (select 1 from public.purchase_invoices x
              where x.company_id = p_company_id and x.tercero_id = t.id and upper(trim(x.supplier_number)) = upper(supnum)
                and x.status <> 'voided' and x.id is distinct from inv_id) then
    raise exception 'Ya registraste la factura % de este proveedor', supnum;
  end if;

  if inv_id is not null then
    select * into cur from public.purchase_invoices where id = inv_id for update;
    if not found or cur.company_id <> p_company_id then
      raise exception 'La factura no existe';
    end if;
    if cur.status <> 'draft' then
      raise exception 'Solo se pueden editar facturas en borrador';
    end if;
    delete from public.purchase_invoice_lines where invoice_id = inv_id;
    update public.purchase_invoices
       set tercero_id = t.id, supplier_number = supnum, issue_date = issue, due_date = due, payment_form = form,
           term_days = coalesce((p_header->>'term_days')::integer, 0), is_opening = opening,
           notes = nullif(trim(p_header->>'notes'), ''), ica_rate = coalesce((p_header->>'ica_rate')::numeric, 0),
           vat_deductible = c.vat_responsible
     where id = inv_id;
  else
    insert into public.purchase_invoices
      (company_id, tercero_id, number, supplier_number, issue_date, due_date, payment_form, term_days, is_opening,
       notes, ica_rate, vat_deductible, created_by)
    values
      (p_company_id, t.id,
       (select coalesce(max(number), 0) + 1 from public.purchase_invoices where company_id = p_company_id),
       supnum, issue, due, form, coalesce((p_header->>'term_days')::integer, 0), opening,
       nullif(trim(p_header->>'notes'), ''), coalesce((p_header->>'ica_rate')::numeric, 0), c.vat_responsible, auth.uid())
    returning id into inv_id;
  end if;

  for l in select * from jsonb_array_elements(p_lines) loop
    pos   := pos + 1;
    v_kind := coalesce(l->>'line_type', 'gasto');
    q     := (l->>'quantity')::numeric;
    price := (l->>'unit_price')::numeric;
    pct   := coalesce((l->>'discount_pct')::numeric, 0);
    wh    := coalesce(l->>'withholding', 'ninguna');
    if q is null or q <= 0 or price is null or price < 0 or pct < 0 or pct > 100 then
      raise exception 'Revisa la cantidad, el costo y el descuento de la línea %', pos;
    end if;
    if v_kind = 'inventario' then
      select * into pr from public.products where id = (l->>'product_id')::uuid and company_id = p_company_id;
      if not found or not pr.track_stock then
        raise exception 'En la línea % elige un producto que controle inventario', pos;
      end if;
      v_code := '1435';
      v_aname := 'Mercancías no fabricadas por la empresa';
    elsif v_kind = 'gasto' then
      v_code := trim(coalesce(l->>'account_code', ''));
      v_aname := trim(coalesce(l->>'account_name', ''));
      if v_code !~ '^[1567][0-9]{3}([0-9]{2}){0,2}$' then
        raise exception 'En la línea % elige en qué se fue el gasto (o escribe una cuenta válida del PUC)', pos;
      end if;
      if left(v_code, 2) = '14' then
        raise exception 'En la línea %: la mercancía para vender se registra con el tipo «Mercancía para vender»', pos;
      end if;
      if length(v_aname) < 2 then
        v_aname := coalesce((select pc.name from public.puc_catalog pc where pc.code = v_code), 'Cuenta ' || v_code);
      end if;
    else
      raise exception 'Tipo de línea no válido en la línea %', pos;
    end if;
    if wh not in ('compras', 'servicios', 'honorarios', 'arrendamientos', 'ninguna') then
      raise exception 'Concepto de retención no válido en la línea %', pos;
    end if;
    rate := case l->>'vat' when '19' then 19 when '5' then 5 else 0 end;
    g := round(round(q, 4) * round(price));
    d := round(g * pct / 100);
    b := g - d;
    v := round(b * rate / 100);
    insert into public.purchase_invoice_lines
      (invoice_id, company_id, position, line_type, product_id, account_code, account_name, description, withholding,
       quantity, unit_price, discount_pct, vat, gross, discount, base, vat_amount, total, cost)
    values
      (inv_id, p_company_id, pos, v_kind, case when v_kind = 'inventario' then pr.id end, v_code, left(v_aname, 120),
       left(trim(coalesce(nullif(trim(l->>'description'), ''), v_aname)), 300), wh,
       round(q, 4), round(price), pct, coalesce(l->>'vat', 'excluido'), g, d, b, v, b + v,
       b + case when c.vat_responsible then 0 else v end);
  end loop;

  select coalesce(sum(gross), 0) as gross, coalesce(sum(discount), 0) as disc, coalesce(sum(base), 0) as base,
         coalesce(sum(vat_amount), 0) as vat,
         coalesce(sum(base) filter (where withholding = 'compras'), 0)        as b_goods,
         coalesce(sum(base) filter (where withholding = 'servicios'), 0)      as b_serv,
         coalesce(sum(base) filter (where withholding = 'honorarios'), 0)     as b_fees,
         coalesce(sum(base) filter (where withholding = 'arrendamientos'), 0) as b_rent,
         bool_or(line_type = 'inventario') as has_stock
    into s
    from public.purchase_invoice_lines where invoice_id = inv_id;

  if r_goods > s.b_goods or r_serv > s.b_serv or r_fees > s.b_fees or r_rent > s.b_rent or r_vat > s.vat or r_ica > s.base then
    raise exception 'Una retención es mayor que su base: revisa las retenciones';
  end if;
  if s.base + s.vat - (r_goods + r_serv + r_fees + r_rent + r_vat + r_ica) < 0 then
    raise exception 'Las retenciones superan el total de la factura';
  end if;

  update public.purchase_invoices
     set subtotal = s.gross, discount = s.disc, base = s.base, vat = s.vat, total = s.base + s.vat,
         ret_goods = r_goods, ret_services = r_serv, ret_fees = r_fees, ret_rent = r_rent, ret_vat = r_vat, ret_ica = r_ica,
         net_total = s.base + s.vat - (r_goods + r_serv + r_fees + r_rent + r_vat + r_ica),
         payable_account = case when s.has_stock then '220505' else '233595' end
   where id = inv_id;
  return inv_id;
end;
$$;

create or replace function public.delete_purchase_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.purchase_invoices%rowtype;
begin
  select * into inv from public.purchase_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para borrar compras en esta empresa';
  end if;
  if inv.status <> 'draft' then
    raise exception 'Solo se borran facturas en borrador; una contabilizada se anula';
  end if;
  delete from public.purchase_invoices where id = inv.id;
end;
$$;

-- Registra un pago a proveedor y su asiento (débito a lo que se debe, crédito al banco)
create or replace function public.register_supplier_payment(
  p_company_id   uuid,
  p_tercero_id   uuid,
  p_date         date,
  p_treasury_id  uuid,
  p_method       text,
  p_reference    text,
  p_applications jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t      public.terceros%rowtype;
  tr     public.treasury_accounts%rowtype;
  inv    public.purchase_invoices%rowtype;
  a      jsonb;
  amt    numeric;
  total  numeric := 0;
  pay_id uuid;
  num    integer;
  e      uuid;
  by_acc record;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar pagos en esta empresa';
  end if;
  select * into t from public.terceros where id = p_tercero_id and company_id = p_company_id;
  if not found then
    raise exception 'Elige un proveedor de esta empresa';
  end if;
  if p_date is null then
    raise exception 'Indica la fecha del pago';
  end if;
  select * into tr from public.treasury_accounts where id = p_treasury_id and company_id = p_company_id and is_active;
  if not found then
    raise exception 'Elige la cuenta de donde salió el dinero';
  end if;
  if coalesce(p_method, 'transferencia') not in ('transferencia', 'efectivo', 'cheque', 'tarjeta', 'otro') then
    raise exception 'Medio de pago no válido';
  end if;
  select coalesce(max(number), 0) + 1 into num from public.supplier_payments where company_id = p_company_id;
  insert into public.supplier_payments
    (company_id, number, tercero_id, payment_date, treasury_account_id, amount, method, reference, created_by)
  values
    (p_company_id, num, t.id, p_date, tr.id, 1, coalesce(p_method, 'transferencia'), nullif(trim(coalesce(p_reference, '')), ''), auth.uid())
  returning id into pay_id;

  for a in select * from jsonb_array_elements(coalesce(p_applications, '[]'::jsonb)) loop
    amt := round(coalesce((a->>'amount')::numeric, 0), 2);
    continue when amt = 0;
    if amt < 0 then
      raise exception 'Un valor aplicado es negativo';
    end if;
    select * into inv from public.purchase_invoices where id = (a->>'invoice_id')::uuid for update;
    if not found or inv.company_id <> p_company_id or inv.tercero_id <> t.id then
      raise exception 'Una de las facturas no es de este proveedor';
    end if;
    if inv.status <> 'posted' then
      raise exception 'La factura FC-% no está contabilizada', lpad(inv.number::text, 4, '0');
    end if;
    if amt > inv.net_total - inv.paid then
      raise exception 'A la factura FC-% le aplicas más de lo que debes', lpad(inv.number::text, 4, '0');
    end if;
    insert into public.supplier_payment_applications (payment_id, invoice_id, company_id, amount)
    values (pay_id, inv.id, p_company_id, amt);
    update public.purchase_invoices set paid = paid + amt where id = inv.id;
    total := total + amt;
  end loop;
  if total <= 0 then
    raise exception 'Elige al menos una factura y el valor que pagas';
  end if;
  update public.supplier_payments set amount = total where id = pay_id;

  e := public.start_entry(p_company_id, p_date, 'Pago CE-' || lpad(num::text, 4, '0') || ' · ' || t.name, tr.id);
  for by_acc in
    select i.payable_account, sum(sa.amount) as amount
      from public.supplier_payment_applications sa join public.purchase_invoices i on i.id = sa.invoice_id
     where sa.payment_id = pay_id group by i.payable_account
  loop
    perform public.post_line(e, p_company_id, by_acc.payable_account, by_acc.amount, 0);
  end loop;
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (e, p_company_id, tr.account_id, 0, total);
  perform public.finish_entry(e);
  update public.supplier_payments set journal_entry_id = e where id = pay_id;
  return pay_id;
end;
$$;

create or replace function public.void_supplier_payment(p_payment_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.supplier_payments%rowtype;
  a record;
begin
  select * into p from public.supplier_payments where id = p_payment_id for update;
  if not found then
    raise exception 'El pago no existe';
  end if;
  if auth.uid() is null or not public.is_member(p.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular pagos en esta empresa';
  end if;
  if p.status <> 'posted' then
    raise exception 'Este pago ya fue anulado';
  end if;
  for a in select * from public.supplier_payment_applications where payment_id = p.id loop
    update public.purchase_invoices set paid = paid - a.amount where id = a.invoice_id;
  end loop;
  if p.journal_entry_id is not null then
    perform public.reverse_journal_entry(p.journal_entry_id, p_date, 'Anulación de pago a proveedor');
  end if;
  update public.supplier_payments set status = 'voided', voided_at = now() where id = p.id;
end;
$$;

-- Contabiliza la factura de proveedor: inventario, gasto, IVA, retenciones y lo que se debe.
-- De contado: además registra el pago desde p_treasury_id.
create or replace function public.post_purchase_invoice(
  p_invoice_id  uuid,
  p_treasury_id uuid default null,
  p_method      text default 'transferencia'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv    public.purchase_invoices%rowtype;
  t_name text;
  l      record;
  v      numeric;
  stock  numeric := 0;
  e      uuid;
begin
  select * into inv from public.purchase_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para contabilizar compras en esta empresa';
  end if;
  if inv.status <> 'draft' then
    raise exception 'Esta factura ya fue contabilizada';
  end if;
  if inv.total <= 0 then
    raise exception 'La factura no tiene valor';
  end if;
  if inv.payment_form = 'contado' and not inv.is_opening and p_treasury_id is null then
    raise exception 'Elige la cuenta de donde salió el dinero de esta compra de contado';
  end if;
  select name into t_name from public.terceros where id = inv.tercero_id;

  if not inv.is_opening then
    e := public.start_entry(inv.company_id, inv.issue_date,
           'Compra FC-' || lpad(inv.number::text, 4, '0') || ' · ' || coalesce(t_name, '') || ' · Fact. ' || inv.supplier_number);
    for l in select * from public.purchase_invoice_lines where invoice_id = inv.id and line_type = 'inventario' order by position loop
      v := public.inventory_move(inv.company_id, l.product_id, inv.issue_date, 'compra', l.quantity, l.cost, null, null, inv.id);
      stock := stock + v;
    end loop;
    perform public.post_line(e, inv.company_id, '1435', stock, 0);
    for l in
      select account_code, min(account_name) as account_name, sum(cost) as cost
        from public.purchase_invoice_lines where invoice_id = inv.id and line_type = 'gasto'
       group by account_code order by account_code
    loop
      perform public.post_line(e, inv.company_id, l.account_code, l.cost, 0, l.account_name);
    end loop;
    if inv.vat_deductible then
      perform public.post_line(e, inv.company_id, '2408', inv.vat, 0, 'Impuesto sobre las ventas por pagar');
    end if;
    perform public.post_line(e, inv.company_id, '236540', 0, inv.ret_goods);
    perform public.post_line(e, inv.company_id, '236525', 0, inv.ret_services);
    perform public.post_line(e, inv.company_id, '236515', 0, inv.ret_fees);
    perform public.post_line(e, inv.company_id, '236530', 0, inv.ret_rent);
    perform public.post_line(e, inv.company_id, '2367', 0, inv.ret_vat);
    perform public.post_line(e, inv.company_id, '2368', 0, inv.ret_ica);
    perform public.post_line(e, inv.company_id, inv.payable_account, 0, inv.net_total);
    perform public.finish_entry(e);
    update public.inventory_movements set journal_entry_id = e where purchase_invoice_id = inv.id;
  end if;

  update public.purchase_invoices set status = 'posted', journal_entry_id = e, posted_at = now() where id = inv.id;

  if inv.payment_form = 'contado' and not inv.is_opening and inv.net_total > 0 then
    perform public.register_supplier_payment(inv.company_id, inv.tercero_id, inv.issue_date, p_treasury_id, p_method,
      'De contado · Fact. ' || inv.supplier_number, jsonb_build_array(jsonb_build_object('invoice_id', inv.id, 'amount', inv.net_total)));
  end if;
end;
$$;

-- Anular una factura de proveedor contabilizada (sin pagos y sin movimientos de inventario posteriores)
create or replace function public.void_purchase_invoice(p_invoice_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.purchase_invoices%rowtype;
  m   record;
  d   date := coalesce(p_date, (now() at time zone 'America/Bogota')::date);
begin
  select * into inv from public.purchase_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular compras en esta empresa';
  end if;
  if inv.status <> 'posted' then
    raise exception 'Solo se anulan facturas contabilizadas';
  end if;
  if inv.paid > 0 then
    raise exception 'Esta factura tiene pagos: anula primero esos pagos desde Pagos';
  end if;
  for m in select * from public.inventory_movements where purchase_invoice_id = inv.id and kind = 'compra' order by seq loop
    if exists (select 1 from public.inventory_movements x where x.product_id = m.product_id and x.seq > m.seq) then
      raise exception 'Ya hubo movimientos de «%» después de esta compra: no se puede anular. Registra un ajuste por conteo.',
        (select name from public.products where id = m.product_id);
    end if;
    perform public.inventory_move(inv.company_id, m.product_id, d, 'anulacion_compra', -m.quantity, -m.total_cost, null, null, inv.id);
  end loop;
  if inv.journal_entry_id is not null then
    perform public.reverse_journal_entry(inv.journal_entry_id, d, 'Anulación de factura de proveedor');
    update public.inventory_movements
       set journal_entry_id = (select reversed_by from public.journal_entries where id = inv.journal_entry_id)
     where purchase_invoice_id = inv.id and kind = 'anulacion_compra';
  end if;
  update public.purchase_invoices set status = 'voided', voided_at = now() where id = inv.id;
end;
$$;

-- 11) Impuestos: lo que se debe por periodo (IVA con los documentos; retenciones con la contabilidad)
create or replace function public.tax_summary(p_company_id uuid, p_tax text, p_from date, p_to date)
returns table (code text, label text, amount numeric)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_tax = 'iva' then
    return query
    select 'generado'::text, 'IVA que cobraste en tus ventas (generado)'::text,
           coalesce((select sum(vat) from public.sales_invoices
                      where company_id = p_company_id and status in ('posted', 'written_off') and not is_opening
                        and issue_date between p_from and p_to), 0)
    union all
    select 'descontable', 'IVA que pagaste en tus compras (descontable)',
           -coalesce((select sum(vat) from public.purchase_invoices
                       where company_id = p_company_id and status = 'posted' and not is_opening and vat_deductible
                         and issue_date between p_from and p_to), 0)
    union all
    select 'retenido', 'IVA que te retuvieron tus clientes',
           -(coalesce((select sum(ret_vat) from public.sales_invoices
                        where company_id = p_company_id and status in ('posted', 'written_off') and not is_opening
                          and issue_date between p_from and p_to), 0)
             + coalesce((select sum(ret_vat) from public.receipts
                          where company_id = p_company_id and status = 'posted' and receipt_date between p_from and p_to), 0));
  elsif p_tax in ('retencion', 'ica') then
    return query
    select a.code,
           case
             when a.code = '236505' then 'A empleados (nómina)'
             when a.code = '236515' then 'Honorarios'
             when a.code = '236525' then 'Servicios'
             when a.code = '236530' then 'Arrendamientos'
             when a.code = '236540' then 'Compras'
             when a.code like '2367%' then 'ReteIVA que practicaste'
             when a.code like '2368%' then 'ReteICA que practicaste'
             else a.name
           end,
           sum(jl.credit - jl.debit)
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id and je.status = 'posted'
       and je.entry_date between p_from and p_to
       and (case when p_tax = 'ica' then a.code like '2368%' else (a.code like '2365%' or a.code like '2367%') end)
       and not exists (select 1 from public.tax_payments tp
                        where tp.journal_entry_id = je.id
                           or tp.journal_entry_id = je.reversal_of)
     group by a.code, a.name
    having sum(jl.credit - jl.debit) <> 0
     order by a.code;
  else
    raise exception 'Impuesto no válido';
  end if;
end;
$$;

create or replace function public.register_tax_payment(
  p_company_id  uuid,
  p_tax         text,
  p_from        date,
  p_to          date,
  p_date        date,
  p_treasury_id uuid,
  p_reference   text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  tr    public.treasury_accounts%rowtype;
  r     record;
  gen   numeric := 0;
  des   numeric := 0;
  ret   numeric := 0;
  total numeric := 0;
  e     uuid;
  pid   uuid;
  label text;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar pagos de impuestos en esta empresa';
  end if;
  if p_tax not in ('iva', 'retencion', 'ica') then
    raise exception 'Impuesto no válido';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_date is null then
    raise exception 'Revisa el periodo y la fecha del pago';
  end if;
  select * into tr from public.treasury_accounts where id = p_treasury_id and company_id = p_company_id and is_active;
  if not found then
    raise exception 'Elige la cuenta de donde salió el dinero';
  end if;
  if exists (select 1 from public.tax_payments where company_id = p_company_id and tax = p_tax and period_start = p_from and status = 'posted') then
    raise exception 'Ese periodo ya tiene un pago registrado';
  end if;
  label := case p_tax when 'iva' then 'IVA (formulario 300)' when 'retencion' then 'retención en la fuente (formulario 350)' else 'reteICA' end;
  e := public.start_entry(p_company_id, p_date,
         'Pago de ' || label || ' · ' || to_char(p_from, 'DD/MM/YYYY') || ' a ' || to_char(p_to, 'DD/MM/YYYY'), tr.id);
  if p_tax = 'iva' then
    for r in select * from public.tax_summary(p_company_id, 'iva', p_from, p_to) loop
      if r.code = 'generado' then gen := r.amount; elsif r.code = 'descontable' then des := -r.amount; else ret := -r.amount; end if;
    end loop;
    total := gen - des - ret;
    if total <= 0 then
      raise exception 'En este periodo no hay IVA por pagar (saldo a favor de %)', to_char(-total, 'FM999G999G999G990');
    end if;
    perform public.post_line(e, p_company_id, '2408', gen - des, 0, 'Impuesto sobre las ventas por pagar');
    perform public.post_line(e, p_company_id, '135517', 0, ret, 'Impuesto a las ventas retenido');
  else
    for r in select * from public.tax_summary(p_company_id, p_tax, p_from, p_to) loop
      if r.amount > 0 then
        perform public.post_line(e, p_company_id, r.code, r.amount, 0);
        total := total + r.amount;
      end if;
    end loop;
    if total <= 0 then
      raise exception 'En este periodo no hay retenciones por pagar';
    end if;
  end if;
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (e, p_company_id, tr.account_id, 0, total);
  perform public.finish_entry(e);
  insert into public.tax_payments
    (company_id, tax, period_start, period_end, payment_date, treasury_account_id, amount, reference, journal_entry_id, created_by)
  values
    (p_company_id, p_tax, p_from, p_to, p_date, tr.id, total, nullif(trim(coalesce(p_reference, '')), ''), e, auth.uid())
  returning id into pid;
  return pid;
end;
$$;

create or replace function public.void_tax_payment(p_payment_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.tax_payments%rowtype;
begin
  select * into p from public.tax_payments where id = p_payment_id for update;
  if not found then
    raise exception 'El pago no existe';
  end if;
  if auth.uid() is null or not public.is_member(p.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular pagos de impuestos en esta empresa';
  end if;
  if p.status <> 'posted' then
    raise exception 'Este pago ya fue anulado';
  end if;
  if p.journal_entry_id is not null then
    perform public.reverse_journal_entry(p.journal_entry_id, p_date, 'Anulación de pago de impuestos');
  end if;
  update public.tax_payments set status = 'voided', voided_at = now() where id = p.id;
end;
$$;

-- 12) Contacto desde la página de inicio
create or replace function public.submit_contact_request(
  p_name      text,
  p_company   text,
  p_email     text,
  p_phone     text,
  p_role      text,
  p_companies text,
  p_message   text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
begin
  if length(trim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'Escribe tu nombre';
  end if;
  if v_email is null and v_phone is null then
    raise exception 'Déjanos un correo o un WhatsApp para contactarte';
  end if;
  if v_email is not null and (length(v_email) > 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Revisa el correo';
  end if;
  if v_phone is not null and length(v_phone) not between 7 and 16 then
    raise exception 'Revisa el número de WhatsApp';
  end if;
  if coalesce(p_role, '') not in ('empresario', 'contador', 'otro') then
    raise exception 'Cuéntanos si eres empresario o contador';
  end if;
  if length(coalesce(p_message, '')) > 1000 or length(coalesce(p_company, '')) > 160 then
    raise exception 'El mensaje es muy largo';
  end if;
  if (select count(*) from public.contact_requests where created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Estamos recibiendo muchas solicitudes. Inténtalo de nuevo en un rato.';
  end if;
  -- El mismo contacto en los últimos 10 minutos: se ignora (doble clic o reenvío)
  if exists (select 1 from public.contact_requests
              where created_at > now() - interval '10 minutes'
                and ((v_email is not null and email = v_email) or (v_phone is not null and phone = v_phone))) then
    return;
  end if;
  insert into public.contact_requests (name, company, email, phone, role, companies, message)
  values (left(trim(p_name), 120), nullif(left(trim(coalesce(p_company, '')), 160), ''), v_email, v_phone, p_role,
          nullif(left(trim(coalesce(p_companies, '')), 20), ''), nullif(left(trim(coalesce(p_message, '')), 1000), ''));
end;
$$;

-- 13) Permisos de las funciones
revoke all on function public.post_line(uuid, uuid, text, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.start_entry(uuid, date, text, uuid) from public, anon, authenticated;
revoke all on function public.finish_entry(uuid) from public, anon, authenticated;
revoke all on function public.inventory_move(uuid, uuid, date, text, numeric, numeric, numeric, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.protect_company_closing() from public, anon, authenticated;
revoke all on function public.check_closed_period() from public, anon, authenticated;
revoke all on function public.products_track_stock() from public, anon, authenticated;
revoke all on function public.sales_invoice_inventory() from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.set_tax_settings(uuid, boolean, text, boolean, boolean)',
    'public.close_period(uuid, date, text)',
    'public.reopen_period(uuid, date, text)',
    'public.set_opening_stock(uuid, jsonb)',
    'public.adjust_inventory(uuid, date, text, jsonb)',
    'public.inventory_reconciliation(uuid)',
    'public.save_purchase_invoice(uuid, uuid, jsonb, jsonb)',
    'public.delete_purchase_invoice(uuid)',
    'public.post_purchase_invoice(uuid, uuid, text)',
    'public.void_purchase_invoice(uuid, date)',
    'public.register_supplier_payment(uuid, uuid, date, uuid, text, text, jsonb)',
    'public.void_supplier_payment(uuid, date)',
    'public.tax_summary(uuid, text, date, date)',
    'public.register_tax_payment(uuid, text, date, date, date, uuid, text)',
    'public.void_tax_payment(uuid, date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.submit_contact_request(text, text, text, text, text, text, text) from public;
grant execute on function public.submit_contact_request(text, text, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
