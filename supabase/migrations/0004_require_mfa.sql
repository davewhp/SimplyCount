-- SimplyCount: exigir 2FA (aal2) en la base de datos cuando la cuenta tiene un factor TOTP verificado.
-- Las cuentas sin 2FA siguen funcionando igual. Las cuentas con 2FA solo ven datos
-- si la sesión fue verificada con el código (aal2).

create or replace function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    (auth.jwt() ->> 'aal') = 'aal2'
    or not exists (
      select 1
        from auth.mfa_factors f
       where f.user_id = auth.uid()
         and f.status = 'verified'
    );
$$;

revoke all on function public.mfa_ok() from public;
grant execute on function public.mfa_ok() to authenticated;

-- is_member ahora también exige mfa_ok(); todas las políticas heredan la regla.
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
  )
  and public.mfa_ok();
$$;
