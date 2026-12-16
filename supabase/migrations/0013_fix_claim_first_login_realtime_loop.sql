-- =============================================================================
-- 0013: Prevent claim_first_login() from writing no-op UPDATEs to profiles
-- Run ONCE in Supabase SQL Editor -> New query -> Run (safe & idempotent).
-- Prevents public.profiles Realtime events from looping when already claimed.
-- =============================================================================
begin;

create or replace function public.claim_first_login(tz text default 'UTC') returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); zone text; local_day date;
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
  if (select count(*) from public.profiles where first_login_at is not null) = 2 then
    select (now() at time zone timezone)::date into local_day from public.profiles where id = me;
    update public.app_settings set start_date = local_day where start_date is null;
  end if;
end $$;

revoke execute on function public.claim_first_login(text) from public, anon;
grant execute on function public.claim_first_login(text) to authenticated;
grant execute on function public.claim_first_login(text) to service_role;

notify pgrst, 'reload schema';
commit;
