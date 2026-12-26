-- =============================================================================
-- 0026: Allow either member to delete shared adventure_ideas cards
-- Replaces creator-only "delete own" on public.adventure_ideas with
-- "members delete" so both people can tidy up any idea or completed card.
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0025.
-- =============================================================================
begin;

drop policy if exists "delete own" on public.adventure_ideas;
drop policy if exists "members delete" on public.adventure_ideas;
create policy "members delete" on public.adventure_ideas for delete to authenticated
  using (public.is_member());

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
