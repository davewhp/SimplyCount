-- SimplyCount: fija search_path en las tres funciones que el asesor de seguridad marcó (search_path mutable).
alter function public.protect_company_closing() set search_path = public;
alter function public.assert_entry_balanced() set search_path = public;
alter function public.income_account_name(text) set search_path = public;
