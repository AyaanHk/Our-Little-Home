-- =============================================================================
-- Migration 0028: Remove Co-op Puzzles (puzzles & puzzle_messages)
-- =============================================================================
-- Drops Co-op Puzzles tables, RPCs, triggers, Realtime entries, and stale
-- `puzzle_solved` feed rows while preserving previously earned star_ledger XP
-- and every other Play Together & Adventures feature intact.
-- Idempotent and safe in both Mode A and Mode B privilege setups.
-- =============================================================================
begin;

-- 1. Remove stale Co-op Puzzles events from the activity feed (star_ledger kept intact).
delete from public.events_feed where type = 'puzzle_solved';

-- 2. Update snapshot_play_adventures() without puzzlesUnsolved.
create or replace function public.snapshot_play_adventures(
  p_me uuid,
  p_day date,
  p_now timestamptz
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid;
  v_quiz_waiting int := 0;
  v_tot_waiting int := 0;
  v_active_goals int := 0;
  v_bucket_dreaming int := 0;
  v_wishlist_for_me int := 0;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  v_me := coalesce(auth.uid(), p_me);
  if v_me is null then
    raise exception 'not a member';
  end if;

  -- Pairs where the other person answered/guessed and v_me has not yet submitted for that exact (question_id, about_id).
  select count(*)::int into v_quiz_waiting
    from (
      select distinct qa.question_id, qa.about_id
        from public.quiz_answers qa
       where qa.answered_by <> v_me
         and not exists (
           select 1 from public.quiz_answers mine
            where mine.question_id = qa.question_id
              and mine.about_id = qa.about_id
              and mine.answered_by = v_me
         )
    ) q_wait;

  select count(*)::int into v_tot_waiting
    from (
      select distinct tc.pair_id
        from public.this_or_that_choices tc
       where tc.user_id <> v_me
         and not exists (
           select 1 from public.this_or_that_choices mine
            where mine.pair_id = tc.pair_id
              and mine.user_id = v_me
         )
    ) t_wait;

  select count(*)::int into v_active_goals
    from public.goals g
   where g.completed_at is null;

  select count(*)::int into v_bucket_dreaming
    from public.bucket_places bp
   where bp.status = 'dreaming';

  select count(*)::int into v_wishlist_for_me
    from public.wishlist_items w
   where w.owner_id <> v_me
     and w.revealed = true
     and w.got_it = false;

  return jsonb_build_object(
    'quizWaiting', v_quiz_waiting,
    'thisOrThatWaiting', v_tot_waiting,
    'activeGoals', v_active_goals,
    'bucketDreaming', v_bucket_dreaming,
    'revealedWishlistForMe', v_wishlist_for_me
  );
end $$;

revoke execute on function public.snapshot_play_adventures(uuid, date, timestamptz) from public, anon;
grant execute on function public.snapshot_play_adventures(uuid, date, timestamptz) to authenticated, service_role;

-- 3. Drop Co-op Puzzles RPCs and trigger functions.
drop function if exists
  public.get_coop_puzzles(),
  public.solve_coop_puzzle(uuid, text),
  public.puzzles_guard(),
  public.puzzles_cleanup_events_trg()
  cascade;

-- 4. Remove puzzle tables from supabase_realtime (if present) and drop both tables.
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['puzzle_messages', 'puzzles'] loop
      begin
        execute format('alter publication supabase_realtime drop table public.%I', t);
      exception
        when undefined_object then null;
        when undefined_table then null;
      end;
    end loop;
  end if;
end $$;

drop table if exists public.puzzle_messages cascade;
drop table if exists public.puzzles cascade;

-- 5. Mode A & Mode B safe service_role privileges + PostgREST schema reload.
grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
