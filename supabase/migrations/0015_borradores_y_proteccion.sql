-- SimplyCount: borradores de asientos y protección de los asientos contabilizados.
--
-- 1) Un borrador se puede contabilizar (queda en firme) o eliminar.
-- 2) Los asientos y sus líneas ya no se pueden modificar directamente desde la API.
--    Antes, un contador podía cambiar o borrar un asiento contabilizado llamando a la
--    API sin pasar por la app. Ahora todo cambio pasa por las funciones de la base,
--    que aplican las reglas (partida doble, permisos, no editar lo contabilizado).

-- 1) Contabilizar un borrador
create or replace function public.post_journal_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.journal_entries%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into e from public.journal_entries where id = p_entry_id for update;
  if not found then
    raise exception 'El asiento no existe';
  end if;
  if not public.is_member(e.company_id, 'accountant') then
    raise exception 'No tienes permiso para contabilizar asientos en esta empresa';
  end if;
  if e.status <> 'draft' then
    raise exception 'Solo se pueden contabilizar borradores';
  end if;

  -- El trigger assert_entry_balanced rechaza el cambio si débitos y créditos no cuadran
  update public.journal_entries set status = 'posted' where id = p_entry_id;
end;
$$;

-- 2) Eliminar un borrador (sus líneas se borran en cascada)
create or replace function public.delete_draft_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.journal_entries%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into e from public.journal_entries where id = p_entry_id for update;
  if not found then
    raise exception 'El asiento no existe';
  end if;
  if not public.is_member(e.company_id, 'accountant') then
    raise exception 'No tienes permiso para eliminar asientos en esta empresa';
  end if;
  if e.status <> 'draft' then
    raise exception 'Solo se pueden eliminar borradores. Un asiento contabilizado se anula.';
  end if;

  delete from public.journal_entries where id = p_entry_id;
end;
$$;

revoke all on function public.post_journal_entry(uuid) from public;
revoke all on function public.delete_draft_entry(uuid) from public;
grant execute on function public.post_journal_entry(uuid) to authenticated;
grant execute on function public.delete_draft_entry(uuid) to authenticated;

-- 3) Sin escritura directa: los usuarios solo leen asientos y líneas (según RLS).
--    Las funciones de la app (security definer) siguen escribiendo con sus propias reglas.
drop policy if exists "contador gestiona asientos" on public.journal_entries;
drop policy if exists "contador gestiona líneas" on public.journal_lines;

revoke insert, update, delete on public.journal_entries from anon, authenticated;
revoke insert, update, delete on public.journal_lines from anon, authenticated;
