-- SimplyCount: nómina (empleados, liquidaciones, contabilización, pago y anulación)
-- y datos para el panel de inicio.
--
-- Reglas:
-- - El cálculo lo hace el servidor de la app (lib/payroll/calc.ts) y se guarda con save_payroll_run.
-- - Las liquidaciones solo se cambian con funciones de la base (no hay escritura directa).
-- - Contabilizar crea el asiento de nómina; el trigger de partida doble lo valida.

-- 0) Códigos de compensación (CENIT, Banco de la República) para los archivos planos
alter table public.banks add column ach_code text;

update public.banks b set ach_code = v.code
  from (values
    ('Bancolombia', '1007'), ('Banco de Bogotá', '1001'), ('Davivienda', '1051'),
    ('BBVA Colombia', '1013'), ('Banco de Occidente', '1023'), ('Banco Popular', '1002'),
    ('Banco Caja Social', '1032'), ('Scotiabank Colpatria', '1019'),
    ('Banco Agrario de Colombia', '1040'), ('Itaú', '1006'), ('Banco GNB Sudameris', '1012'),
    ('Banco Falabella', '1062'), ('Banco Pichincha', '1060'), ('AV Villas', '1052'),
    ('Banco Finandina', '1063'), ('Banco W', '1053'), ('Banco Mundo Mujer', '1047'),
    ('Bancoomeva', '1061'), ('Lulo Bank', '1070'), ('Nequi', '1507'), ('Daviplata', '1551')
  ) as v(name, code)
 where b.name = v.name;

insert into public.banks (name, kind, ach_code) values
  ('Bancamía', 'banco', '1059'),
  ('Banco Santander de Negocios', 'banco', '1065'),
  ('Banco Coopcentral', 'banco', '1066'),
  ('Mibanco', 'banco', '1067'),
  ('Banco Serfinanza', 'banco', '1069'),
  ('Ban100', 'banco', '1058'),
  ('Citibank', 'banco', '1009'),
  ('Confiar Cooperativa Financiera', 'banco', '1292'),
  ('Coltefinanciera', 'banco', '1370'),
  ('JFK Cooperativa Financiera', 'banco', '1286'),
  ('Cotrafa', 'banco', '1289'),
  ('Cooperativa Financiera de Antioquia', 'banco', '1283'),
  ('Iris', 'banco', '1108'),
  ('RappiPay', 'banco', '1811'),
  ('Movii', 'sedpe', '1801'),
  ('Dale', 'sedpe', '1899')
on conflict (name) do update set ach_code = excluded.ach_code;

-- 1) Cuentas de nómina en la plantilla del PUC (empresas nuevas las reciben al crearse)
insert into public.puc_template (code, name, nature, level) values
  ('25',   'Obligaciones laborales',            'credit', 2),
  ('2505', 'Salarios por pagar',                'credit', 3),
  ('2370', 'Retenciones y aportes de nómina',   'credit', 3),
  ('2380', 'Acreedores varios',                 'credit', 3),
  ('26',   'Pasivos estimados y provisiones',   'credit', 2),
  ('2610', 'Para obligaciones laborales',       'credit', 3)
on conflict (code) do nothing;

-- Crea la cuenta si no existe (y la enlaza con su cuenta de 4 dígitos). Uso interno.
create or replace function public.ensure_account(
  p_company_id uuid,
  p_code       text,
  p_name       text,
  p_nature     public.account_nature
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  acc    uuid;
  parent uuid;
begin
  select id into acc from public.accounts where company_id = p_company_id and code = p_code;
  if acc is not null then
    return acc;
  end if;
  if length(p_code) > 4 then
    select id into parent from public.accounts where company_id = p_company_id and code = left(p_code, 4);
  end if;
  insert into public.accounts (company_id, code, name, nature, parent_id)
  values (p_company_id, p_code, p_name, p_nature, parent)
  returning id into acc;
  return acc;
end;
$$;

revoke all on function public.ensure_account(uuid, text, text, public.account_nature) from public;

-- 2) Tipos
create type public.payroll_periodicity as enum ('mensual', 'quincenal');
create type public.payroll_status as enum ('draft', 'posted', 'paid', 'voided');
create type public.id_doc_type as enum ('CC', 'CE', 'TI', 'PA', 'PEP', 'PPT');
create type public.bank_account_type as enum ('ahorros', 'corriente');

-- 3) Configuración de nómina por empresa
create table public.payroll_settings (
  company_id           uuid primary key references public.companies(id) on delete cascade,
  periodicity          public.payroll_periodicity not null default 'mensual',
  exonerated           boolean not null default true,   -- art. 114-1 del Estatuto Tributario
  payer_treasury_id    uuid references public.treasury_accounts(id),
  payer_account_number text check (payer_account_number is null or payer_account_number ~ '^[0-9]{1,17}$'),
  payer_account_type   public.bank_account_type,
  nit_with_check_digit boolean not null default false,
  updated_at           timestamptz not null default now()
);

alter table public.payroll_settings enable row level security;
create policy "miembros ven configuración de nómina" on public.payroll_settings
  for select using (public.is_member(company_id));
create policy "contador crea configuración de nómina" on public.payroll_settings
  for insert with check (public.is_member(company_id, 'accountant'));
create policy "contador cambia configuración de nómina" on public.payroll_settings
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));

-- 4) Empleados
create table public.employees (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  first_name       text not null check (trim(first_name) <> ''),
  last_name        text not null check (trim(last_name) <> ''),
  doc_type         public.id_doc_type not null default 'CC',
  doc_number       text not null check (doc_number ~ '^[0-9A-Za-z]{3,15}$'),
  email            text,
  phone            text,
  position         text,
  hire_date        date not null,
  termination_date date,
  contract_type    text not null default 'indefinido'
                   check (contract_type in ('indefinido', 'fijo', 'obra_labor')),
  salary           numeric(14,2) not null check (salary > 0),
  integral_salary  boolean not null default false,
  transport_aid    boolean not null default true,
  arl_class        smallint not null default 1 check (arl_class between 1 and 5),
  eps              text,
  pension_fund     text,
  severance_fund   text,
  ccf              text,
  bank_id          uuid references public.banks(id),
  account_type     public.bank_account_type,
  account_number   text check (account_number is null or account_number ~ '^[0-9]{1,17}$'),
  created_at       timestamptz not null default now(),
  unique (company_id, doc_type, doc_number),
  check (termination_date is null or termination_date >= hire_date)
);

alter table public.employees enable row level security;
create policy "miembros ven empleados" on public.employees
  for select using (public.is_member(company_id));
create policy "contador crea empleados" on public.employees
  for insert with check (public.is_member(company_id, 'accountant'));
create policy "contador cambia empleados" on public.employees
  for update using (public.is_member(company_id, 'accountant'))
  with check (public.is_member(company_id, 'accountant'));
create policy "contador elimina empleados" on public.employees
  for delete using (public.is_member(company_id, 'accountant'));

-- 5) Liquidaciones y sus líneas (solo lectura directa; se escriben con funciones)
create table public.payroll_runs (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  period_start      date not null,
  period_end        date not null,
  payment_date      date not null,
  periodicity       public.payroll_periodicity not null,
  status            public.payroll_status not null default 'draft',
  exonerated        boolean not null,
  employees_count   integer not null default 0,
  total_earned      numeric(16,2) not null default 0,
  total_deductions  numeric(16,2) not null default 0,
  total_net         numeric(16,2) not null default 0,
  total_employer    numeric(16,2) not null default 0,
  total_provisions  numeric(16,2) not null default 0,
  total_cost        numeric(16,2) not null default 0,
  journal_entry_id  uuid references public.journal_entries(id),
  payment_entry_id  uuid references public.journal_entries(id),
  created_by        uuid not null references auth.users(id),
  created_at        timestamptz not null default now(),
  check (period_end >= period_start)
);

-- Una sola liquidación vigente por periodo
create unique index payroll_runs_one_per_period
  on public.payroll_runs (company_id, period_start, period_end)
  where status <> 'voided';

create table public.payroll_items (
  id                    uuid primary key default gen_random_uuid(),
  run_id                uuid not null references public.payroll_runs(id) on delete cascade,
  company_id            uuid not null references public.companies(id) on delete cascade,
  employee_id           uuid not null references public.employees(id) on delete restrict,
  -- Datos del empleado al momento de liquidar (el archivo plano usa estos)
  employee_name         text not null,
  doc_type              public.id_doc_type not null,
  doc_number            text not null,
  email                 text,
  salary                numeric(14,2) not null,
  integral_salary       boolean not null,
  arl_class             smallint not null,
  bank_id               uuid references public.banks(id),
  account_type          public.bank_account_type,
  account_number        text,
  -- Novedades
  days                  numeric(5,2) not null,
  hours                 jsonb not null default '{}',
  commissions           numeric(14,2) not null default 0,
  salary_bonus          numeric(14,2) not null default 0,
  non_salary_pay        numeric(14,2) not null default 0,
  other_deductions      numeric(14,2) not null default 0,
  withholding_override  numeric(14,2),
  -- Resultados
  basic_pay             numeric(14,2) not null default 0,
  transport_aid         numeric(14,2) not null default 0,
  overtime_pay          numeric(14,2) not null default 0,
  overtime_detail       jsonb not null default '{}',
  total_earned          numeric(14,2) not null default 0,
  ibc                   numeric(14,2) not null default 0,
  health_employee       numeric(14,2) not null default 0,
  pension_employee      numeric(14,2) not null default 0,
  fsp                   numeric(14,2) not null default 0,
  withholding           numeric(14,2) not null default 0,
  total_deductions      numeric(14,2) not null default 0,
  net_pay               numeric(14,2) not null default 0,
  health_employer       numeric(14,2) not null default 0,
  pension_employer      numeric(14,2) not null default 0,
  arl                   numeric(14,2) not null default 0,
  ccf                   numeric(14,2) not null default 0,
  icbf                  numeric(14,2) not null default 0,
  sena                  numeric(14,2) not null default 0,
  employer_total        numeric(14,2) not null default 0,
  severance             numeric(14,2) not null default 0,
  severance_interest    numeric(14,2) not null default 0,
  service_bonus         numeric(14,2) not null default 0,
  vacation              numeric(14,2) not null default 0,
  provisions_total      numeric(14,2) not null default 0,
  total_cost            numeric(14,2) not null default 0,
  warnings              text[] not null default '{}',
  unique (run_id, employee_id)
);

alter table public.payroll_runs enable row level security;
alter table public.payroll_items enable row level security;
create policy "miembros ven liquidaciones" on public.payroll_runs
  for select using (public.is_member(company_id));
create policy "miembros ven líneas de nómina" on public.payroll_items
  for select using (public.is_member(company_id));
revoke insert, update, delete on public.payroll_runs from anon, authenticated;
revoke insert, update, delete on public.payroll_items from anon, authenticated;

-- 6) Guardar (crear o reemplazar) una liquidación en borrador, en una sola transacción
create or replace function public.save_payroll_run(
  p_company_id   uuid,
  p_run_id       uuid,
  p_period_start date,
  p_period_end   date,
  p_payment_date date,
  p_periodicity  public.payroll_periodicity,
  p_exonerated   boolean,
  p_items        jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run uuid := p_run_id;
  st    public.payroll_status;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.is_member(p_company_id, 'accountant') then
    raise exception 'No tienes permiso para liquidar nómina en esta empresa';
  end if;
  if p_period_end < p_period_start or p_period_end - p_period_start > 31 then
    raise exception 'El periodo no es válido';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La liquidación necesita al menos un empleado';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(p_items) as x(employee_id uuid)
      left join public.employees e on e.id = x.employee_id and e.company_id = p_company_id
     where e.id is null
  ) then
    raise exception 'Hay empleados que no pertenecen a esta empresa';
  end if;

  if v_run is null then
    insert into public.payroll_runs
      (company_id, period_start, period_end, payment_date, periodicity, exonerated, created_by)
    values
      (p_company_id, p_period_start, p_period_end, p_payment_date, p_periodicity, p_exonerated, auth.uid())
    returning id into v_run;
  else
    select status into st from public.payroll_runs
     where id = v_run and company_id = p_company_id for update;
    if not found then
      raise exception 'La liquidación no existe';
    end if;
    if st <> 'draft' then
      raise exception 'Solo se puede editar una liquidación en borrador';
    end if;
    update public.payroll_runs
       set period_start = p_period_start, period_end = p_period_end, payment_date = p_payment_date,
           periodicity = p_periodicity, exonerated = p_exonerated
     where id = v_run;
    delete from public.payroll_items where run_id = v_run;
  end if;

  insert into public.payroll_items (
    run_id, company_id, employee_id, employee_name, doc_type, doc_number, email, salary,
    integral_salary, arl_class, bank_id, account_type, account_number,
    days, hours, commissions, salary_bonus, non_salary_pay, other_deductions, withholding_override,
    basic_pay, transport_aid, overtime_pay, overtime_detail, total_earned, ibc, health_employee,
    pension_employee, fsp, withholding, total_deductions, net_pay, health_employer, pension_employer,
    arl, ccf, icbf, sena, employer_total, severance, severance_interest, service_bonus, vacation,
    provisions_total, total_cost, warnings
  )
  select
    v_run, p_company_id, e.id, e.first_name || ' ' || e.last_name, e.doc_type, e.doc_number, e.email,
    e.salary, e.integral_salary, e.arl_class, e.bank_id, e.account_type, e.account_number,
    x.days, coalesce(x.hours, '{}'), x.commissions, x.salary_bonus, x.non_salary_pay,
    x.other_deductions, x.withholding_override,
    x.basic_pay, x.transport_aid, x.overtime_pay, coalesce(x.overtime_detail, '{}'), x.total_earned,
    x.ibc, x.health_employee, x.pension_employee, x.fsp, x.withholding, x.total_deductions, x.net_pay,
    x.health_employer, x.pension_employer, x.arl, x.ccf, x.icbf, x.sena, x.employer_total,
    x.severance, x.severance_interest, x.service_bonus, x.vacation, x.provisions_total, x.total_cost,
    coalesce(x.warnings, '{}')
  from jsonb_to_recordset(p_items) as x(
    employee_id uuid, days numeric, hours jsonb, commissions numeric, salary_bonus numeric,
    non_salary_pay numeric, other_deductions numeric, withholding_override numeric,
    basic_pay numeric, transport_aid numeric, overtime_pay numeric, overtime_detail jsonb,
    total_earned numeric, ibc numeric, health_employee numeric, pension_employee numeric, fsp numeric,
    withholding numeric, total_deductions numeric, net_pay numeric, health_employer numeric,
    pension_employer numeric, arl numeric, ccf numeric, icbf numeric, sena numeric,
    employer_total numeric, severance numeric, severance_interest numeric, service_bonus numeric,
    vacation numeric, provisions_total numeric, total_cost numeric, warnings text[]
  )
  join public.employees e on e.id = x.employee_id;

  update public.payroll_runs r
     set employees_count  = t.n,
         total_earned     = t.earned,
         total_deductions = t.deductions,
         total_net        = t.net,
         total_employer   = t.employer,
         total_provisions = t.provisions,
         total_cost       = t.cost
    from (
      select count(*) n, sum(total_earned) earned, sum(total_deductions) deductions, sum(net_pay) net,
             sum(employer_total) employer, sum(provisions_total) provisions, sum(total_cost) cost
        from public.payroll_items where run_id = v_run
    ) t
   where r.id = v_run;

  return v_run;
end;
$$;

-- 7) Eliminar una liquidación en borrador
create or replace function public.delete_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  run public.payroll_runs%rowtype;
begin
  select * into run from public.payroll_runs where id = p_run_id for update;
  if not found then
    raise exception 'La liquidación no existe';
  end if;
  if auth.uid() is null or not public.is_member(run.company_id, 'accountant') then
    raise exception 'No tienes permiso para eliminar liquidaciones en esta empresa';
  end if;
  if run.status <> 'draft' then
    raise exception 'Solo se eliminan liquidaciones en borrador; una contabilizada se anula';
  end if;
  delete from public.payroll_runs where id = p_run_id;
end;
$$;

-- Agrega una línea al asiento si el valor es mayor que cero. Uso interno.
create or replace function public.payroll_entry_line(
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
  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit)
  values (p_entry_id, p_company_id,
          public.ensure_account(p_company_id, p_code, p_name, p_nature),
          coalesce(p_debit, 0), coalesce(p_credit, 0));
end;
$$;

revoke all on function public.payroll_entry_line(uuid, uuid, text, text, public.account_nature, numeric, numeric) from public;

-- 8) Contabilizar: un asiento con gastos de personal, aportes, provisiones y lo que se debe a cada quien
create or replace function public.post_payroll_run(p_run_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  run      public.payroll_runs%rowtype;
  t        record;
  entry_id uuid;
  c        uuid;
begin
  select * into run from public.payroll_runs where id = p_run_id for update;
  if not found then
    raise exception 'La liquidación no existe';
  end if;
  if auth.uid() is null or not public.is_member(run.company_id, 'accountant') then
    raise exception 'No tienes permiso para contabilizar nómina en esta empresa';
  end if;
  if run.status <> 'draft' then
    raise exception 'Esta liquidación ya fue contabilizada';
  end if;
  if exists (select 1 from public.payroll_items where run_id = p_run_id and net_pay < 0) then
    raise exception 'Hay empleados con neto negativo: revisa sus descuentos';
  end if;

  select
    count(*) as n,
    coalesce(sum(basic_pay) filter (where integral_salary), 0)      as integral_pay,
    coalesce(sum(basic_pay) filter (where not integral_salary), 0)  as basic_pay,
    coalesce(sum(overtime_pay), 0)        as overtime,
    coalesce(sum(commissions), 0)         as commissions,
    coalesce(sum(transport_aid), 0)       as aid,
    coalesce(sum(salary_bonus), 0)        as bonus,
    coalesce(sum(non_salary_pay), 0)      as non_salary,
    coalesce(sum(severance), 0)           as severance,
    coalesce(sum(severance_interest), 0)  as severance_interest,
    coalesce(sum(service_bonus), 0)       as service_bonus,
    coalesce(sum(vacation), 0)            as vacation,
    coalesce(sum(arl), 0)                 as arl,
    coalesce(sum(health_employer), 0)     as health_er,
    coalesce(sum(pension_employer), 0)    as pension_er,
    coalesce(sum(ccf), 0)                 as ccf,
    coalesce(sum(icbf), 0)                as icbf,
    coalesce(sum(sena), 0)                as sena,
    coalesce(sum(net_pay), 0)             as net,
    coalesce(sum(health_employee), 0)     as health_ee,
    coalesce(sum(pension_employee + fsp), 0) as pension_ee,
    coalesce(sum(withholding), 0)         as withholding,
    coalesce(sum(other_deductions), 0)    as other_deductions,
    coalesce(sum(total_earned), 0)        as earned,
    coalesce(sum(total_deductions), 0)    as deductions,
    coalesce(sum(employer_total), 0)      as employer,
    coalesce(sum(provisions_total), 0)    as provisions,
    coalesce(sum(total_cost), 0)          as cost
    into t
    from public.payroll_items where run_id = p_run_id;

  if t.n = 0 then
    raise exception 'La liquidación no tiene empleados';
  end if;

  c := run.company_id;
  -- Cuentas mayores de nómina (para empresas creadas antes de este módulo)
  perform public.ensure_account(c, '5105', 'Gastos de personal', 'debit');
  perform public.ensure_account(c, '2505', 'Salarios por pagar', 'credit');
  perform public.ensure_account(c, '2365', 'Retención en la fuente', 'credit');
  perform public.ensure_account(c, '2370', 'Retenciones y aportes de nómina', 'credit');
  perform public.ensure_account(c, '2380', 'Acreedores varios', 'credit');
  perform public.ensure_account(c, '2610', 'Para obligaciones laborales', 'credit');

  insert into public.journal_entries (company_id, entry_date, description, status, created_by)
  values (c, run.period_end,
          'Nómina del ' || to_char(run.period_start, 'DD/MM/YYYY') || ' al ' || to_char(run.period_end, 'DD/MM/YYYY'),
          'draft', auth.uid())
  returning id into entry_id;

  -- Gastos (débitos)
  perform public.payroll_entry_line(entry_id, c, '510503', 'Salario integral', 'debit', t.integral_pay, 0);
  perform public.payroll_entry_line(entry_id, c, '510506', 'Sueldos', 'debit', t.basic_pay, 0);
  perform public.payroll_entry_line(entry_id, c, '510515', 'Horas extras y recargos', 'debit', t.overtime, 0);
  perform public.payroll_entry_line(entry_id, c, '510518', 'Comisiones', 'debit', t.commissions, 0);
  perform public.payroll_entry_line(entry_id, c, '510527', 'Auxilio de transporte', 'debit', t.aid, 0);
  perform public.payroll_entry_line(entry_id, c, '510530', 'Cesantías', 'debit', t.severance, 0);
  perform public.payroll_entry_line(entry_id, c, '510533', 'Intereses sobre cesantías', 'debit', t.severance_interest, 0);
  perform public.payroll_entry_line(entry_id, c, '510536', 'Prima de servicios', 'debit', t.service_bonus, 0);
  perform public.payroll_entry_line(entry_id, c, '510539', 'Vacaciones', 'debit', t.vacation, 0);
  perform public.payroll_entry_line(entry_id, c, '510545', 'Auxilios (pagos no salariales)', 'debit', t.non_salary, 0);
  perform public.payroll_entry_line(entry_id, c, '510548', 'Bonificaciones', 'debit', t.bonus, 0);
  perform public.payroll_entry_line(entry_id, c, '510568', 'Aportes a riesgos laborales (ARL)', 'debit', t.arl, 0);
  perform public.payroll_entry_line(entry_id, c, '510569', 'Aportes a salud (EPS)', 'debit', t.health_er, 0);
  perform public.payroll_entry_line(entry_id, c, '510570', 'Aportes a fondos de pensiones', 'debit', t.pension_er, 0);
  perform public.payroll_entry_line(entry_id, c, '510572', 'Aportes cajas de compensación familiar', 'debit', t.ccf, 0);
  perform public.payroll_entry_line(entry_id, c, '510575', 'Aportes ICBF', 'debit', t.icbf, 0);
  perform public.payroll_entry_line(entry_id, c, '510578', 'SENA', 'debit', t.sena, 0);

  -- Lo que se debe (créditos)
  perform public.payroll_entry_line(entry_id, c, '2505', 'Salarios por pagar', 'credit', 0, t.net);
  perform public.payroll_entry_line(entry_id, c, '236505', 'Retención en la fuente: salarios y pagos laborales', 'credit', 0, t.withholding);
  perform public.payroll_entry_line(entry_id, c, '237005', 'Aportes a salud (EPS)', 'credit', 0, t.health_ee + t.health_er);
  perform public.payroll_entry_line(entry_id, c, '237006', 'Aportes a riesgos laborales (ARL)', 'credit', 0, t.arl);
  perform public.payroll_entry_line(entry_id, c, '237010', 'Aportes al ICBF, SENA y cajas de compensación', 'credit', 0, t.ccf + t.icbf + t.sena);
  perform public.payroll_entry_line(entry_id, c, '237095', 'Otros descuentos de nómina', 'credit', 0, t.other_deductions);
  perform public.payroll_entry_line(entry_id, c, '238030', 'Fondos de cesantías y/o pensiones', 'credit', 0, t.pension_ee + t.pension_er);
  perform public.payroll_entry_line(entry_id, c, '261005', 'Provisión de cesantías', 'credit', 0, t.severance);
  perform public.payroll_entry_line(entry_id, c, '261010', 'Provisión de intereses sobre cesantías', 'credit', 0, t.severance_interest);
  perform public.payroll_entry_line(entry_id, c, '261015', 'Provisión de vacaciones', 'credit', 0, t.vacation);
  perform public.payroll_entry_line(entry_id, c, '261020', 'Provisión de prima de servicios', 'credit', 0, t.service_bonus);

  -- El trigger de partida doble valida que débitos y créditos cuadren
  update public.journal_entries set status = 'posted' where id = entry_id;

  update public.payroll_runs
     set status = 'posted', journal_entry_id = entry_id, employees_count = t.n,
         total_earned = t.earned, total_deductions = t.deductions, total_net = t.net,
         total_employer = t.employer, total_provisions = t.provisions, total_cost = t.cost
   where id = p_run_id;

  return entry_id;
end;
$$;

-- 9) Registrar el pago del neto desde una cuenta de tesorería
create or replace function public.pay_payroll_run(p_run_id uuid, p_treasury_id uuid, p_date date)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  run      public.payroll_runs%rowtype;
  tr       public.treasury_accounts%rowtype;
  entry_id uuid;
  payable  uuid;
begin
  select * into run from public.payroll_runs where id = p_run_id for update;
  if not found then
    raise exception 'La liquidación no existe';
  end if;
  if auth.uid() is null or not public.is_member(run.company_id, 'accountant') then
    raise exception 'No tienes permiso para registrar pagos en esta empresa';
  end if;
  if run.status <> 'posted' then
    raise exception 'Primero contabiliza la liquidación';
  end if;
  if p_date is null then
    raise exception 'Indica la fecha del pago';
  end if;
  select * into tr from public.treasury_accounts
   where id = p_treasury_id and company_id = run.company_id and is_active;
  if not found then
    raise exception 'La cuenta de pago no es válida';
  end if;
  if run.total_net <= 0 then
    raise exception 'No hay neto por pagar';
  end if;

  payable := public.ensure_account(run.company_id, '2505', 'Salarios por pagar', 'credit');

  insert into public.journal_entries
    (company_id, entry_date, description, status, created_by, treasury_account_id)
  values
    (run.company_id, p_date,
     'Pago de nómina del ' || to_char(run.period_start, 'DD/MM/YYYY') || ' al ' || to_char(run.period_end, 'DD/MM/YYYY'),
     'draft', auth.uid(), tr.id)
  returning id into entry_id;

  insert into public.journal_lines (entry_id, company_id, account_id, debit, credit) values
    (entry_id, run.company_id, payable, run.total_net, 0),
    (entry_id, run.company_id, tr.account_id, 0, run.total_net);

  update public.journal_entries set status = 'posted' where id = entry_id;
  update public.payroll_runs set status = 'paid', payment_entry_id = entry_id where id = p_run_id;
  return entry_id;
end;
$$;

-- 10) Anular: asientos inversos del pago y de la contabilización; el periodo queda libre
create or replace function public.void_payroll_run(p_run_id uuid, p_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  run public.payroll_runs%rowtype;
begin
  select * into run from public.payroll_runs where id = p_run_id for update;
  if not found then
    raise exception 'La liquidación no existe';
  end if;
  if auth.uid() is null or not public.is_member(run.company_id, 'accountant') then
    raise exception 'No tienes permiso para anular nómina en esta empresa';
  end if;
  if run.status not in ('posted', 'paid') then
    raise exception 'Solo se anulan liquidaciones contabilizadas o pagadas';
  end if;

  if run.payment_entry_id is not null then
    perform public.reverse_journal_entry(run.payment_entry_id, p_date, 'Anulación de nómina');
  end if;
  perform public.reverse_journal_entry(run.journal_entry_id, p_date, 'Anulación de nómina');
  update public.payroll_runs set status = 'voided' where id = p_run_id;
end;
$$;

revoke all on function public.save_payroll_run(uuid, uuid, date, date, date, public.payroll_periodicity, boolean, jsonb) from public;
revoke all on function public.delete_payroll_run(uuid) from public;
revoke all on function public.post_payroll_run(uuid) from public;
revoke all on function public.pay_payroll_run(uuid, uuid, date) from public;
revoke all on function public.void_payroll_run(uuid, date) from public;
grant execute on function public.save_payroll_run(uuid, uuid, date, date, date, public.payroll_periodicity, boolean, jsonb) to authenticated;
grant execute on function public.delete_payroll_run(uuid) to authenticated;
grant execute on function public.post_payroll_run(uuid) to authenticated;
grant execute on function public.pay_payroll_run(uuid, uuid, date) to authenticated;
grant execute on function public.void_payroll_run(uuid, date) to authenticated;

-- 11) Panel de inicio: ingresos, gastos y costos por mes (respeta RLS)
create or replace function public.monthly_results(p_company_id uuid, p_months integer default 6)
returns table (month date, income numeric, expenses numeric, costs numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with months as (
    select (date_trunc('month', (now() at time zone 'America/Bogota')::date)
            - make_interval(months => n))::date as month
      from generate_series(0, greatest(p_months, 1) - 1) as n
  ),
  mov as (
    select date_trunc('month', je.entry_date)::date as month, left(a.code, 1) as cls, jl.debit, jl.credit
      from public.journal_lines jl
      join public.journal_entries je on je.id = jl.entry_id
      join public.accounts a on a.id = jl.account_id
     where jl.company_id = p_company_id
       and je.status = 'posted'
       and je.entry_date >= (select min(month) from months)
       and left(a.code, 1) in ('4', '5', '6', '7')
  )
  select m.month,
         coalesce(sum(mov.credit - mov.debit) filter (where mov.cls = '4'), 0),
         coalesce(sum(mov.debit - mov.credit) filter (where mov.cls = '5'), 0),
         coalesce(sum(mov.debit - mov.credit) filter (where mov.cls in ('6', '7')), 0)
    from months m
    left join mov on mov.month = m.month
   group by m.month
   order by m.month;
$$;

grant execute on function public.monthly_results(uuid, integer) to authenticated;
