-- SimplyCount: el freno de los parámetros tributarios también al contabilizar una nómina.
--
-- La 0027 frena guardar una nómina si faltan los valores del año, pero un borrador calculado antes
-- (con valores de otro año, o con un valor que después se corrigió) se podía contabilizar igual.
-- Ahora cada liquidación guarda la UVT, el salario mínimo y el auxilio de transporte con que se
-- calculó. Al contabilizar se comparan con los vigentes en su periodo: si faltan o cambiaron, hay que
-- recalcularla (Editar y guardar) antes de contabilizar. Pagar y anular no se frenan.

alter table public.payroll_runs
  add column if not exists tax_uvt numeric(18, 4),
  add column if not exists tax_smmlv numeric(18, 4),
  add column if not exists tax_aux_transporte numeric(18, 4);

comment on column public.payroll_runs.tax_uvt is 'UVT del periodo con que se calculó la liquidación';
comment on column public.payroll_runs.tax_smmlv is 'Salario mínimo del periodo con que se calculó la liquidación';
comment on column public.payroll_runs.tax_aux_transporte is 'Auxilio de transporte del periodo con que se calculó la liquidación';

-- Borradores que ya existían: el código anterior usaba para 2025 y 2026 los mismos valores que hoy
-- están en la base. Los de un año sin valores quedan vacíos y piden recalcular antes de contabilizar.
update public.payroll_runs
   set tax_uvt = public.tax_value('uvt', period_end),
       tax_smmlv = public.tax_value('smmlv', period_end),
       tax_aux_transporte = public.tax_value('aux_transporte', period_end)
 where status = 'draft';

create or replace function public.tax_guard_payroll_run()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.status is not distinct from old.status then
    -- Guardar o recalcular: exige los valores del periodo y deja constancia de cuáles se usaron
    perform public.tax_require(new.period_end, array['uvt', 'smmlv', 'aux_transporte']);
    new.tax_uvt := public.tax_value('uvt', new.period_end);
    new.tax_smmlv := public.tax_value('smmlv', new.period_end);
    new.tax_aux_transporte := public.tax_value('aux_transporte', new.period_end);
  elsif old.status = 'draft' and new.status = 'posted' then
    -- Contabilizar: los valores vigentes deben ser los mismos con que se calculó
    perform public.tax_require(new.period_end, array['uvt', 'smmlv', 'aux_transporte']);
    if new.tax_uvt is distinct from public.tax_value('uvt', new.period_end)
       or new.tax_smmlv is distinct from public.tax_value('smmlv', new.period_end)
       or new.tax_aux_transporte is distinct from public.tax_value('aux_transporte', new.period_end) then
      raise exception 'Esta liquidación se calculó antes de que cambiaran los valores de % (UVT, salario mínimo o auxilio de transporte). Pulsa Editar y guárdala de nuevo para recalcularla; después la contabilizas.',
        extract(year from new.period_end)::int;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists payroll_runs_tax_guard on public.payroll_runs;
create trigger payroll_runs_tax_guard
  before insert or update of period_end, status on public.payroll_runs
  for each row execute function public.tax_guard_payroll_run();
