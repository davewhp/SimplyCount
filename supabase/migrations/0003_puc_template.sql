-- SimplyCount: plantilla del Plan Único de Cuentas (PUC) colombiano.
-- Es un subconjunto representativo (clases, grupos y cuentas de uso común).
-- Antes de producción, validar los códigos contra el catálogo oficial vigente.
--
-- Clases:
--   1 Activo · 2 Pasivo · 3 Patrimonio · 4 Ingresos · 5 Gastos
--   6 Costos de ventas · 7 Costos de producción · 8 Cuentas de orden deudoras · 9 Cuentas de orden acreedoras
-- Naturaleza: activos, gastos y costos aumentan por débito; pasivos, patrimonio e ingresos por crédito.
-- Excepción: las cuentas correctoras (p. ej. depreciación acumulada) tienen la naturaleza contraria a su grupo.

create table public.puc_template (
  code    text primary key,
  name    text not null,
  nature  public.account_nature not null,
  level   smallint not null check (level between 1 and 4)
);

-- Plantilla pública de lectura para cualquier usuario autenticado
alter table public.puc_template enable row level security;
create policy "plantilla PUC visible" on public.puc_template
  for select to authenticated using (true);

insert into public.puc_template (code, name, nature, level) values
  ('1',     'Activo',                              'debit',  1),
  ('11',    'Disponible',                          'debit',  2),
  ('1105',  'Caja',                                'debit',  3),
  ('1110',  'Bancos',                              'debit',  3),
  ('13',    'Deudores',                            'debit',  2),
  ('1305',  'Clientes',                            'debit',  3),
  ('14',    'Inventarios',                         'debit',  2),
  ('1435',  'Mercancías no fabricadas por la empresa', 'debit', 3),
  ('15',    'Propiedades, planta y equipo',        'debit',  2),
  ('1520',  'Maquinaria y equipo',                 'debit',  3),
  ('1592',  'Depreciación acumulada (cuenta correctora)', 'credit', 3),
  ('2',     'Pasivo',                              'credit', 1),
  ('22',    'Proveedores',                         'credit', 2),
  ('2205',  'Proveedores nacionales',              'credit', 3),
  ('23',    'Cuentas por pagar',                   'credit', 2),
  ('2365',  'Retención en la fuente',              'credit', 3),
  ('2408',  'IVA por pagar',                       'credit', 3),
  ('3',     'Patrimonio',                          'credit', 1),
  ('31',    'Capital social',                      'credit', 2),
  ('3105',  'Capital suscrito y pagado',           'credit', 3),
  ('36',    'Resultados del ejercicio',            'credit', 2),
  ('3605',  'Utilidad del ejercicio',              'credit', 3),
  ('4',     'Ingresos',                            'credit', 1),
  ('41',    'Operacionales',                       'credit', 2),
  ('4135',  'Comercio al por mayor y al por menor','credit', 3),
  ('42',    'No operacionales',                    'credit', 2),
  ('4210',  'Financieros',                         'credit', 3),
  ('5',     'Gastos',                              'debit',  1),
  ('51',    'Operacionales de administración',     'debit',  2),
  ('5105',  'Gastos de personal',                  'debit',  3),
  ('5135',  'Servicios',                           'debit',  3),
  ('5195',  'Diversos',                            'debit',  3),
  ('53',    'No operacionales',                    'debit',  2),
  ('5305',  'Financieros',                         'debit',  3),
  ('6',     'Costos de ventas',                    'debit',  1),
  ('61',    'Costo de ventas y de prestación de servicios', 'debit', 2),
  ('6135',  'Comercio al por mayor y al por menor','debit',  3),
  ('7',     'Costos de producción',                'debit',  1),
  ('8',     'Cuentas de orden deudoras',           'debit',  1),
  ('9',     'Cuentas de orden acreedoras',         'credit', 1);

-- Copia la plantilla a una empresa. Solo el dueño puede hacerlo, y solo si aún no tiene cuentas.
create or replace function public.seed_company_puc(p_company_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer;
begin
  if not public.is_member(p_company_id, 'owner') then
    raise exception 'Solo el dueño puede cargar el plan de cuentas';
  end if;

  if exists (select 1 from public.accounts where company_id = p_company_id) then
    raise exception 'La empresa ya tiene cuentas; no se puede recargar la plantilla';
  end if;

  insert into public.accounts (company_id, code, name, nature)
  select p_company_id, t.code, t.name, t.nature
    from public.puc_template t
   order by t.code;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

revoke all on function public.seed_company_puc(uuid) from public;
grant execute on function public.seed_company_puc(uuid) to authenticated;
