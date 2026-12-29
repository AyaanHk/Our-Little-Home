-- =============================================================================
-- 0036: Phase 9 QA Fixes — Function Privilege Lockdown
-- Run ONCE in a new SQL query after 0001-0035 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0035.
--
-- Fixes found in Phase 9 DB catalog audit:
--   1. Revoke default PUBLIC / anon EXECUTE left on 7 SECURITY DEFINER functions
--      from 0001_init.sql (where `revoke ... from anon` omitted `public`):
--        can_view_selfie(text), i_answered_question(uuid),
--        i_submitted_review(date), i_answered_quiz(uuid),
--        i_posted_selfie(date), upcoming_capsules(), upcoming_letters()
--      and explicitly grant them to authenticated + service_role.
--   2. Revoke EXECUTE on trigger function limit_profiles() from public, anon,
--      authenticated (Mode B auto-grant left it callable by authenticated).
--   3. Keep harmless keep-alive ping() callable by anon, authenticated, service_role.
-- =============================================================================
begin;

-- 1. Lock down the 7 SECURITY DEFINER helper / countdown functions from PUBLIC & anon
revoke execute on function
  public.can_view_selfie(text),
  public.i_answered_question(uuid),
  public.i_submitted_review(date),
  public.i_answered_quiz(uuid),
  public.i_posted_selfie(date),
  public.upcoming_capsules(),
  public.upcoming_letters()
from public, anon;

grant execute on function
  public.can_view_selfie(text),
  public.i_answered_question(uuid),
  public.i_submitted_review(date),
  public.i_answered_quiz(uuid),
  public.i_posted_selfie(date),
  public.upcoming_capsules(),
  public.upcoming_letters()
to authenticated, service_role;

-- 2. Trigger function should never be directly callable by client roles
revoke execute on function public.limit_profiles() from public, anon, authenticated;

-- 3. Preserve harmless keep-alive ping()
grant execute on function public.ping() to anon, authenticated, service_role;

-- 4. Ensure service_role retains full access across public schema
grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';

commit;
