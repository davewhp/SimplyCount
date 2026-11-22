-- SimplyCount 0018: deterioro y castigo de cartera, y recuperación de facturas castigadas.
--
-- Deterioro: parte de la cartera vencida que probablemente no se cobrará. Cada cálculo deja en
--   cada factura su deterioro (sales_invoices.impairment) y registra la diferencia:
--   si sube, débito 519910 (gasto) y crédito 139905; si baja, débito 139905 y crédito 425035 (ingreso).
-- Castigo: da por perdida una factura vencida. Débito 139905 por el deterioro que tenía, débito 519910
--   por el resto y crédito 130505 por el saldo. La factura queda 'written_off' y sale de la cartera.
-- Recuperación: lo que el cliente pague después de un castigo entra a 425005 (no vuelve a la cartera).
-- Las ventas y el IVA de la factura no cambian.

-- 1) Cuentas en la plantilla (las empresas que ya existen las crean al primer uso)
insert into public.puc_template (code, name, nature, level) values
  ('1399', 'Deterioro de cartera (cuenta correctora)', 'credit', 3),
  ('4250', 'Recuperaciones', 'credit', 3),
  ('5199', 'Deterioro y provisiones', 'debit', 3)
on conflict (code) do nothing;

-- Nombres de las cuentas padre que se crean al vuelo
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
        when '1399' then 'Deterioro de cartera (cuenta correctora)'
        when '4250' then 'Recuperaciones'
        when '5199' then 'Deterioro y provisiones'
        else p_name end,
      p_nature);
  end if;
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (p_entry_id, p_company_id, public.ensure_account(p_company_id, p_code, p_name, p_nature),
          coalesce(p_debit, 0), coalesce(p_credit, 0));
end;
$$;

-- 2) Facturas: estado castigada y deterioro vigente de cada una
alter table public.sales_invoices drop constraint if exists sales_invoices_status_check;
alter table public.sales_invoices
  add constraint sales_invoices_status_check check (status in ('draft', 'posted', 'voided', 'written_off'));
alter table public.sales_invoices
  add column if not exists impairment numeric(18,2) not null default 0 check (impairment >= 0);
alter table public.receipt_applications
  add column if not exists is_recovery boolean not null default false;  -- aplicado a una factura ya castigada

-- 3) Castigos
create table if not exists public.receivable_writeoffs (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete cascade,
  invoice_id          uuid not null references public.sales_invoices(id) on delete cascade,
  writeoff_date       date not null,
  amount              numeric(18,2) not null check (amount > 0),   -- saldo que se castigó
  impairment_used     numeric(18,2) not null default 0 check (impairment_used >= 0),
  impairment_released numeric(18,2) not null default 0 check (impairment_released >= 0),
  expense             numeric(18,2) not null default 0 check (expense >= 0),
  paid_before         numeric(18,2) not null default 0,             -- cobrado antes del castigo
  reason              text not null check (length(trim(reason)) between 1 and 120),
  support             text check (support is null or length(support) <= 1000),
  status              text not null default 'posted' check (status in ('posted', 'reversed')),
  journal_entry_id    uuid references public.journal_entries(id) on delete set null,
  reversal_entry_id   uuid references public.journal_entries(id) on delete set null,
  reversed_at         timestamptz,
  created_by          uuid not null references auth.users(id),
  created_at          timestamptz not null default now()
);
create unique index if not exists receivable_writeoffs_vigente on public.receivable_writeoffs (invoice_id) where status = 'posted';
create index if not exists receivable_writeoffs_empresa on public.receivable_writeoffs (company_id, writeoff_date);

-- 4) Deterioro: cada cálculo y su detalle por factura
create table if not exists public.impairment_runs (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  run_date         date not null,
  rates            jsonb not null,   -- % para: vencida hasta 3 meses, de 3 a 6, de 6 a 12, más de 12
  total_required   numeric(18,2) not null default 0,
  total_previous   numeric(18,2) not null default 0,
  increase         numeric(18,2) not null default 0,
  decrease         numeric(18,2) not null default 0,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_by       uuid not null references auth.users(id),
  created_at       timestamptz not null default now()
);
create index if not exists impairment_runs_empresa on public.impairment_runs (company_id, run_date);

create table if not exists public.impairment_lines (
  run_id       uuid not null references public.impairment_runs(id) on delete cascade,
  company_id   uuid not null references public.companies(id) on delete cascade,
  invoice_id   uuid not null references public.sales_invoices(id) on delete cascade,
  days_overdue integer not null,
  balance      numeric(18,2) not null,
  pct          numeric(6,2) not null,
  is_manual    boolean not null default false,
  required     numeric(18,2) not null,
  previous     numeric(18,2) not null,
  primary key (run_id, invoice_id)
);

alter table public.receivable_writeoffs enable row level security;
alter table public.impairment_runs enable row level security;
alter table public.impairment_lines enable row level security;
drop policy if exists "miembros ven castigos" on public.receivable_writeoffs;
create policy "miembros ven castigos" on public.receivable_writeoffs
  for select using (public.is_member(company_id));
drop policy if exists "miembros ven deterioros" on public.impairment_runs;
create policy "miembros ven deterioros" on public.impairment_runs
  for select using (public.is_member(company_id));
drop policy if exists "miembros ven detalle de deterioros" on public.impairment_lines;
create policy "miembros ven detalle de deterioros" on public.impairment_lines
  for select using (public.is_member(company_id));
revoke insert, update, delete on public.receivable_writeoffs from anon, authenticated;
revoke insert, update, delete on public.impairment_runs from anon, authenticated;
revoke insert, update, delete on public.impairment_lines from anon, authenticated;

-- 5) Cálculo del deterioro a una fecha (no guarda nada). Saldo y días se miden a esa fecha.
--    p_rates: [hasta 3 meses, de 3 a 6, de 6 a 12, más de 12] en %; p_overrides: {"<id factura>": %}.
create or replace function public.impairment_preview(
  p_company_id uuid,
  p_date       date,
  p_rates      jsonb default '[0, 5, 10, 15]',
  p_overrides  jsonb default '{}'
)
returns table (
  invoice_id   uuid,
  number       text,
  tercero_id   uuid,
  due_date     date,
  days_overdue integer,
  balance      numeric,
  pct          numeric,
  is_manual    boolean,
  required     numeric,
  previous     numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select i.id, i.number, i.tercero_id, i.due_date, i.impairment, i.status,
           case when i.status = 'posted'
                then i.net_total - coalesce((
                       select sum(ra.amount)
                         from public.receipt_applications ra
                         join public.receipts r on r.id = ra.receipt_id
                        where ra.invoice_id = i.id and r.status = 'posted' and r.receipt_date <= p_date), 0)
                else 0 end as bal,
           (p_date - i.due_date) as days
      from public.sales_invoices i
     where i.company_id = p_company_id
       and ((i.status = 'posted' and i.issue_date <= p_date) or i.impairment > 0)
  ),
  calc as (
    select b.*,
           coalesce(p_overrides, '{}'::jsonb) ? b.id::text as manual,
           case when b.status <> 'posted' or b.bal <= 0 then 0
                when coalesce(p_overrides, '{}'::jsonb) ? b.id::text then (p_overrides ->> b.id::text)::numeric
                when b.days > 365 then (p_rates ->> 3)::numeric
                when b.days > 180 then (p_rates ->> 2)::numeric
                when b.days > 90 then (p_rates ->> 1)::numeric
                when b.days > 0 then (p_rates ->> 0)::numeric
                else 0 end as rate
      from base b
  )
  select c.id, c.number, c.tercero_id, c.due_date, greatest(c.days, 0)::integer, greatest(c.bal, 0),
         c.rate, c.manual, round(greatest(c.bal, 0) * c.rate / 100, 0), c.impairment
    from calc c
   where (c.bal > 0 and c.days > 0) or c.impairment > 0 or c.manual
   order by c.days desc, c.number;
$$;

-- 6) Registrar el deterioro a una fecha
create or replace function public.run_impairment(
  p_company_id uuid,
  p_date       date,
  p_rates      jsonb,
  p_overrides  jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run   uuid;
  v_entry uuid;
  v_inc   numeric := 0;
  v_dec   numeric := 0;
  v_req   numeric := 0;
  v_prev  numeric := 0;
  r       record;
begin
  if auth.uid() is null or not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar el deterioro en esta empresa';
  end if;
  if p_date is null then
    raise exception 'Indica la fecha del cálculo';
  end if;
  if p_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'La fecha del cálculo no puede ser futura';
  end if;
  if jsonb_typeof(p_rates) is distinct from 'array' or jsonb_array_length(p_rates) <> 4
     or exists (select 1 from jsonb_array_elements(p_rates) e
                 where jsonb_typeof(e) <> 'number' or e::text::numeric < 0 or e::text::numeric > 100) then
    raise exception 'Los porcentajes deben estar entre 0 y 100';
  end if;
  if p_overrides is not null and (jsonb_typeof(p_overrides) <> 'object'
     or exists (select 1 from jsonb_each(p_overrides) e
                 where jsonb_typeof(e.value) <> 'number' or e.value::text::numeric < 0 or e.value::text::numeric > 100)) then
    raise exception 'Los porcentajes deben estar entre 0 y 100';
  end if;
  if exists (select 1 from public.impairment_runs where company_id = p_company_id and run_date > p_date) then
    raise exception 'Ya hay un cálculo de deterioro con fecha posterior: usa esa fecha o una más reciente';
  end if;

  insert into public.impairment_runs (company_id, run_date, rates, created_by)
  values (p_company_id, p_date, p_rates, auth.uid())
  returning id into v_run;

  for r in select * from public.impairment_preview(p_company_id, p_date, p_rates, coalesce(p_overrides, '{}'::jsonb)) loop
    continue when r.required = 0 and r.previous = 0;
    insert into public.impairment_lines (run_id, company_id, invoice_id, days_overdue, balance, pct, is_manual, required, previous)
    values (v_run, p_company_id, r.invoice_id, r.days_overdue, r.balance, r.pct, r.is_manual, r.required, r.previous);
    v_req := v_req + r.required;
    v_prev := v_prev + r.previous;
    if r.required > r.previous then
      v_inc := v_inc + r.required - r.previous;
    else
      v_dec := v_dec + r.previous - r.required;
    end if;
    if r.required <> r.previous then
      update public.sales_invoices set impairment = r.required where id = r.invoice_id;
    end if;
  end loop;

  if v_inc > 0 or v_dec > 0 then
    insert into public.journal_entries (company_id, entry_date, description, status, created_by)
    values (p_company_id, p_date, 'Deterioro de cartera al ' || to_char(p_date, 'DD/MM/YYYY'), 'draft', auth.uid())
    returning id into v_entry;
    perform public.sales_entry_line(v_entry, p_company_id, '519910', 'Deterioro de cartera · Deudores', 'debit', v_inc, 0);
    if v_inc > v_dec then
      perform public.sales_entry_line(v_entry, p_company_id, '139905', 'Deterioro · Clientes', 'credit', 0, v_inc - v_dec);
    elsif v_dec > v_inc then
      perform public.sales_entry_line(v_entry, p_company_id, '139905', 'Deterioro · Clientes', 'credit', v_dec - v_inc, 0);
    end if;
    perform public.sales_entry_line(v_entry, p_company_id, '425035', 'Recuperaciones · De deterioro', 'credit', 0, v_dec);
    update public.journal_entries set status = 'posted' where id = v_entry;
  end if;

  update public.impairment_runs
     set total_required = v_req, total_previous = v_prev, increase = v_inc, decrease = v_dec, journal_entry_id = v_entry
   where id = v_run;
  return v_run;
end;
$$;

-- 7) Castigar una o varias facturas vencidas (de la misma empresa)
create or replace function public.write_off_invoices(
  p_invoice_ids uuid[],
  p_date        date,
  p_reason      text,
  p_support     text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      uuid;
  v_company uuid;
  inv       public.sales_invoices%rowtype;
  t_name    text;
  bal       numeric;
  imp       numeric;
  expense   numeric;
  released  numeric;
  entry_id  uuid;
  n         integer := 0;
begin
  if p_invoice_ids is null or cardinality(p_invoice_ids) = 0 then
    raise exception 'Elige al menos una factura';
  end if;
  if p_date is null then
    raise exception 'Indica la fecha del castigo';
  end if;
  if p_date > (now() at time zone 'America/Bogota')::date then
    raise exception 'La fecha del castigo no puede ser futura';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Indica el motivo del castigo';
  end if;

  foreach v_id in array p_invoice_ids loop
    select * into inv from public.sales_invoices where id = v_id for update;
    if not found then
      raise exception 'Una de las facturas no existe';
    end if;
    if v_company is null then
      v_company := inv.company_id;
      if auth.uid() is null or not public.is_member(v_company, 'accountant') then
        raise exception 'No tienes permiso para castigar cartera en esta empresa';
      end if;
    elsif inv.company_id <> v_company then
      raise exception 'Las facturas deben ser de la misma empresa';
    end if;
    if inv.status <> 'posted' then
      raise exception 'La factura % no está contabilizada o ya fue castigada', inv.number;
    end if;
    bal := inv.net_total - inv.paid;
    if bal <= 0 then
      raise exception 'La factura % no tiene saldo por cobrar', inv.number;
    end if;
    if inv.due_date >= p_date then
      raise exception 'La factura % todavía no está vencida', inv.number;
    end if;

    imp := inv.impairment;
    expense := greatest(bal - imp, 0);
    released := greatest(imp - bal, 0);
    select name into t_name from public.terceros where id = inv.tercero_id;

    insert into public.journal_entries (company_id, entry_date, description, status, created_by)
    values (v_company, p_date, 'Castigo de cartera ' || inv.number || ' · ' || coalesce(t_name, ''), 'draft', auth.uid())
    returning id into entry_id;
    perform public.sales_entry_line(entry_id, v_company, '139905', 'Deterioro · Clientes', 'credit', imp, 0);
    perform public.sales_entry_line(entry_id, v_company, '519910', 'Deterioro de cartera · Deudores', 'debit', expense, 0);
    perform public.sales_entry_line(entry_id, v_company, '130505', 'Clientes nacionales', 'debit', 0, bal);
    perform public.sales_entry_line(entry_id, v_company, '425035', 'Recuperaciones · De deterioro', 'credit', 0, released);
    update public.journal_entries set status = 'posted' where id = entry_id;

    insert into public.receivable_writeoffs
      (company_id, invoice_id, writeoff_date, amount, impairment_used, impairment_released, expense, paid_before,
       reason, support, journal_entry_id, created_by)
    values
      (v_company, inv.id, p_date, bal, imp, released, expense, inv.paid,
       left(trim(p_reason), 120), nullif(left(trim(coalesce(p_support, '')), 1000), ''), entry_id, auth.uid());
    update public.sales_invoices set status = 'written_off', impairment = 0 where id = inv.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- 8) Revertir un castigo (solo si no tiene recuperaciones)
create or replace function public.reverse_write_off(p_writeoff_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w   public.receivable_writeoffs%rowtype;
  inv public.sales_invoices%rowtype;
  rev uuid;
begin
  select * into w from public.receivable_writeoffs where id = p_writeoff_id for update;
  if not found then
    raise exception 'El castigo no existe';
  end if;
  if auth.uid() is null or not public.is_member(w.company_id, 'accountant') then
    raise exception 'No tienes permiso para revertir castigos en esta empresa';
  end if;
  if w.status <> 'posted' then
    raise exception 'Este castigo ya fue revertido';
  end if;
  select * into inv from public.sales_invoices where id = w.invoice_id for update;
  if inv.paid <> w.paid_before then
    raise exception 'Esta factura ya tiene recuperaciones: anula primero esos cobros';
  end if;
  if w.journal_entry_id is not null then
    rev := public.reverse_journal_entry(w.journal_entry_id, coalesce(p_date, (now() at time zone 'America/Bogota')::date),
                                        'Reversión del castigo de ' || inv.number);
  end if;
  update public.sales_invoices set status = 'posted', impairment = w.impairment_used where id = inv.id;
  update public.receivable_writeoffs set status = 'reversed', reversed_at = now(), reversal_entry_id = rev where id = w.id;
end;
$$;

-- 9) Cobros: lo que se aplica a una factura castigada es una recuperación (425005)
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
  t           public.terceros%rowtype;
  tr          public.treasury_accounts%rowtype;
  inv         public.sales_invoices%rowtype;
  a           jsonb;
  amt         numeric;
  v_applied   numeric := 0;
  v_recovered numeric := 0;
  cash        numeric := round(coalesce(p_amount, 0), 2);
  r_inc       numeric := round(coalesce(p_ret_income, 0), 2);
  r_vat       numeric := round(coalesce(p_ret_vat, 0), 2);
  r_ica       numeric := round(coalesce(p_ret_ica, 0), 2);
  adv_used    numeric := round(coalesce(p_advance_used, 0), 2);
  adv_new     numeric;
  available   numeric;
  rec_id      uuid;
  rec_number  integer;
  entry_id    uuid;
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
    if inv.status = 'written_off' then
      if amt > inv.net_total - inv.paid then
        raise exception 'A la factura % le aplicas más de lo que falta por recuperar', inv.number;
      end if;
      v_recovered := v_recovered + amt;
    elsif inv.status = 'posted' then
      if amt > inv.net_total - inv.paid then
        raise exception 'A la factura % le aplicas más de su saldo', inv.number;
      end if;
    else
      raise exception 'La factura % no está contabilizada', inv.number;
    end if;
    insert into public.receipt_applications (receipt_id, invoice_id, company_id, amount, is_recovery)
    values (rec_id, inv.id, p_company_id, amt, inv.status = 'written_off');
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
    (p_company_id, p_date,
     case when v_recovered > 0 and v_recovered = v_applied then 'Recuperación de cartera castigada RC-' else 'Cobro RC-' end
       || lpad(rec_number::text, 4, '0') || ' · ' || t.name,
     'draft', auth.uid(), case when cash > 0 then tr.id end)
  returning id into entry_id;

  if cash > 0 then
    insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
    values (entry_id, p_company_id, tr.account_id, cash, 0);
  end if;
  perform public.sales_entry_line(entry_id, p_company_id, '135515', 'Retención en la fuente', 'debit', r_inc, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '135517', 'Impuesto a las ventas retenido', 'debit', r_vat, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '135518', 'Impuesto de industria y comercio retenido', 'debit', r_ica, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '280505', 'Anticipos de clientes', 'credit', adv_used, 0);
  perform public.sales_entry_line(entry_id, p_company_id, '130505', 'Clientes nacionales', 'debit', 0, v_applied - v_recovered);
  perform public.sales_entry_line(entry_id, p_company_id, '425005', 'Recuperaciones · Deudas malas', 'credit', 0, v_recovered);
  perform public.sales_entry_line(entry_id, p_company_id, '280505', 'Anticipos de clientes', 'credit', 0, adv_new);
  update public.journal_entries set status = 'posted' where id = entry_id;
  update public.receipts set journal_entry_id = entry_id where id = rec_id;
  return rec_id;
end;
$$;

-- 10) Anular un cobro: si se aplicó a una factura que después se castigó, primero se revierte el castigo
--     (si no, el saldo de clientes 130505 dejaría de cuadrar con la cartera).
create or replace function public.void_receipt(p_receipt_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec       public.receipts%rowtype;
  available numeric;
  inv_num   text;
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
  select i.number into inv_num
    from public.receipt_applications ra
    join public.sales_invoices i on i.id = ra.invoice_id
   where ra.receipt_id = rec.id and not ra.is_recovery and i.status = 'written_off'
   limit 1;
  if inv_num is not null then
    raise exception 'Este cobro se aplicó a la factura %, que después se castigó: revierte primero el castigo', inv_num;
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

revoke all on function public.impairment_preview(uuid, date, jsonb, jsonb) from public;
revoke all on function public.run_impairment(uuid, date, jsonb, jsonb) from public;
revoke all on function public.write_off_invoices(uuid[], date, text, text) from public;
revoke all on function public.reverse_write_off(uuid, date) from public;
revoke all on function public.register_receipt(uuid, uuid, date, uuid, numeric, text, text, numeric, numeric, numeric, numeric, jsonb) from public;
grant execute on function public.impairment_preview(uuid, date, jsonb, jsonb) to authenticated;
grant execute on function public.run_impairment(uuid, date, jsonb, jsonb) to authenticated;
grant execute on function public.write_off_invoices(uuid[], date, text, text) to authenticated;
grant execute on function public.reverse_write_off(uuid, date) to authenticated;
grant execute on function public.register_receipt(uuid, uuid, date, uuid, numeric, text, text, numeric, numeric, numeric, numeric, jsonb) to authenticated;
revoke execute on function public.sales_entry_line(uuid, uuid, text, text, public.account_nature, numeric, numeric) from anon, authenticated;
revoke execute on function public.impairment_preview(uuid, date, jsonb, jsonb) from anon;
revoke execute on function public.run_impairment(uuid, date, jsonb, jsonb) from anon;
revoke execute on function public.write_off_invoices(uuid[], date, text, text) from anon;
revoke execute on function public.reverse_write_off(uuid, date) from anon;

-- La API toma de inmediato las tablas y columnas nuevas
notify pgrst, 'reload schema';
