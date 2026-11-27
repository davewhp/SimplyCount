-- SimplyCount: bitácora.
--
-- Todo lo que se hace en una empresa queda escrito en public.activity_log: quién, cuándo, en qué módulo, qué
-- hizo y sobre qué, con el antes y el después cuando alguien edita. También cada inicio de sesión y cada
-- descarga o impresión, con el código que va dentro del archivo.
--   · Se llena sola: disparadores en las tablas, así que no importa por qué pantalla o función se haga el
--     cambio. Corren al confirmar la transacción (constraint triggers diferidos) y leen cómo quedó el registro:
--     una acción de varios pasos (la factura, sus líneas y sus totales) queda en una sola línea.
--   · Los asientos que nacen de un documento (factura, cobro, nómina…) no se repiten: quedan con su documento.
--   · Nadie la edita ni la borra, ni el dueño. Solo se va si se elimina la empresa completa.
--   · La ven el dueño y el contador (todo); consulta no la ve.
--   · Lo que hace el sistema sin una persona (cargar la demo, tareas programadas) no se registra.
--   · Se guarda siempre.

set search_path = public, extensions;

-- 1. La tabla -----------------------------------------------------------------------------------------------

create table public.activity_log (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies (id) on delete cascade,
  created_at  timestamptz not null default now(),
  actor_id    uuid,
  actor_name  text,
  actor_email text,
  actor_role  text,
  module      text not null,
  action      text not null,
  entity      text,
  entity_id   text,
  label       text not null,
  detail      text,
  changes     jsonb,
  code        text,
  meta        jsonb,
  constraint activity_log_module_check check (module in (
    'acceso', 'ventas', 'compras', 'inventario', 'productos', 'tesoreria', 'nomina', 'terceros', 'contabilidad',
    'conciliacion', 'impuestos', 'cierre', 'informes', 'rentabilidad', 'empresa', 'usuarios', 'facturacion', 'renta')),
  constraint activity_log_action_check check (action in (
    'crear', 'editar', 'borrar', 'contabilizar', 'anular', 'pagar', 'cobrar', 'castigar', 'reversar', 'calcular',
    'ajustar', 'conciliar', 'cerrar', 'reabrir', 'configurar', 'invitar', 'cancelar', 'unirse', 'permisos', 'quitar',
    'salir', 'entrar', 'descargar', 'imprimir')),
  constraint activity_log_code_check check (code is null or code ~ '^[DP]-[0-9A-F]{6}$'),
  constraint activity_log_changes_check check (changes is null or jsonb_typeof(changes) = 'array'),
  constraint activity_log_meta_check check (meta is null or jsonb_typeof(meta) = 'object')
);

comment on table public.activity_log is 'Bitácora: cada acción, inicio de sesión y descarga de la empresa. Solo de lectura.';

create unique index activity_log_code on public.activity_log (code) where code is not null;
create index activity_log_company_time on public.activity_log (company_id, created_at desc, id desc);
create index activity_log_company_actor on public.activity_log (company_id, actor_id, created_at desc);
create index activity_log_entity on public.activity_log (company_id, entity, entity_id);

-- 2. Solo de lectura ----------------------------------------------------------------------------------------

create or replace function private.bitacora_guardia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Solo se va cuando se elimina la empresa completa (borrado en cascada)
  if tg_op = 'DELETE' and not exists (select 1 from public.companies c where c.id = old.company_id) then
    return old;
  end if;
  raise exception 'La bitácora es solo de lectura: no se puede cambiar ni borrar';
end;
$$;

create trigger activity_log_guardia
  before update or delete on public.activity_log
  for each row execute function private.bitacora_guardia();

create or replace function private.bitacora_no_vaciar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'La bitácora es solo de lectura: no se puede vaciar';
end;
$$;

create trigger activity_log_no_vaciar
  before truncate on public.activity_log
  for each statement execute function private.bitacora_no_vaciar();

alter table public.activity_log enable row level security;

create policy "dueño y contador ven la bitácora" on public.activity_log
  for select to authenticated
  using (public.is_member(company_id, 'accountant'));

revoke all on public.activity_log from public, anon, authenticated, service_role;
grant select on public.activity_log to authenticated;

-- 3. Formatos para leerla -----------------------------------------------------------------------------------

create or replace function private.bitacora_plata(p numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  -- «$ 1.250.000» (en pantalla el signo y la cifra se mantienen juntos)
  select case
    when p is null then null
    when p = trunc(p) then (case when p < 0 then '-' else '' end) || '$ ' || replace(to_char(abs(p), 'FM999,999,999,999,990'), ',', '.')
    else (case when p < 0 then '-' else '' end) || '$ ' || translate(to_char(abs(p), 'FM999,999,999,999,990.00'), ',.', '.,')
  end
$$;

create or replace function private.bitacora_fecha(p date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p is null then null else
    extract(day from p)::int || ' ' ||
    (array['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'])[extract(month from p)::int] || ' ' ||
    extract(year from p)::int
  end
$$;

create or replace function private.bitacora_mes(p date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p is null then null else
    (array['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre',
           'diciembre'])[extract(month from p)::int] || ' ' || extract(year from p)::int
  end
$$;

create or replace function private.bitacora_documento(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p
    when 'NIT' then 'NIT'
    when 'CC' then 'Cédula de ciudadanía'
    when 'CE' then 'Cédula de extranjería'
    when 'PA' then 'Pasaporte'
    when 'PPT' then 'Permiso por protección temporal'
    when 'PEP' then 'Permiso especial de permanencia'
    when 'TI' then 'Tarjeta de identidad'
    when 'NIT_EXT' then 'NIT de otro país'
    else p
  end
$$;

create or replace function private.bitacora_rol(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p when 'owner' then 'Dueño' when 'accountant' then 'Contador' when 'viewer' then 'Consulta' else p end
$$;

create or replace function private.bitacora_modulos(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p is null or jsonb_typeof(p) <> 'array' then 'Todos' else
    coalesce(nullif(array_to_string(array(
      select case m
        when 'ventas' then 'Ventas y cobros'
        when 'compras' then 'Compras y gastos'
        when 'inventario' then 'Inventario'
        when 'tesoreria' then 'Tesorería'
        when 'nomina' then 'Nómina'
        when 'rentabilidad' then 'Rentabilidad'
        when 'impuestos' then 'Impuestos y vencimientos'
        when 'fe' then 'Facturación electrónica'
        when 'contabilidad' then 'Contabilidad'
        when 'conciliacion' then 'Conciliación bancaria'
        else m
      end
      from jsonb_array_elements_text(p) as m), ', '), ''), 'Ninguno')
  end
$$;

create or replace function private.bitacora_periodo_nomina(p_desde date, p_hasta date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_desde = date_trunc('month', p_desde)::date
     and p_hasta = (date_trunc('month', p_desde) + interval '1 month - 1 day')::date
      then 'Nómina de ' || private.bitacora_mes(p_desde)
    else 'Nómina del ' || private.bitacora_fecha(p_desde) || ' al ' || private.bitacora_fecha(p_hasta)
  end
$$;

-- "Chrome en Windows": lo justo para reconocer desde dónde entró
create or replace function private.bitacora_navegador(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p, '') = '' then null else
    concat_ws(' en ',
      case
        when p ~ 'Edg/' then 'Edge'
        when p ~ 'OPR/|Opera' then 'Opera'
        when p ~ 'SamsungBrowser' then 'Samsung Internet'
        when p ~ 'Firefox/|FxiOS' then 'Firefox'
        when p ~ 'Chrome/|CriOS' then 'Chrome'
        when p ~ 'Safari/' then 'Safari'
      end,
      case
        when p ~ 'iPhone' then 'iPhone'
        when p ~ 'iPad' then 'iPad'
        when p ~ 'Android' then 'Android'
        when p ~ 'Windows' then 'Windows'
        when p ~ 'Mac OS X|Macintosh' then 'Mac'
        when p ~ 'CrOS' then 'Chromebook'
        when p ~ 'Linux' then 'Linux'
      end)
  end
$$;

create or replace function private.bitacora_tercero(p uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.name from public.terceros t where t.id = p
$$;

create or replace function private.bitacora_tesoreria(p uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.name from public.treasury_accounts a where a.id = p
$$;

-- Un valor tal como se lee en pantalla
create or replace function private.bitacora_valor(p jsonb, p_tipo text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if p_tipo = 'modulos' then
    return private.bitacora_modulos(case when jsonb_typeof(p) = 'array' then p end);
  end if;
  if p is null or jsonb_typeof(p) = 'null' then
    return '(vacío)';
  end if;
  if p_tipo = 'lista' then
    return coalesce(nullif(array_to_string(array(select jsonb_array_elements_text(p)), ', '), ''), '(vacío)');
  end if;
  v := p #>> '{}';
  if btrim(v) = '' then
    return '(vacío)';
  end if;
  return case p_tipo
    when 'plata' then private.bitacora_plata(v::numeric)
    when 'numero' then case when v::numeric = trunc(v::numeric) then trunc(v::numeric)::text
                            else replace(rtrim(v::numeric::text, '0'), '.', ',') end
    when 'fecha' then private.bitacora_fecha(v::date)
    when 'sino' then case when v::boolean then 'Sí' else 'No' end
    when 'tercero' then coalesce(private.bitacora_tercero(v::uuid), '(otro)')
    when 'banco' then coalesce((select b.name from public.banks b where b.id = v::uuid), '(otro)')
    when 'tesoreria' then coalesce(private.bitacora_tesoreria(v::uuid), '(otra)')
    when 'documento' then private.bitacora_documento(v)
    when 'cuenta' then '•••• ' || right(v, 4)
    when 'iva' then case v when '19' then 'IVA 19 %' when '5' then 'IVA 5 %' when 'exento' then 'Exento'
                           when 'excluido' then 'Excluido' else v end
    when 'forma' then case v when 'credito' then 'Crédito' when 'contado' then 'Contado' else v end
    when 'cuenta_ingreso' then coalesce(public.income_account_name(v) || ' ' || v, v)
    when 'cuenta_pagar' then case v when '220505' then 'Proveedores nacionales 220505'
                                    when '233595' then 'Otros costos y gastos por pagar 233595' else v end
    when 'persona' then case v when 'juridica' then 'Jurídica' when 'natural' then 'Natural' else v end
    when 'tipo_producto' then case v when 'producto' then 'Producto' when 'servicio' then 'Servicio' else v end
    when 'retencion' then case v when 'compras' then 'Compras' when 'servicios' then 'Servicios'
                                 when 'honorarios' then 'Honorarios' when 'ninguna' then 'Ninguna' else v end
    when 'periodicidad' then case v when 'mensual' then 'Mensual' when 'quincenal' then 'Quincenal' else v end
    when 'tipo_cuenta' then case v when 'ahorros' then 'Ahorros' when 'corriente' then 'Corriente' else v end
    when 'mayuscula' then upper(left(v, 1)) || substr(v, 2)
    else left(v, 300)
  end;
exception when others then
  return left(coalesce(p #>> '{}', ''), 300);
end;
$$;

-- Qué cambió: [{campo, antes, despues}] con los valores como se leen en pantalla. Una cifra que cambia igual que
-- otra ya anotada (el total y el neto cuando no hay retenciones) no se repite.
create or replace function private.bitacora_cambios(p_antes jsonb, p_despues jsonb, p_campos text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c     text[];
  a     text;
  b     text;
  plata text[] := '{}';
  res   jsonb := '[]'::jsonb;
begin
  if p_antes is null or p_despues is null then
    return res;
  end if;
  foreach c slice 1 in array p_campos loop
    if (p_antes -> c[1]) is distinct from (p_despues -> c[1]) then
      a := private.bitacora_valor(p_antes -> c[1], c[3]);
      b := private.bitacora_valor(p_despues -> c[1], c[3]);
      if a is distinct from b then
        if c[3] = 'plata' then
          if (a || '→' || b) = any (plata) then
            continue;
          end if;
          plata := plata || (a || '→' || b);
        end if;
        res := res || jsonb_build_array(jsonb_build_object('campo', c[2], 'antes', a, 'despues', b));
      end if;
    end if;
  end loop;
  return res;
end;
$$;

-- 4. Escribir una línea -------------------------------------------------------------------------------------

create or replace function private.bitacora(
  p_company   uuid,
  p_module    text,
  p_action    text,
  p_entity    text,
  p_entity_id text,
  p_label     text,
  p_detail    text default null,
  p_changes   jsonb default null,
  p_code      text default null,
  p_meta      jsonb default null,
  p_actor     uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_name  text;
  v_email text;
  v_role  text;
  v_id    bigint;
begin
  if v_actor is null or p_company is null then
    return null;
  end if;
  select nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), ''), u.email::text
    into v_name, v_email
    from auth.users u
   where u.id = v_actor;
  select m.role::text into v_role from public.memberships m where m.company_id = p_company and m.user_id = v_actor;
  insert into public.activity_log
    (company_id, actor_id, actor_name, actor_email, actor_role, module, action, entity, entity_id, label, detail, changes, code, meta)
  values
    (p_company, v_actor, left(v_name, 120), v_email, v_role, p_module, p_action, p_entity, p_entity_id,
     left(coalesce(nullif(btrim(p_label), ''), '—'), 300), left(nullif(btrim(p_detail), ''), 1000),
     case when p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then null else p_changes end,
     p_code, p_meta)
  returning id into v_id;
  return v_id;
end;
$$;

-- Sin persona detrás, o mientras se crea la empresa (su plan de cuentas, su dueño…), no se escribe línea por línea.
-- La carga de los datos de demostración se hace como el usuario de la demo, pero no va a la bitácora: el script
-- la apaga en su transacción con set_config('sc.bitacora', 'off', true). Desde la app no se puede apagar.
create or replace function private.bitacora_apagada()
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is null or coalesce(current_setting('sc.bitacora', true), '') = 'off'
$$;

create or replace function private.bitacora_omitir(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.bitacora_apagada()
      or p_company is null
      or not exists (select 1 from public.companies c where c.id = p_company)
      or exists (select 1 from public.companies c where c.id = p_company and c.created_at = now())
$$;

-- ¿El asiento es de un documento? Entonces ya queda en la bitácora con su documento.
create or replace function private.bitacora_asiento_de_documento(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.sales_invoices x where x.journal_entry_id = p_id or x.cost_entry_id = p_id)
      or exists (select 1 from public.purchase_invoices x where x.journal_entry_id = p_id)
      or exists (select 1 from public.receipts x where x.journal_entry_id = p_id)
      or exists (select 1 from public.supplier_payments x where x.journal_entry_id = p_id)
      or exists (select 1 from public.payroll_runs x where x.journal_entry_id = p_id or x.payment_entry_id = p_id)
      or exists (select 1 from public.inventory_adjustments x where x.journal_entry_id = p_id)
      or exists (select 1 from public.inventory_movements x where x.journal_entry_id = p_id)
      or exists (select 1 from public.receivable_writeoffs x where x.journal_entry_id = p_id or x.reversal_entry_id = p_id)
      or exists (select 1 from public.impairment_runs x where x.journal_entry_id = p_id)
      or exists (select 1 from public.tax_payments x where x.journal_entry_id = p_id)
$$;

-- 5. Qué pasó con cada registro -----------------------------------------------------------------------------
-- p_antes: cómo estaba antes de la transacción (null si es nuevo). p_ahora: cómo quedó (null si se borró).

create or replace function private.bitacora_evento(
  p_tabla   text,
  p_entidad text,
  p_empresa uuid,
  p_id      text,
  p_op      text,
  p_antes   jsonb,
  p_ahora   jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       jsonb := coalesce(p_ahora, p_antes);
  e_antes text := p_antes ->> 'status';
  e_ahora text := p_ahora ->> 'status';
  v_mod   text;
  v_acc   text;
  v_label text;
  v_det   text;
  v_camb  jsonb;
  v_actor uuid;
  v_txt   text;
  v_total numeric;
begin
  case p_tabla

  when 'sales_invoices' then
    v_mod := 'ventas';
    v_label := r ->> 'number';
    v_det := concat_ws(' · ', private.bitacora_tercero((r ->> 'tercero_id')::uuid), private.bitacora_plata((r ->> 'total')::numeric));
    if p_op = 'INSERT' then
      v_acc := 'crear';
      v_det := concat_ws(' · ', v_det, case when (r ->> 'is_opening')::boolean then 'saldo inicial' end,
                         case r ->> 'status' when 'draft' then 'borrador' when 'posted' then 'contabilizada' end);
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
      v_det := concat_ws(' · ', v_det, 'borrador');
    elsif e_antes = 'draft' and e_ahora = 'posted' then
      v_acc := 'contabilizar';
    elsif e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    elsif e_antes is distinct from e_ahora then
      return;  -- el castigo y su reverso los registra el castigo
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['number', 'Número', 'texto'], ['tercero_id', 'Cliente', 'tercero'], ['issue_date', 'Fecha', 'fecha'],
        ['due_date', 'Vence', 'fecha'], ['payment_form', 'Forma de pago', 'forma'], ['notes', 'Notas', 'texto'],
        ['subtotal', 'Subtotal', 'plata'], ['discount', 'Descuento', 'plata'], ['vat', 'IVA', 'plata'],
        ['total', 'Total', 'plata'], ['ret_goods', 'Retención por compras', 'plata'],
        ['ret_services', 'Retención por servicios', 'plata'], ['ret_fees', 'Retención por honorarios', 'plata'],
        ['ret_vat', 'Retención de IVA', 'plata'], ['ret_ica', 'Retención de ICA', 'plata'],
        ['net_total', 'Neto a cobrar', 'plata']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'purchase_invoices' then
    v_mod := 'compras';
    v_label := 'FC-' || lpad(r ->> 'number', 4, '0');
    v_det := concat_ws(' · ', private.bitacora_tercero((r ->> 'tercero_id')::uuid),
                       'factura del proveedor ' || (r ->> 'supplier_number'), private.bitacora_plata((r ->> 'total')::numeric));
    if p_op = 'INSERT' then
      v_acc := 'crear';
      v_det := concat_ws(' · ', v_det, case when (r ->> 'is_opening')::boolean then 'saldo inicial' end,
                         case r ->> 'status' when 'draft' then 'borrador' when 'posted' then 'contabilizada' end);
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
      v_det := concat_ws(' · ', v_det, 'borrador');
    elsif e_antes = 'draft' and e_ahora = 'posted' then
      v_acc := 'contabilizar';
    elsif e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    elsif e_antes is distinct from e_ahora then
      return;
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['supplier_number', 'Factura del proveedor', 'texto'], ['tercero_id', 'Proveedor', 'tercero'],
        ['issue_date', 'Fecha', 'fecha'], ['due_date', 'Vence', 'fecha'], ['payment_form', 'Forma de pago', 'forma'],
        ['subtotal', 'Subtotal', 'plata'], ['discount', 'Descuento', 'plata'], ['base', 'Valor antes de IVA', 'plata'],
        ['vat', 'IVA', 'plata'], ['vat_deductible', 'IVA descontable', 'sino'], ['total', 'Total', 'plata'],
        ['ret_goods', 'Retención por compras', 'plata'], ['ret_services', 'Retención por servicios', 'plata'],
        ['ret_fees', 'Retención por honorarios', 'plata'], ['ret_rent', 'Retención por arriendos', 'plata'],
        ['ret_vat', 'Retención de IVA', 'plata'], ['ret_ica', 'Retención de ICA', 'plata'],
        ['net_total', 'Neto a pagar', 'plata'], ['payable_account', 'Cuenta por pagar', 'cuenta_pagar'],
        ['notes', 'Notas', 'texto']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'receipts' then
    v_mod := 'ventas';
    v_label := 'RC-' || lpad(r ->> 'number', 4, '0');
    v_det := concat_ws(' · ', private.bitacora_tercero((r ->> 'tercero_id')::uuid), private.bitacora_plata((r ->> 'amount')::numeric),
                       private.bitacora_tesoreria((r ->> 'treasury_account_id')::uuid));
    if p_op = 'INSERT' then
      v_acc := 'cobrar';
    elsif p_op = 'UPDATE' and e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    else
      return;
    end if;

  when 'supplier_payments' then
    v_mod := 'compras';
    v_label := 'CE-' || lpad(r ->> 'number', 4, '0');
    v_det := concat_ws(' · ', private.bitacora_tercero((r ->> 'tercero_id')::uuid), private.bitacora_plata((r ->> 'amount')::numeric),
                       private.bitacora_tesoreria((r ->> 'treasury_account_id')::uuid));
    if p_op = 'INSERT' then
      v_acc := 'pagar';
    elsif p_op = 'UPDATE' and e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    else
      return;
    end if;

  when 'tax_payments' then
    v_mod := 'impuestos';
    v_label := case r ->> 'tax' when 'iva' then 'IVA' when 'retencion' then 'Retención en la fuente' when 'ica' then 'ICA'
                 else r ->> 'tax' end
               || ' del ' || private.bitacora_fecha((r ->> 'period_start')::date) || ' al ' || private.bitacora_fecha((r ->> 'period_end')::date);
    v_det := concat_ws(' · ', private.bitacora_plata((r ->> 'amount')::numeric), private.bitacora_tesoreria((r ->> 'treasury_account_id')::uuid),
                       'referencia ' || nullif(btrim(r ->> 'reference'), ''));
    if p_op = 'INSERT' then
      v_acc := 'pagar';
    elsif p_op = 'UPDATE' and e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    else
      return;
    end if;

  when 'receivable_writeoffs' then
    v_mod := 'ventas';
    select i.number into v_label from public.sales_invoices i where i.id = (r ->> 'invoice_id')::uuid;
    v_label := coalesce(v_label, 'Factura');
    if p_op = 'INSERT' then
      v_acc := 'castigar';
      v_det := concat_ws(' · ', private.bitacora_plata((r ->> 'amount')::numeric), 'motivo: ' || (r ->> 'reason'));
    elsif p_op = 'UPDATE' and e_ahora = 'reversed' and e_antes is distinct from 'reversed' then
      v_acc := 'reversar';
      v_det := 'castigo de ' || private.bitacora_plata((r ->> 'amount')::numeric);
    else
      return;
    end if;

  when 'impairment_runs' then
    if p_op <> 'INSERT' then return; end if;
    v_mod := 'ventas';
    v_acc := 'calcular';
    v_label := 'Deterioro de cartera al ' || private.bitacora_fecha((r ->> 'run_date')::date);
    v_det := concat_ws(' · ', 'requerido ' || private.bitacora_plata((r ->> 'total_required')::numeric),
      case when (r ->> 'increase')::numeric > 0 then 'aumenta ' || private.bitacora_plata((r ->> 'increase')::numeric) end,
      case when (r ->> 'decrease')::numeric > 0 then 'disminuye ' || private.bitacora_plata((r ->> 'decrease')::numeric) end);

  when 'payroll_runs' then
    v_mod := 'nomina';
    v_label := private.bitacora_periodo_nomina((r ->> 'period_start')::date, (r ->> 'period_end')::date);
    v_det := concat_ws(' · ',
      (r ->> 'employees_count') || case when (r ->> 'employees_count') = '1' then ' empleado' else ' empleados' end,
      'neto ' || private.bitacora_plata((r ->> 'total_net')::numeric),
      'costo total ' || private.bitacora_plata((r ->> 'total_cost')::numeric));
    if p_op = 'INSERT' then
      v_acc := 'crear';
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
    elsif e_antes = 'draft' and e_ahora = 'posted' then
      v_acc := 'contabilizar';
    elsif e_ahora = 'paid' and e_antes is distinct from 'paid' then
      v_acc := 'pagar';
    elsif e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    elsif e_antes is distinct from e_ahora then
      return;
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['period_start', 'Desde', 'fecha'], ['period_end', 'Hasta', 'fecha'], ['payment_date', 'Fecha de pago', 'fecha'],
        ['employees_count', 'Empleados', 'numero'], ['total_earned', 'Devengado', 'plata'],
        ['total_deductions', 'Deducciones', 'plata'], ['total_net', 'Neto a pagar', 'plata'],
        ['total_employer', 'Aportes del empleador', 'plata'], ['total_provisions', 'Prestaciones sociales', 'plata'],
        ['total_cost', 'Costo total', 'plata']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'employees' then
    v_mod := 'nomina';
    v_label := concat_ws(' ', r ->> 'first_name', r ->> 'last_name');
    v_det := concat_ws(' · ', private.bitacora_documento(r ->> 'doc_type') || ' ' || (r ->> 'doc_number'), nullif(btrim(r ->> 'position'), ''));
    if p_op = 'INSERT' then
      v_acc := 'crear';
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['first_name', 'Nombres', 'texto'], ['last_name', 'Apellidos', 'texto'], ['doc_type', 'Tipo de documento', 'documento'],
        ['doc_number', 'Número de documento', 'texto'], ['email', 'Correo', 'texto'], ['phone', 'Teléfono', 'texto'],
        ['position', 'Cargo', 'texto'], ['hire_date', 'Fecha de ingreso', 'fecha'], ['termination_date', 'Fecha de retiro', 'fecha'],
        ['contract_type', 'Tipo de contrato', 'mayuscula'], ['salary', 'Salario', 'plata'],
        ['integral_salary', 'Salario integral', 'sino'], ['transport_aid', 'Auxilio de transporte', 'sino'],
        ['arl_class', 'Clase de riesgo ARL', 'numero'], ['eps', 'EPS', 'texto'], ['pension_fund', 'Fondo de pensiones', 'texto'],
        ['severance_fund', 'Fondo de cesantías', 'texto'], ['ccf', 'Caja de compensación', 'texto'], ['bank_id', 'Banco', 'banco'],
        ['account_type', 'Tipo de cuenta', 'tipo_cuenta'], ['account_number', 'Número de cuenta', 'cuenta']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'payroll_settings' then
    if p_op = 'DELETE' then return; end if;
    v_mod := 'nomina';
    v_acc := 'configurar';
    v_label := 'Configuración de nómina';
    v_camb := private.bitacora_cambios(coalesce(p_antes, '{}'::jsonb), p_ahora, array[
      ['periodicity', 'Periodicidad', 'periodicidad'], ['exonerated', 'Exonerada de aportes', 'sino'],
      ['payer_treasury_id', 'Cuenta que paga', 'tesoreria'], ['payer_account_number', 'Cuenta del pagador', 'cuenta'],
      ['payer_account_type', 'Tipo de cuenta del pagador', 'tipo_cuenta'],
      ['nit_with_check_digit', 'NIT con dígito de verificación', 'sino']]);
    if v_camb = '[]'::jsonb then return; end if;

  when 'inventory_adjustments' then
    if p_op <> 'INSERT' then return; end if;
    v_mod := 'inventario';
    v_acc := 'ajustar';
    v_label := 'AJ-' || lpad(r ->> 'number', 4, '0');
    v_det := concat_ws(' · ', r ->> 'reason',
      case when (r ->> 'value_in')::numeric > 0 then 'entra ' || private.bitacora_plata((r ->> 'value_in')::numeric) end,
      case when (r ->> 'value_out')::numeric > 0 then 'sale ' || private.bitacora_plata((r ->> 'value_out')::numeric) end);

  when 'inventory_movements' then
    if p_op <> 'INSERT' or r ->> 'kind' is distinct from 'inicial' then return; end if;
    v_mod := 'inventario';
    v_acc := 'crear';
    select 'Inventario inicial de ' || p.name into v_label from public.products p where p.id = (r ->> 'product_id')::uuid;
    v_det := concat_ws(' · ', private.bitacora_valor(r -> 'quantity', 'numero') || ' unidades',
                       private.bitacora_plata((r ->> 'total_cost')::numeric));

  when 'products' then
    v_mod := 'productos';
    v_label := concat_ws(' ', r ->> 'name', '(' || nullif(btrim(r ->> 'code'), '') || ')');
    v_det := concat_ws(' · ', private.bitacora_valor(r -> 'kind', 'tipo_producto'), private.bitacora_plata((r ->> 'price')::numeric),
                       private.bitacora_valor(r -> 'vat', 'iva'));
    if p_op = 'INSERT' then
      v_acc := 'crear';
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['name', 'Nombre', 'texto'], ['code', 'Código', 'texto'], ['kind', 'Tipo', 'tipo_producto'], ['unit', 'Unidad', 'texto'],
        ['price', 'Precio', 'plata'], ['vat', 'IVA', 'iva'], ['withholding', 'Retención', 'retencion'],
        ['income_account', 'Cuenta de ingreso', 'cuenta_ingreso'], ['is_active', 'Activo', 'sino'],
        ['track_stock', 'Controla inventario', 'sino'], ['min_stock', 'Mínimo en inventario', 'numero']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'terceros' then
    v_mod := 'terceros';
    v_label := r ->> 'name';
    v_det := concat_ws(' · ',
      private.bitacora_documento(r ->> 'doc_type') || ' ' || (r ->> 'doc_number') || coalesce('-' || (r ->> 'check_digit'), ''),
      nullif(concat_ws(' y ', case when (r ->> 'is_customer')::boolean then 'cliente' end,
                              case when (r ->> 'is_supplier')::boolean then 'proveedor' end), ''));
    if p_op = 'INSERT' then
      v_acc := 'crear';
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['name', 'Nombre', 'texto'], ['trade_name', 'Nombre comercial', 'texto'], ['person_kind', 'Tipo de persona', 'persona'],
        ['doc_type', 'Tipo de documento', 'documento'], ['doc_number', 'Número de documento', 'texto'],
        ['check_digit', 'Dígito de verificación', 'numero'], ['is_customer', 'Es cliente', 'sino'],
        ['is_supplier', 'Es proveedor', 'sino'], ['vat_responsible', 'Responsable de IVA', 'sino'],
        ['responsibilities', 'Responsabilidades', 'lista'], ['withholds_income', 'Practica retención', 'sino'],
        ['email', 'Correo', 'texto'], ['phone', 'Teléfono', 'texto'], ['address', 'Dirección', 'texto'],
        ['city', 'Ciudad', 'texto'], ['payment_term_days', 'Plazo de pago (días)', 'numero']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'treasury_accounts' then
    v_mod := 'tesoreria';
    v_label := concat_ws(' ', r ->> 'name', '•••• ' || nullif(btrim(r ->> 'last4'), ''));
    v_det := case r ->> 'kind' when 'caja' then 'Caja' when 'banco' then 'Cuenta corriente' when 'ahorros' then 'Cuenta de ahorros'
               when 'billetera' then 'Billetera digital' else r ->> 'kind' end;
    if p_op = 'INSERT' then
      v_acc := 'crear';
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['name', 'Nombre', 'texto'], ['last4', 'Últimos 4 dígitos', 'texto'], ['bank_id', 'Banco', 'banco'],
        ['is_active', 'Activa', 'sino']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  when 'period_closings' then
    if p_op <> 'INSERT' then return; end if;
    v_mod := 'cierre';
    if r ->> 'action' = 'close' then
      v_acc := 'cerrar';
      v_label := 'Cerrado hasta el ' || private.bitacora_fecha((r ->> 'closed_through')::date);
    else
      v_acc := 'reabrir';
      v_label := coalesce('Cerrado hasta el ' || private.bitacora_fecha((r ->> 'closed_through')::date), 'Sin periodos cerrados');
      v_det := 'antes estaba cerrado hasta el ' || private.bitacora_fecha((r ->> 'previous')::date);
    end if;
    v_det := concat_ws(' · ', v_det, nullif(btrim(r ->> 'note'), ''));

  when 'companies' then
    v_mod := 'empresa';
    v_label := r ->> 'name';
    if p_op = 'INSERT' then
      v_acc := 'crear';
      v_det := 'NIT ' || nullif(btrim(r ->> 'nit'), '');
    elsif p_op = 'DELETE' then
      return;
    else
      v_acc := 'configurar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['name', 'Razón social', 'texto'], ['trade_name', 'Nombre comercial', 'texto'], ['nit', 'NIT', 'texto'],
        ['person_type', 'Tipo de persona', 'persona'], ['vat_responsible', 'Responsable de IVA', 'sino'],
        ['vat_period', 'Periodo de IVA', 'mayuscula'], ['withholding_agent', 'Agente de retención', 'sino'],
        ['large_taxpayer', 'Gran contribuyente', 'sino'], ['fiscal_responsibilities', 'Responsabilidades fiscales', 'lista'],
        ['rut_responsibilities', 'Responsabilidades del RUT', 'lista'], ['ciiu', 'Actividad económica (CIIU)', 'texto'],
        ['address', 'Dirección', 'texto'], ['municipality_name', 'Municipio', 'texto'],
        ['invoice_email', 'Correo de facturación', 'texto'], ['phone', 'Teléfono', 'texto'],
        ['cutoff_date', 'Fecha de corte', 'fecha'], ['modules', 'Módulos', 'modulos'], ['purpose', 'Uso de la cuenta', 'mayuscula']]);
      if coalesce((p_antes ->> 'setup_completed')::boolean, false) = false and coalesce((p_ahora ->> 'setup_completed')::boolean, false) then
        v_label := 'Configuración inicial';
        v_det := 'terminó la configuración inicial';
      elsif v_camb = '[]'::jsonb then
        return;
      elsif jsonb_array_length(v_camb) = 1 and v_camb -> 0 ->> 'campo' = 'Módulos' then
        v_label := 'Módulos de Tu panel';
      else
        v_label := 'Datos de la empresa';
      end if;
    end if;

  when 'memberships' then
    v_mod := 'usuarios';
    select coalesce(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), '') || ' · ' || u.email, u.email::text)
      into v_label
      from auth.users u
     where u.id = (r ->> 'user_id')::uuid;
    v_label := coalesce(v_label, 'Usuario');
    if p_op = 'INSERT' then
      v_acc := case when (r ->> 'user_id')::uuid = auth.uid() then 'unirse' else 'invitar' end;
      v_det := 'como ' || private.bitacora_rol(r ->> 'role');
    elsif p_op = 'DELETE' then
      v_acc := case when (r ->> 'user_id')::uuid = auth.uid() then 'salir' else 'quitar' end;
      v_det := 'tenía el permiso de ' || private.bitacora_rol(r ->> 'role');
    else
      if (p_antes ->> 'role') is not distinct from (p_ahora ->> 'role') then return; end if;
      v_acc := 'permisos';
      v_det := private.bitacora_rol(p_antes ->> 'role') || ' → ' || private.bitacora_rol(p_ahora ->> 'role');
      v_camb := jsonb_build_array(jsonb_build_object('campo', 'Permiso', 'antes', private.bitacora_rol(p_antes ->> 'role'),
                                                     'despues', private.bitacora_rol(p_ahora ->> 'role')));
    end if;

  when 'company_invitations' then
    v_mod := 'usuarios';
    v_label := r ->> 'email';
    if p_op = 'INSERT' then
      v_acc := 'invitar';
      v_det := 'como ' || private.bitacora_rol(r ->> 'role');
    elsif p_op = 'DELETE' then
      -- Si la persona la aceptó, eso lo registra su llegada a la empresa
      if exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = lower(r ->> 'email')) then
        return;
      end if;
      v_acc := 'cancelar';
      v_det := 'invitación como ' || private.bitacora_rol(r ->> 'role');
    else
      return;
    end if;

  when 'dian_audit' then
    if p_op <> 'INSERT' then return; end if;
    v_mod := 'facturacion';
    v_acc := 'configurar';
    v_label := case r ->> 'action'
      when 'certificado' then 'Certificado digital'
      when 'numeracion' then 'Numeración de facturación'
      when 'software' then 'Software de facturación'
      when 'perfil' then 'Datos de facturación electrónica'
      else initcap(replace(r ->> 'action', '_', ' '))
    end;
    v_det := r ->> 'detail';
    v_actor := (r ->> 'created_by')::uuid;

  when 'journal_entries' then
    -- Los asientos de los documentos ya quedan en la bitácora con su documento
    if p_op <> 'DELETE' and (private.bitacora_asiento_de_documento((r ->> 'id')::uuid)
        or (r ->> 'reversal_of' is not null and private.bitacora_asiento_de_documento((r ->> 'reversal_of')::uuid))) then
      return;
    end if;
    select sum(l.debit) into v_total from public.journal_lines l where l.entry_id = (r ->> 'id')::uuid;
    v_mod := 'contabilidad';
    v_label := 'Asiento del ' || private.bitacora_fecha((r ->> 'entry_date')::date);
    v_det := concat_ws(' · ', nullif(btrim(r ->> 'description'), ''), private.bitacora_plata(v_total));
    if r ->> 'treasury_account_id' is not null and r ->> 'concept_id' is not null then
      v_mod := 'tesoreria';
      select c.name into v_txt from public.movement_concepts c where c.id = (r ->> 'concept_id')::uuid;
      v_label := coalesce(v_txt, 'Movimiento de caja o banco');
      v_det := concat_ws(' · ', private.bitacora_tesoreria((r ->> 'treasury_account_id')::uuid), private.bitacora_plata(v_total),
                         private.bitacora_fecha((r ->> 'entry_date')::date),
                         nullif(nullif(btrim(r ->> 'description'), ''), v_txt));
    elsif (r ->> 'is_opening')::boolean then
      v_label := 'Saldos iniciales';
    end if;
    if p_op = 'INSERT' then
      if r ->> 'reversal_of' is not null then
        v_acc := 'reversar';
        select 'Asiento del ' || private.bitacora_fecha(o.entry_date), nullif(btrim(o.description), '')
          into v_label, v_det
          from public.journal_entries o
         where o.id = (r ->> 'reversal_of')::uuid;
        v_det := concat_ws(' · ', v_det, 'reverso del ' || private.bitacora_fecha((r ->> 'entry_date')::date));
      elsif r ->> 'status' = 'draft' then
        v_acc := 'crear';
        v_det := concat_ws(' · ', v_det, 'borrador');
      elsif v_mod = 'tesoreria' then
        v_acc := 'crear';
      else
        v_acc := 'contabilizar';
      end if;
    elsif p_op = 'DELETE' then
      v_acc := 'borrar';
      v_det := concat_ws(' · ', v_det, 'borrador');
    elsif e_antes = 'draft' and e_ahora = 'posted' then
      v_acc := 'contabilizar';
    elsif e_ahora = 'voided' and e_antes is distinct from 'voided' then
      v_acc := 'anular';
    elsif e_antes is distinct from e_ahora then
      return;
    else
      v_acc := 'editar';
      v_camb := private.bitacora_cambios(p_antes, p_ahora, array[
        ['entry_date', 'Fecha', 'fecha'], ['description', 'Descripción', 'texto']]);
      if v_camb = '[]'::jsonb then return; end if;
    end if;

  else
    return;
  end case;

  perform private.bitacora(p_empresa, v_mod, v_acc, p_entidad, p_id, v_label, v_det, v_camb, null, null, v_actor);
end;
$$;

-- 6. El disparador de cada registro (corre al confirmar) ----------------------------------------------------
-- tg_argv[0]: nombre de la entidad en la bitácora. tg_argv[1]: columnas que identifican la fila (por defecto id);
-- la última es la que queda como entity_id.

create or replace function private.bitacora_fila()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entidad text := tg_argv[0];
  v_llaves  text[] := string_to_array(coalesce(nullif(tg_argv[1], ''), 'id'), ',');
  v_antes   jsonb;
  v_fila    jsonb;
  v_empresa uuid;
  v_id      text;
  v_ahora   jsonb;
  v_where   text;
begin
  begin
    if private.bitacora_apagada() then
      return null;
    end if;
    if tg_op <> 'INSERT' then v_antes := to_jsonb(old); end if;
    v_fila := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
    v_empresa := case when tg_table_name = 'companies' then (v_fila ->> 'id')::uuid else (v_fila ->> 'company_id')::uuid end;
    if not (tg_table_name = 'companies' and tg_op = 'INSERT') and private.bitacora_omitir(v_empresa) then
      return null;
    end if;
    v_id := v_fila ->> v_llaves[array_length(v_llaves, 1)];
    -- Una línea por registro y por transacción
    if exists (select 1 from public.activity_log l
                where l.company_id = v_empresa and l.entity = v_entidad and l.entity_id = v_id and l.created_at = now()) then
      return null;
    end if;
    -- Cómo quedó al final de la transacción
    select string_agg(format('t.%I = ($1 ->> %L)::%s', a.attname, a.attname, format_type(a.atttypid, a.atttypmod)), ' and ')
      into v_where
      from unnest(v_llaves) as k(col)
      join pg_catalog.pg_attribute a on a.attrelid = tg_relid and a.attname = k.col;
    execute format('select to_jsonb(t) from %I.%I t where %s', tg_table_schema, tg_table_name, v_where) into v_ahora using v_fila;

    if tg_op = 'INSERT' then
      if v_ahora is null then return null; end if;  -- se creó y se borró en la misma transacción
      perform private.bitacora_evento(tg_table_name, v_entidad, v_empresa, v_id, 'INSERT', null, v_ahora);
    elsif tg_op = 'UPDATE' then
      if v_ahora is null then return null; end if;  -- lo registra el borrado
      if (v_antes ->> 'created_at') is not null and (v_antes ->> 'created_at')::timestamptz = now() then
        return null;  -- se creó en esta transacción: lo registra la creación
      end if;
      perform private.bitacora_evento(tg_table_name, v_entidad, v_empresa, v_id, 'UPDATE', v_antes, v_ahora);
    else
      if (v_antes ->> 'created_at') is not null and (v_antes ->> 'created_at')::timestamptz = now() then
        return null;
      end if;
      perform private.bitacora_evento(tg_table_name, v_entidad, v_empresa, v_id, 'DELETE', v_antes, null);
    end if;
  exception when others then
    -- La bitácora nunca frena el trabajo
    raise warning 'Bitácora (%): %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;

create constraint trigger bitacora after insert or update or delete on public.sales_invoices
  deferrable initially deferred for each row execute function private.bitacora_fila('factura_venta');
create constraint trigger bitacora after insert or update or delete on public.purchase_invoices
  deferrable initially deferred for each row execute function private.bitacora_fila('factura_compra');
create constraint trigger bitacora after insert or update on public.receipts
  deferrable initially deferred for each row execute function private.bitacora_fila('cobro');
create constraint trigger bitacora after insert or update on public.supplier_payments
  deferrable initially deferred for each row execute function private.bitacora_fila('pago_proveedor');
create constraint trigger bitacora after insert or update on public.tax_payments
  deferrable initially deferred for each row execute function private.bitacora_fila('pago_impuesto');
create constraint trigger bitacora after insert or update on public.receivable_writeoffs
  deferrable initially deferred for each row execute function private.bitacora_fila('castigo');
create constraint trigger bitacora after insert on public.impairment_runs
  deferrable initially deferred for each row execute function private.bitacora_fila('deterioro');
create constraint trigger bitacora after insert or update or delete on public.payroll_runs
  deferrable initially deferred for each row execute function private.bitacora_fila('nomina');
create constraint trigger bitacora after insert or update or delete on public.employees
  deferrable initially deferred for each row execute function private.bitacora_fila('empleado');
create constraint trigger bitacora after insert or update on public.payroll_settings
  deferrable initially deferred for each row execute function private.bitacora_fila('config_nomina', 'company_id');
create constraint trigger bitacora after insert on public.inventory_adjustments
  deferrable initially deferred for each row execute function private.bitacora_fila('ajuste_inventario');
create constraint trigger bitacora after insert on public.inventory_movements
  deferrable initially deferred for each row when (new.kind = 'inicial')
  execute function private.bitacora_fila('inventario_inicial');
create constraint trigger bitacora after insert or update or delete on public.products
  deferrable initially deferred for each row execute function private.bitacora_fila('producto');
create constraint trigger bitacora after insert or update or delete on public.terceros
  deferrable initially deferred for each row execute function private.bitacora_fila('tercero');
create constraint trigger bitacora after insert or update or delete on public.treasury_accounts
  deferrable initially deferred for each row execute function private.bitacora_fila('cuenta_tesoreria');
create constraint trigger bitacora after insert on public.period_closings
  deferrable initially deferred for each row execute function private.bitacora_fila('cierre');
create constraint trigger bitacora after insert or update on public.companies
  deferrable initially deferred for each row execute function private.bitacora_fila('empresa');
create constraint trigger bitacora after insert or update or delete on public.memberships
  deferrable initially deferred for each row execute function private.bitacora_fila('miembro', 'company_id,user_id');
create constraint trigger bitacora after insert or delete on public.company_invitations
  deferrable initially deferred for each row execute function private.bitacora_fila('invitacion');
create constraint trigger bitacora after insert on public.dian_audit
  deferrable initially deferred for each row execute function private.bitacora_fila('facturacion');
create constraint trigger bitacora after insert or update or delete on public.journal_entries
  deferrable initially deferred for each row execute function private.bitacora_fila('asiento');

-- 7. Conciliación bancaria: una línea por cuenta cada vez que se marcan movimientos -------------------------

create or replace function private.bitacora_conciliacion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  begin
    if private.bitacora_apagada() then
      return null;
    end if;
    for r in
      select n.company_id, n.account_id, n.reconciled_on as fecha, count(*) as cuantos
        from nuevas n
        join viejas o on o.id = n.id
       where o.reconciled_on is distinct from n.reconciled_on
       group by n.company_id, n.account_id, n.reconciled_on
    loop
      if private.bitacora_omitir(r.company_id) then
        continue;
      end if;
      perform private.bitacora(r.company_id, 'conciliacion', 'conciliar', 'conciliacion', r.account_id::text,
        coalesce((select t.name from public.treasury_accounts t where t.company_id = r.company_id and t.account_id = r.account_id limit 1),
                 (select a.name from public.accounts a where a.id = r.account_id), 'Cuenta'),
        case
          when r.fecha is null then r.cuantos || case when r.cuantos = 1 then ' movimiento desmarcado' else ' movimientos desmarcados' end
          else r.cuantos || case when r.cuantos = 1 then ' movimiento conciliado' else ' movimientos conciliados' end
               || ' con el extracto al ' || private.bitacora_fecha(r.fecha)
        end);
    end loop;
  exception when others then
    raise warning 'Bitácora (conciliación): %', sqlerrm;
  end;
  return null;
end;
$$;

create trigger bitacora_conciliacion
  after update on public.journal_lines
  referencing old table as viejas new table as nuevas
  for each statement execute function private.bitacora_conciliacion();

-- 8. Inicios de sesión --------------------------------------------------------------------------------------
-- Cada entrada crea una sesión y anota cómo se entró (contraseña, enlace de recuperación…). Con la
-- verificación en dos pasos activa, la entrada cuenta cuando se completa el segundo paso. Queda en la
-- bitácora de cada empresa de la persona. Nunca impide entrar.

create or replace function private.bitacora_inicio_sesion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid;
  v_ip     text;
  v_nav    text;
  v_metodo text := new.authentication_method;
  v_como   text;
  r        record;
begin
  begin
    select s.user_id, host(s.ip), left(s.user_agent, 300) into v_user, v_ip, v_nav from auth.sessions s where s.id = new.session_id;
    if v_user is null then
      return null;
    end if;
    if v_metodo in ('totp', 'mfa/totp', 'phone', 'mfa/phone', 'webauthn', 'mfa/webauthn') then
      v_como := 'Con verificación en dos pasos';
    else
      if exists (select 1 from auth.mfa_factors f where f.user_id = v_user and f.status::text = 'verified') then
        return null;
      end if;
      v_como := case v_metodo
        when 'password' then 'Con contraseña'
        when 'recovery' then 'Con el enlace para cambiar la contraseña'
        when 'magiclink' then 'Con un enlace del correo'
        when 'otp' then 'Con un código del correo'
        when 'email/signup' then 'Al confirmar su correo'
        when 'invite' then 'Con una invitación'
        when 'oauth' then 'Con otra cuenta'
        else 'Con ' || coalesce(v_metodo, 'otro método')
      end;
    end if;
    for r in select m.company_id from public.memberships m where m.user_id = v_user loop
      perform private.bitacora(r.company_id, 'acceso', 'entrar', 'sesion', new.session_id::text, v_como,
        private.bitacora_navegador(v_nav), null, null,
        jsonb_strip_nulls(jsonb_build_object('ip', v_ip, 'navegador', v_nav, 'metodo', v_metodo)), v_user);
    end loop;
  exception when others then
    raise warning 'Bitácora (inicio de sesión): %', sqlerrm;
  end;
  return null;
end;
$$;

do $$
begin
  if to_regclass('auth.mfa_amr_claims') is not null and to_regclass('auth.sessions') is not null then
    execute 'drop trigger if exists bitacora_inicio_sesion on auth.mfa_amr_claims';
    execute 'create trigger bitacora_inicio_sesion after insert on auth.mfa_amr_claims '
            'for each row execute function private.bitacora_inicio_sesion()';
  end if;
end;
$$;

-- 9. Descargas e impresiones --------------------------------------------------------------------------------
-- La app registra cada Excel, archivo o impresión antes de entregarlo y pone el código dentro del archivo.
-- Cualquier miembro puede registrar las suyas (también consulta); solo el dueño y el contador las ven.

create or replace function public.log_download(
  p_company_id uuid,
  p_kind       text,
  p_module     text,
  p_title      text,
  p_detail     text default null,
  p_code       text default null,
  p_meta       jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code   text := upper(btrim(coalesce(p_code, '')));
  v_prefix text := case p_kind when 'imprimir' then 'P' else 'D' end;
  v_meta   jsonb := case when p_meta is null or jsonb_typeof(p_meta) = 'null' then null else p_meta end;
  v_id     bigint;
  v_row    public.activity_log%rowtype;
begin
  if auth.uid() is null or not public.is_member(p_company_id) then
    raise exception 'No tienes acceso a esta empresa';
  end if;
  if p_kind not in ('descargar', 'imprimir') then
    raise exception 'Tipo de descarga no válido';
  end if;
  if p_module not in ('ventas', 'compras', 'inventario', 'productos', 'tesoreria', 'nomina', 'terceros', 'contabilidad',
                      'conciliacion', 'impuestos', 'cierre', 'informes', 'rentabilidad', 'empresa', 'usuarios', 'facturacion', 'renta') then
    raise exception 'Módulo no válido';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Falta qué se descargó';
  end if;
  if v_meta is not null and (jsonb_typeof(v_meta) <> 'object' or length(v_meta::text) > 4000) then
    raise exception 'Los datos de la descarga no son válidos';
  end if;
  if v_code = '' then
    loop
      v_code := v_prefix || '-' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from public.activity_log l where l.code = v_code);
    end loop;
  elsif v_code !~ ('^' || v_prefix || '-[0-9A-F]{6}$') then
    raise exception 'El código de la descarga no es válido';
  end if;
  v_id := private.bitacora(p_company_id, p_module, p_kind, 'descarga', null, left(p_title, 200), left(p_detail, 500), null, v_code, v_meta);
  select * into v_row from public.activity_log l where l.id = v_id;
  return jsonb_build_object('code', v_row.code, 'at', v_row.created_at, 'name', v_row.actor_name, 'email', v_row.actor_email);
end;
$$;

revoke all on function public.log_download(uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_download(uuid, text, text, text, text, text, jsonb) to authenticated;

-- 10. Quiénes aparecen en la bitácora (para el filtro por persona), con su nombre de hoy -------------------

create or replace function public.activity_people(p_company_id uuid)
returns table (actor_id uuid, name text, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (l.actor_id)
         l.actor_id,
         coalesce(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''), l.actor_name) as name,
         coalesce(u.email::text, l.actor_email) as email
    from public.activity_log l
    left join auth.users u on u.id = l.actor_id
   where l.company_id = p_company_id
     and l.actor_id is not null
     and public.is_member(p_company_id, 'accountant')
   order by l.actor_id, l.created_at desc
$$;

revoke all on function public.activity_people(uuid) from public, anon;
grant execute on function public.activity_people(uuid) to authenticated;

-- Las funciones internas de la bitácora no se llaman desde la app
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname like 'bitacora%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
