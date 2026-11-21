-- SimplyCount: terceros, productos y servicios, facturas de venta, cobros y cartera.
-- Las facturas y los cobros solo se escriben con funciones, que crean y reversan sus asientos.

-- 1) Cuentas nuevas en la plantilla del PUC (las empresas existentes las reciben al primer uso)
insert into public.puc_template (code, name, nature, level) values
  ('1355', 'Anticipo de impuestos y contribuciones o saldos a favor', 'debit', 3),
  ('28',   'Otros pasivos',                                           'credit', 2),
  ('2805', 'Anticipos y avances recibidos',                           'credit', 3),
  ('4155', 'Actividades inmobiliarias, empresariales y de alquiler',  'credit', 3)
on conflict (code) do nothing;

-- Cuentas de ingreso que se pueden asignar a un producto o servicio
create or replace function public.income_account_name(p_code text)
returns text
language sql
immutable
as $$
  select case p_code
    when '4120' then 'Industrias manufactureras'
    when '4130' then 'Construcción'
    when '4135' then 'Comercio al por mayor y al por menor'
    when '4140' then 'Hoteles y restaurantes'
    when '4145' then 'Transporte, almacenamiento y comunicaciones'
    when '4155' then 'Actividades inmobiliarias, empresariales y de alquiler'
    when '4160' then 'Enseñanza'
    when '4165' then 'Servicios sociales y de salud'
    when '4170' then 'Otras actividades de servicios comunitarios, sociales y personales'
  end;
$$;

-- 2) Terceros: clientes y proveedores
create table public.terceros (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  person_kind       text not null default 'juridica' check (person_kind in ('juridica', 'natural')),
  doc_type          text not null default 'NIT'
                    check (doc_type in ('NIT', 'CC', 'CE', 'PA', 'PPT', 'TI', 'NIT_EXT')),
  doc_number        text not null check (doc_number ~ '^[0-9A-Za-z-]{3,20}$'),
  check_digit       smallint check (check_digit between 0 and 9),
  name              text not null check (length(trim(name)) between 2 and 200),
  trade_name        text,
  is_customer       boolean not null default true,
  is_supplier       boolean not null default false,
  vat_responsible   boolean not null default true,
  responsibilities  text[] not null default '{}'
                    check (responsibilities <@ array['O-13', 'O-15', 'O-23', 'O-47', 'R-99-PN']::text[]),
  withholds_income  boolean not null default true,
  email             text check (email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone             text,
  address           text,
  city              text,
  payment_term_days integer not null default 0 check (payment_term_days between 0 and 365),
  created_at        timestamptz not null default now(),
  unique (company_id, doc_type, doc_number),
  check (is_customer or is_supplier)
);

alter table public.terceros enable row level security;
create policy "miembros ven terceros" on public.terceros
  for select using (public.is_member(company_id));
create policy "contador crea terceros" on public.terceros
  for insert with check (public.is_member(company_id, 'accountant'));
create policy "contador cambia terceros" on public.terceros
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));
create policy "contador elimina terceros" on public.terceros
  for delete using (public.is_member(company_id, 'accountant'));

-- 3) Productos y servicios
create table public.products (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  kind            text not null default 'producto' check (kind in ('producto', 'servicio')),
  name            text not null check (length(trim(name)) between 2 and 200),
  code            text check (code is null or length(trim(code)) between 1 and 40),
  unit            text not null default 'Unidad',
  price           numeric(18,2) not null default 0 check (price >= 0),
  vat             text not null default '19' check (vat in ('19', '5', 'exento', 'excluido')),
  withholding     text not null default 'compras'
                  check (withholding in ('compras', 'servicios', 'honorarios', 'ninguna')),
  income_account  text not null default '4135' check (public.income_account_name(income_account) is not null),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

create unique index products_code on public.products (company_id, upper(code)) where code is not null;

alter table public.products enable row level security;
create policy "miembros ven productos" on public.products
  for select using (public.is_member(company_id));
create policy "contador crea productos" on public.products
  for insert with check (public.is_member(company_id, 'accountant'));
create policy "contador cambia productos" on public.products
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));
create policy "contador elimina productos" on public.products
  for delete using (public.is_member(company_id, 'accountant'));

-- 4) Facturas de venta y sus líneas
create table public.sales_invoices (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  tercero_id        uuid not null references public.terceros(id) on delete restrict,
  number            text not null check (length(trim(number)) between 1 and 30),
  issue_date        date not null,
  due_date          date not null,
  payment_form      text not null default 'credito' check (payment_form in ('credito', 'contado')),
  term_days         integer not null default 0 check (term_days between 0 and 365),
  status            text not null default 'draft' check (status in ('draft', 'posted', 'voided')),
  is_opening        boolean not null default false, -- factura anterior que ya está en los saldos iniciales
  notes             text,
  subtotal          numeric(18,2) not null default 0,
  discount          numeric(18,2) not null default 0,
  vat               numeric(18,2) not null default 0,
  total             numeric(18,2) not null default 0,
  ret_goods         numeric(18,2) not null default 0 check (ret_goods >= 0),
  ret_services      numeric(18,2) not null default 0 check (ret_services >= 0),
  ret_fees          numeric(18,2) not null default 0 check (ret_fees >= 0),
  ret_vat           numeric(18,2) not null default 0 check (ret_vat >= 0),
  ret_ica           numeric(18,2) not null default 0 check (ret_ica >= 0),
  ica_rate          numeric(8,3) not null default 0 check (ica_rate between 0 and 20),
  net_total         numeric(18,2) not null default 0,  -- lo que el cliente debe pagar
  paid              numeric(18,2) not null default 0,  -- aplicado por cobros vigentes
  journal_entry_id  uuid references public.journal_entries(id),
  created_by        uuid not null references auth.users(id),
  created_at        timestamptz not null default now(),
  posted_at         timestamptz,
  voided_at         timestamptz,
  check (due_date >= issue_date),
  check (paid >= 0 and paid <= net_total),
  check (not (is_opening and payment_form = 'contado'))
);

create unique index sales_invoices_number
  on public.sales_invoices (company_id, upper(trim(number))) where status <> 'voided';
create index sales_invoices_tercero on public.sales_invoices (company_id, tercero_id);

create table public.sales_invoice_lines (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.sales_invoices(id) on delete cascade,
  company_id      uuid not null references public.companies(id) on delete cascade,
  position        integer not null,
  product_id      uuid references public.products(id) on delete set null,
  description     text not null check (length(trim(description)) between 1 and 300),
  kind            text not null check (kind in ('producto', 'servicio')),
  withholding     text not null check (withholding in ('compras', 'servicios', 'honorarios', 'ninguna')),
  income_account  text not null check (public.income_account_name(income_account) is not null),
  quantity        numeric(14,4) not null check (quantity > 0),
  unit_price      numeric(18,2) not null check (unit_price >= 0),
  discount_pct    numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  vat             text not null check (vat in ('19', '5', 'exento', 'excluido')),
  gross           numeric(18,2) not null,
  discount        numeric(18,2) not null,
  base            numeric(18,2) not null,
  vat_amount      numeric(18,2) not null,
  total           numeric(18,2) not null
);

-- 5) Cobros (recibos de caja) y las facturas a las que se aplican
create table public.receipts (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete cascade,
  number              integer not null,
  tercero_id          uuid not null references public.terceros(id) on delete restrict,
  receipt_date        date not null,
  treasury_account_id uuid references public.treasury_accounts(id),
  amount              numeric(18,2) not null default 0 check (amount >= 0),
  method              text not null default 'transferencia'
                      check (method in ('transferencia', 'consignacion', 'efectivo', 'cheque', 'tarjeta', 'otro')),
  reference           text,
  ret_income          numeric(18,2) not null default 0 check (ret_income >= 0),
  ret_vat             numeric(18,2) not null default 0 check (ret_vat >= 0),
  ret_ica             numeric(18,2) not null default 0 check (ret_ica >= 0),
  advance_used        numeric(18,2) not null default 0 check (advance_used >= 0),
  advance_created     numeric(18,2) not null default 0 check (advance_created >= 0),
  applied             numeric(18,2) not null default 0 check (applied >= 0),
  status              text not null default 'posted' check (status in ('posted', 'voided')),
  journal_entry_id    uuid references public.journal_entries(id),
  created_by          uuid not null references auth.users(id),
  created_at          timestamptz not null default now(),
  voided_at           timestamptz,
  unique (company_id, number),
  check (amount + ret_income + ret_vat + ret_ica + advance_used = applied + advance_created),
  check (amount = 0 or treasury_account_id is not null)
);

create table public.receipt_applications (
  receipt_id  uuid not null references public.receipts(id) on delete cascade,
  invoice_id  uuid not null references public.sales_invoices(id) on delete restrict,
  company_id  uuid not null references public.companies(id) on delete cascade,
  amount      numeric(18,2) not null check (amount > 0),
  primary key (receipt_id, invoice_id)
);

alter table public.sales_invoices enable row level security;
alter table public.sales_invoice_lines enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_applications enable row level security;
create policy "miembros ven facturas" on public.sales_invoices
  for select using (public.is_member(company_id));
create policy "miembros ven líneas de factura" on public.sales_invoice_lines
  for select using (public.is_member(company_id));
create policy "miembros ven cobros" on public.receipts
  for select using (public.is_member(company_id));
create policy "miembros ven aplicaciones de cobros" on public.receipt_applications
  for select using (public.is_member(company_id));
revoke insert, update, delete on public.sales_invoices from anon, authenticated;
revoke insert, update, delete on public.sales_invoice_lines from anon, authenticated;
revoke insert, update, delete on public.receipts from anon, authenticated;
revoke insert, update, delete on public.receipt_applications from anon, authenticated;

-- 6) Guardar una factura en borrador (crear o reemplazar). Los valores de cada línea se
--    recalculan aquí; las retenciones llegan calculadas y se validan contra sus bases.
create or replace function public.save_sales_invoice(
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
  inv_id     uuid := p_invoice_id;
  cur        public.sales_invoices%rowtype;
  t          public.terceros%rowtype;
  l          jsonb;
  pos        integer := 0;
  q          numeric;
  price      numeric;
  pct        numeric;
  g          numeric;
  d          numeric;
  b          numeric;
  v          numeric;
  rate       numeric;
  s          record;
  r_goods    numeric := round(coalesce((p_header->>'ret_goods')::numeric, 0));
  r_serv     numeric := round(coalesce((p_header->>'ret_services')::numeric, 0));
  r_fees     numeric := round(coalesce((p_header->>'ret_fees')::numeric, 0));
  r_vat      numeric := round(coalesce((p_header->>'ret_vat')::numeric, 0));
  r_ica      numeric := round(coalesce((p_header->>'ret_ica')::numeric, 0));
  issue      date := (p_header->>'issue_date')::date;
  due        date := (p_header->>'due_date')::date;
  form       text := coalesce(p_header->>'payment_form', 'credito');
  opening    boolean := coalesce((p_header->>'is_opening')::boolean, false);
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar facturas en esta empresa';
  end if;
  select * into t from public.terceros
   where id = (p_header->>'tercero_id')::uuid and company_id = p_company_id;
  if not found or not t.is_customer then
    raise exception 'Elige un cliente de esta empresa';
  end if;
  if issue is null or due is null or due < issue then
    raise exception 'Revisa la fecha de la factura y su vencimiento';
  end if;
  if coalesce(trim(p_header->>'number'), '') = '' then
    raise exception 'Escribe el número de la factura';
  end if;
  if form not in ('credito', 'contado') then
    raise exception 'Elige la forma de pago';
  end if;
  if opening and form = 'contado' then
    raise exception 'Una factura anterior (de saldos iniciales) no puede ser de contado';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Agrega al menos un producto o servicio';
  end if;
  if least(r_goods, r_serv, r_fees, r_vat, r_ica) < 0 then
    raise exception 'Las retenciones no pueden ser negativas';
  end if;

  if inv_id is not null then
    select * into cur from public.sales_invoices where id = inv_id for update;
    if not found or cur.company_id <> p_company_id then
      raise exception 'La factura no existe';
    end if;
    if cur.status <> 'draft' then
      raise exception 'Solo se pueden editar facturas en borrador';
    end if;
    delete from public.sales_invoice_lines where invoice_id = inv_id;
    update public.sales_invoices
       set tercero_id = t.id, number = trim(p_header->>'number'), issue_date = issue, due_date = due,
           payment_form = form, term_days = coalesce((p_header->>'term_days')::integer, 0),
           is_opening = opening, notes = nullif(trim(p_header->>'notes'), ''),
           ica_rate = coalesce((p_header->>'ica_rate')::numeric, 0)
     where id = inv_id;
  else
    insert into public.sales_invoices
      (company_id, tercero_id, number, issue_date, due_date, payment_form, term_days, is_opening, notes,
       ica_rate, created_by)
    values
      (p_company_id, t.id, trim(p_header->>'number'), issue, due, form,
       coalesce((p_header->>'term_days')::integer, 0), opening, nullif(trim(p_header->>'notes'), ''),
       coalesce((p_header->>'ica_rate')::numeric, 0), auth.uid())
    returning id into inv_id;
  end if;

  for l in select * from jsonb_array_elements(p_lines) loop
    pos   := pos + 1;
    q     := (l->>'quantity')::numeric;
    price := (l->>'unit_price')::numeric;
    pct   := coalesce((l->>'discount_pct')::numeric, 0);
    if q is null or q <= 0 or price is null or price < 0 or pct < 0 or pct > 100 then
      raise exception 'Revisa la cantidad, el precio y el descuento de la línea %', pos;
    end if;
    rate := case l->>'vat' when '19' then 19 when '5' then 5 else 0 end;
    g := round(round(q, 4) * round(price));
    d := round(g * pct / 100);
    b := g - d;
    v := round(b * rate / 100);
    if (l->>'product_id') is not null and not exists (
      select 1 from public.products p where p.id = (l->>'product_id')::uuid and p.company_id = p_company_id
    ) then
      raise exception 'El producto de la línea % no es de esta empresa', pos;
    end if;
    insert into public.sales_invoice_lines
      (invoice_id, company_id, position, product_id, description, kind, withholding, income_account,
       quantity, unit_price, discount_pct, vat, gross, discount, base, vat_amount, total)
    values
      (inv_id, p_company_id, pos, (l->>'product_id')::uuid, trim(l->>'description'),
       coalesce(l->>'kind', 'producto'), coalesce(l->>'withholding', 'ninguna'),
       coalesce(l->>'income_account', '4135'), round(q, 4), round(price), pct, l->>'vat', g, d, b, v, b + v);
  end loop;

  select coalesce(sum(gross), 0) as gross, coalesce(sum(discount), 0) as disc, coalesce(sum(base), 0) as base,
         coalesce(sum(vat_amount), 0) as vat,
         coalesce(sum(base) filter (where withholding = 'compras'), 0)    as b_goods,
         coalesce(sum(base) filter (where withholding = 'servicios'), 0)  as b_serv,
         coalesce(sum(base) filter (where withholding = 'honorarios'), 0) as b_fees
    into s
    from public.sales_invoice_lines where invoice_id = inv_id;

  if r_goods > s.b_goods or r_serv > s.b_serv or r_fees > s.b_fees or r_vat > s.vat or r_ica > s.base then
    raise exception 'Una retención es mayor que su base: revisa las retenciones';
  end if;
  if s.base + s.vat - (r_goods + r_serv + r_fees + r_vat + r_ica) < 0 then
    raise exception 'Las retenciones superan el total de la factura';
  end if;

  update public.sales_invoices
     set subtotal = s.gross, discount = s.disc, vat = s.vat, total = s.base + s.vat,
         ret_goods = r_goods, ret_services = r_serv, ret_fees = r_fees, ret_vat = r_vat, ret_ica = r_ica,
         net_total = s.base + s.vat - (r_goods + r_serv + r_fees + r_vat + r_ica)
   where id = inv_id;
  return inv_id;
end;
$$;

-- 7) Borrar un borrador
create or replace function public.delete_sales_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.sales_invoices%rowtype;
begin
  select * into inv from public.sales_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para borrar facturas en esta empresa';
  end if;
  if inv.status <> 'draft' then
    raise exception 'Solo se borran facturas en borrador; las contabilizadas se anulan';
  end if;
  delete from public.sales_invoices where id = p_invoice_id;
end;
$$;

-- Línea de asiento sobre una cuenta que se crea si falta (uso interno)
create or replace function public.sales_entry_line(
  p_entry_id   uuid,
  p_company_id uuid,
  p_code       text,
  p_name       text,
  p_nature     public.account_nature,
  p_debit      numeric,
  p_credit     numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(p_debit, 0) = 0 and coalesce(p_credit, 0) = 0 then
    return;
  end if;
  if length(p_code) > 4 then
    perform public.ensure_account(p_company_id, left(p_code, 4),
      case left(p_code, 4)
        when '1305' then 'Clientes'
        when '1355' then 'Anticipo de impuestos y contribuciones o saldos a favor'
        when '2805' then 'Anticipos y avances recibidos'
        else p_name end,
      p_nature);
  end if;
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (p_entry_id, p_company_id, public.ensure_account(p_company_id, p_code, p_name, p_nature),
          coalesce(p_debit, 0), coalesce(p_credit, 0));
end;
$$;

revoke all on function public.sales_entry_line(uuid, uuid, text, text, public.account_nature, numeric, numeric) from public;

-- Siguiente número de cobro de la empresa (uso interno, dentro de una transacción)
create or replace function public.next_receipt_number(p_company_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('receipts:' || p_company_id::text));
  select coalesce(max(number), 0) + 1 into n from public.receipts where company_id = p_company_id;
  return n;
end;
$$;

revoke all on function public.next_receipt_number(uuid) from public;

-- 8) Registrar un cobro: dinero recibido + retenciones + saldo a favor usado = lo aplicado a
--    facturas + lo que queda como nuevo saldo a favor del cliente (anticipo).
create or replace function public.register_receipt(
  p_company_id   uuid,
  p_tercero_id   uuid,
  p_date         date,
  p_treasury_id  uuid,
  p_amount       numeric,
  p_method       text,
  p_reference    text,
  p_ret_income   numeric,
  p_ret_vat      numeric,
  p_ret_ica      numeric,
  p_advance_used numeric,
  p_applications jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t          public.terceros%rowtype;
  tr         public.treasury_accounts%rowtype;
  inv        public.sales_invoices%rowtype;
  a          jsonb;
  amt        numeric;
  v_applied  numeric := 0;
  cash       numeric := round(coalesce(p_amount, 0), 2);
  r_inc      numeric := round(coalesce(p_ret_income, 0), 2);
  r_vat      numeric := round(coalesce(p_ret_vat, 0), 2);
  r_ica      numeric := round(coalesce(p_ret_ica, 0), 2);
  adv_used   numeric := round(coalesce(p_advance_used, 0), 2);
  adv_new    numeric;
  available  numeric;
  rec_id     uuid;
  rec_number integer;
  entry_id   uuid;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar cobros en esta empresa';
  end if;
  select * into t from public.terceros where id = p_tercero_id and company_id = p_company_id;
  if not found then
    raise exception 'Elige un cliente de esta empresa';
  end if;
  if p_date is null then
    raise exception 'Indica la fecha del cobro';
  end if;
  if least(cash, r_inc, r_vat, r_ica, adv_used) < 0 then
    raise exception 'Los valores del cobro no pueden ser negativos';
  end if;
  if cash > 0 then
    select * into tr from public.treasury_accounts
     where id = p_treasury_id and company_id = p_company_id and is_active;
    if not found then
      raise exception 'Elige la cuenta donde entró el dinero';
    end if;
  end if;
  if adv_used > 0 then
    select coalesce(sum(advance_created - advance_used), 0) into available
      from public.receipts
     where company_id = p_company_id and tercero_id = t.id and status = 'posted';
    if adv_used > available then
      raise exception 'El cliente solo tiene % de saldo a favor', available;
    end if;
  end if;

  rec_number := public.next_receipt_number(p_company_id);
  insert into public.receipts
    (company_id, number, tercero_id, receipt_date, treasury_account_id, amount, method, reference,
     ret_income, ret_vat, ret_ica, advance_used, advance_created, applied, created_by)
  values
    (p_company_id, rec_number, t.id, p_date, case when cash > 0 then tr.id end, cash,
     coalesce(p_method, 'transferencia'), nullif(trim(p_reference), ''),
     r_inc, r_vat, r_ica, adv_used, cash + r_inc + r_vat + r_ica + adv_used, 0, auth.uid())
  returning id into rec_id;

  for a in select * from jsonb_array_elements(coalesce(p_applications, '[]'::jsonb)) loop
    amt := round(coalesce((a->>'amount')::numeric, 0), 2);
    continue when amt = 0;
    if amt < 0 then
      raise exception 'Un valor aplicado es negativo';
    end if;
    select * into inv from public.sales_invoices where id = (a->>'invoice_id')::uuid for update;
    if not found or inv.company_id <> p_company_id or inv.tercero_id <> t.id then
      raise exception 'Una de las facturas no es de este cliente';
    end if;
    if inv.status <> 'posted' then
      raise exception 'La factura % no está contabilizada', inv.number;
    end if;
    if amt > inv.net_total - inv.paid then
      raise exception 'A la factura % le aplicas más de su saldo', inv.number;
    end if;
    insert into public.receipt_applications (receipt_id, invoice_id, company_id, amount)
    values (rec_id, inv.id, p_company_id, amt);
    update public.sales_invoices set paid = paid + amt where id = inv.id;
    v_applied := v_applied + amt;
  end loop;

  adv_new := cash + r_inc + r_vat + r_ica + adv_used - v_applied;
  if adv_new < 0 then
    raise exception 'Aplicaste más de lo que recibiste';
  end if;
  if v_applied = 0 and adv_new = 0 then
    raise exception 'El cobro no tiene valor';
  end if;
  update public.receipts set applied = v_applied, advance_created = adv_new where id = rec_id;

  insert into public.journal_entries
    (company_id, entry_date, description, status, created_by, treasury_account_id)
  values
    (p_company_id, p_date, 'Cobro RC-' || lpad(rec_number::text, 4, '0') || ' · ' || t.name, 'draft', auth.uid(),
     case when cash > 0 then tr.id end)
  returning id into entry_id;

  if cash > 0 then
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, tr.account_id, cash, 0);
  end if;
  perform public.sales_entry_line(entry_id, p_company_id, '135515', 'Retención en la fuente', 'debit', r_inc, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '135517', 'Impuesto a las ventas retenido', 'debit', r_vat, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '135518', 'Impuesto de industria y comercio retenido', 'debit', r_ica, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '280505', 'Anticipos de clientes', 'credit', adv_used, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '130505', 'Clientes nacionales', 'debit', 0, v_applied);
  perform public.sales_entry_line(entry_id, p_company_id, '280505', 'Anticipos de clientes', 'credit', 0, adv_new);
  update public.journal_entries set status = 'posted' where id = entry_id;
  update public.receipts set journal_entry_id = entry_id where id = rec_id;
  return rec_id;
end;
$$;

-- 9) Anular un cobro: asiento inverso y las facturas recuperan su saldo
create or replace function public.void_receipt(p_receipt_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec       public.receipts%rowtype;
  available numeric;
  a         record;
begin
  select * into rec from public.receipts where id = p_receipt_id for update;
  if not found then
    raise exception 'El cobro no existe';
  end if;
  if auth.uid() is null or not public.is_member(rec.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular cobros en esta empresa';
  end if;
  if rec.status <> 'posted' then
    raise exception 'Este cobro ya fue anulado';
  end if;
  if rec.advance_created > 0 then
    select coalesce(sum(advance_created - advance_used), 0) into available
      from public.receipts
     where company_id = rec.company_id and tercero_id = rec.tercero_id and status = 'posted';
    if available - rec.advance_created < 0 then
      raise exception 'El saldo a favor que dejó este cobro ya se usó en otro cobro: anula primero ese';
    end if;
  end if;
  for a in select * from public.receipt_applications where receipt_id = rec.id loop
    update public.sales_invoices set paid = paid - a.amount where id = a.invoice_id;
  end loop;
  if rec.journal_entry_id is not null then
    perform public.reverse_journal_entry(rec.journal_entry_id, p_date, 'Anulación de cobro');
  end if;
  update public.receipts set status = 'voided', voided_at = now() where id = rec.id;
end;
$$;

-- 10) Contabilizar una factura: asiento de la venta y, si es de contado, el cobro inmediato
create or replace function public.post_sales_invoice(
  p_invoice_id  uuid,
  p_treasury_id uuid default null,
  p_method      text default 'efectivo'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv      public.sales_invoices%rowtype;
  t        public.terceros%rowtype;
  entry_id uuid;
  acc      record;
begin
  select * into inv from public.sales_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para contabilizar facturas en esta empresa';
  end if;
  if inv.status <> 'draft' then
    raise exception 'Esta factura ya fue contabilizada';
  end if;
  if inv.total <= 0 then
    raise exception 'La factura no tiene valor';
  end if;
  if inv.payment_form = 'contado' and p_treasury_id is null then
    raise exception 'Elige la cuenta donde entró el dinero de esta venta de contado';
  end if;
  select * into t from public.terceros where id = inv.tercero_id;

  if not inv.is_opening then
    insert into public.journal_entries (company_id, entry_date, description, status, created_by)
    values (inv.company_id, inv.issue_date, 'Factura de venta ' || inv.number || ' · ' || t.name, 'draft', auth.uid())
    returning id into entry_id;

    perform public.sales_entry_line(entry_id, inv.company_id, '130505', 'Clientes nacionales', 'debit', inv.net_total, 0);
    perform public.sales_entry_line(entry_id, inv.company_id, '135515', 'Retención en la fuente', 'debit',
                                    inv.ret_goods + inv.ret_services + inv.ret_fees, 0);
    perform public.sales_entry_line(entry_id, inv.company_id, '135517', 'Impuesto a las ventas retenido', 'debit', inv.ret_vat, 0);
    perform public.sales_entry_line(entry_id, inv.company_id, '135518', 'Impuesto de industria y comercio retenido', 'debit', inv.ret_ica, 0);
    for acc in
      select income_account, sum(base) as base
        from public.sales_invoice_lines where invoice_id = inv.id
       group by income_account order by income_account
    loop
      perform public.sales_entry_line(entry_id, inv.company_id, acc.income_account,
                                      public.income_account_name(acc.income_account), 'credit', 0, acc.base);
    end loop;
    perform public.sales_entry_line(entry_id, inv.company_id, '2408', 'IVA por pagar', 'credit', 0, inv.vat);
    -- El trigger de partida doble valida que débitos y créditos cuadren
    update public.journal_entries set status = 'posted' where id = entry_id;
  end if;

  update public.sales_invoices
     set status = 'posted', journal_entry_id = entry_id, posted_at = now()
   where id = inv.id;

  if inv.payment_form = 'contado' and inv.net_total > 0 then
    perform public.register_receipt(inv.company_id, inv.tercero_id, inv.issue_date, p_treasury_id, inv.net_total,
                                    coalesce(p_method, 'efectivo'), 'Venta de contado ' || inv.number, 0, 0, 0, 0,
                                    jsonb_build_array(jsonb_build_object('invoice_id', inv.id, 'amount', inv.net_total)));
  end if;
  return inv.id;
end;
$$;

-- 11) Anular una factura contabilizada. Si tiene cobros, se anulan con ella cuando se pide
--     (solo cobros aplicados únicamente a esta factura).
create or replace function public.void_sales_invoice(
  p_invoice_id    uuid,
  p_date          date default null,
  p_with_receipts boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.sales_invoices%rowtype;
  r   record;
begin
  select * into inv from public.sales_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'La factura no existe';
  end if;
  if auth.uid() is null or not public.is_member(inv.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular facturas en esta empresa';
  end if;
  if inv.status <> 'posted' then
    raise exception 'Solo se anulan facturas contabilizadas';
  end if;

  if inv.paid > 0 then
    if not p_with_receipts then
      raise exception 'TIENE_COBROS: esta factura tiene cobros aplicados por %', inv.paid;
    end if;
    for r in
      select distinct rc.id, rc.number
        from public.receipt_applications ra
        join public.receipts rc on rc.id = ra.receipt_id
       where ra.invoice_id = inv.id and rc.status = 'posted'
    loop
      if exists (select 1 from public.receipt_applications x where x.receipt_id = r.id and x.invoice_id <> inv.id) then
        raise exception 'El cobro RC-% también se aplicó a otras facturas: anúlalo desde Cobros', lpad(r.number::text, 4, '0');
      end if;
      perform public.void_receipt(r.id, p_date);
    end loop;
  end if;

  if inv.journal_entry_id is not null then
    perform public.reverse_journal_entry(inv.journal_entry_id, p_date, 'Anulación de factura');
  end if;
  update public.sales_invoices set status = 'voided', voided_at = now() where id = inv.id;
end;
$$;

revoke all on function public.save_sales_invoice(uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.delete_sales_invoice(uuid) from public;
revoke all on function public.post_sales_invoice(uuid, uuid, text) from public;
revoke all on function public.void_sales_invoice(uuid, date, boolean) from public;
revoke all on function public.register_receipt(uuid, uuid, date, uuid, numeric, text, text, numeric, numeric, numeric, numeric, jsonb) from public;
revoke all on function public.void_receipt(uuid, date) from public;
grant execute on function public.save_sales_invoice(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.delete_sales_invoice(uuid) to authenticated;
grant execute on function public.post_sales_invoice(uuid, uuid, text) to authenticated;
grant execute on function public.void_sales_invoice(uuid, date, boolean) to authenticated;
grant execute on function public.register_receipt(uuid, uuid, date, uuid, numeric, text, text, numeric, numeric, numeric, numeric, jsonb) to authenticated;
grant execute on function public.void_receipt(uuid, date) to authenticated;

-- 12) Seguridad: las funciones internas que escriben sin revisar permisos no se pueden llamar
--     desde la app (Supabase da permiso de ejecución a anon y authenticated por defecto).
revoke execute on function public.ensure_account(uuid, text, text, public.account_nature) from anon, authenticated;
revoke execute on function public.payroll_entry_line(uuid, uuid, text, text, public.account_nature, numeric, numeric) from anon, authenticated;
revoke execute on function public.sales_entry_line(uuid, uuid, text, text, public.account_nature, numeric, numeric) from anon, authenticated;
revoke execute on function public.next_receipt_number(uuid) from anon, authenticated;
