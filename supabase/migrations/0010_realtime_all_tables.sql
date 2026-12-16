-- =============================================================================
-- 0010: Full Supabase Realtime coverage + REPLICA IDENTITY FULL for deletes
-- Run ONCE in Supabase SQL Editor -> New query -> Run (safe & idempotent).
-- Ensures instant live updates for Daily Notes, Gratitude Jar, Questions,
-- Weekly Reviews, Comfort Menu, Profiles, and Stars, plus reliable DELETE
-- events for deletable tables.
-- =============================================================================
begin;

-- 1. Add all interactive tables to supabase_realtime publication (safely guarded)
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'feelings', 'selfies', 'moods', 'pet_state', 'room_unlocks',
      'promises', 'letters', 'voice_notes', 'events_feed',
      'notes', 'gratitude_items', 'question_answers', 'weekly_reviews',
      'comfort_items', 'profiles', 'star_ledger'
    ] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

-- 2. Include old row IDs in Realtime DELETE payloads even with RLS enabled
alter table public.notes replica identity full;
alter table public.promises replica identity full;
alter table public.voice_notes replica identity full;
alter table public.comfort_items replica identity full;

-- 3. Defensively ensure authenticated members can hard-delete their own notes
--    (still governed by "write own delete" RLS policy and 48h notes_delete_guard trigger)
grant delete on public.notes to authenticated;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
