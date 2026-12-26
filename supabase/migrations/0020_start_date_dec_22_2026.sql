-- =============================================================================
-- 0020: Set "first day of us" (app_settings.start_date) to 2026-12-22
-- Run ONCE in Supabase SQL Editor -> New query -> Run (with RLS).
-- Safe & idempotent: keeps claim_first_login() no-op fix from 0013 and stops
-- it from overwriting start_date when both accounts sign in.
-- =============================================================================
begin;

alter table public.app_settings
  alter column start_date set default date '2026-12-22';

update public.app_settings
   set start_date = date '2026-12-22'
 where start_date is distinct from date '2026-12-22';

create or replace function public.claim_first_login(tz text default 'UTC') returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); zone text;
begin
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'not a member';
  end if;
  zone := case when exists (select 1 from pg_timezone_names where name = tz) then tz else null end;
  update public.profiles
     set timezone = coalesce(zone, timezone),
         first_login_at = now()
   where id = me
     and first_login_at is null;
end $$;

revoke execute on function public.claim_first_login(text) from public, anon;
grant execute on function public.claim_first_login(text) to authenticated;
grant execute on function public.claim_first_login(text) to service_role;

grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
