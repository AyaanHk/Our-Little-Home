-- =============================================================================
-- 0029: Phase 7 audit hardening (v0.7.10)
-- Addresses all SQL / RLS / storage / snapshot items from PHASE7_AUDIT_REPORT:
--   1. Consolidates repeated daily star-cap logic into public.award_stars_capped(...)
--      and refactors all 5 Phase 7 star-awarding triggers to use it (§4.4).
--   2. Drops "write own delete" and revokes direct DELETE on locked
--      public.quiz_answers and public.this_or_that_choices so users cannot
--      peek at revealed rows, delete their own, and re-submit (§1.1).
--   3. Blocks deleting completed (got_it = true) or pending-approval
--      (fulfill_requested_by is not null) wishlist items even within 24h, and
--      adds wishlistFulfillPending to snapshot_play_adventures() (§1.4).
--   4. Updates Storage "memories+voice: remove own" so either member can remove
--      unreferenced memories/adventures/* & memories/bucket/* photos after
--      deleting a shared card (§1.5).
--   5. Locks direct authenticated changes to goals.progress / target / stage /
--      completed_at behind transaction-local GUC olc.goal_water = '1', set
--      inside water_goal() and selfie_after_change() (§1.6).
-- Single atomic transaction, idempotent, Mode A & Mode B safe.
-- Does not touch migrations 0001-0028.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Consolidated local-day star-cap helper (§4.4)
-- ---------------------------------------------------------------------------
create or replace function public.award_stars_capped(
  p_user uuid,
  p_amount int,
  p_reason text,
  p_ref_table text,
  p_ref_id uuid,
  p_daily_cap int
) returns boolean
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if p_user is null or p_amount is null or p_amount <= 0 or p_daily_cap is null or p_daily_cap <= 0 then
    return false;
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = p_user;
  v_tz := coalesce(v_tz, 'UTC');

  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*)::int into v_today_count
    from public.star_ledger
   where user_id = p_user
     and reason = p_reason
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < p_daily_cap then
    return coalesce(public.award_stars(p_user, p_amount, p_reason, p_ref_table, p_ref_id), false);
  end if;
  return false;
end $$;

-- Refactor all 5 Phase 7 star triggers to use award_stars_capped(...)
create or replace function public.quiz_answers_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  -- Content-free feed signal so answers are never leaked before both submit.
  perform public.emit_event(
    'quiz_answered',
    new.answered_by,
    jsonb_build_object(
      'answer_id', new.id,
      'question_id', new.question_id,
      'about_id', new.about_id
    )
  );

  perform public.award_stars_capped(new.answered_by, 5, 'quiz_answer', 'quiz_answers', new.id, 5);
  return null;
end $$;

create or replace function public.this_or_that_choices_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_other_choice text;
  v_picked text;
begin
  perform public.award_stars_capped(new.user_id, 5, 'this_or_that', 'this_or_that_choices', new.id, 5);

  select choice into v_other_choice
    from public.this_or_that_choices
   where pair_id = new.pair_id
     and user_id <> new.user_id
   limit 1;

  if v_other_choice is not null and v_other_choice = new.choice then
    select case when new.choice = 'a' then option_a else option_b end into v_picked
      from public.this_or_that_pairs
     where id = new.pair_id;
    perform public.emit_event(
      'this_or_that_match',
      new.user_id,
      jsonb_build_object('pair_id', new.pair_id, 'choice', new.choice, 'label', v_picked)
    );
  end if;
  return null;
end $$;

create or replace function public.goals_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_newly_done boolean;
  v_actor uuid;
begin
  v_newly_done := (tg_op = 'INSERT' and new.completed_at is not null)
    or (tg_op = 'UPDATE' and old.completed_at is null and new.completed_at is not null);

  if v_newly_done then
    v_actor := coalesce(auth.uid(), new.created_by);
    perform public.emit_event(
      'goal_completed',
      v_actor,
      jsonb_build_object('goal_id', new.id, 'title', new.title, 'plant_type', new.plant_type)
    );

    if v_actor is not null then
      perform public.award_stars_capped(v_actor, 10, 'goal_completed', 'goals', new.id, 3);
    end if;
  end if;
  return null;
end $$;

create or replace function public.bucket_places_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_actor uuid;
begin
  v_actor := coalesce(auth.uid(), new.created_by);

  if tg_op = 'INSERT' then
    perform public.emit_event(
      'bucket_place',
      v_actor,
      jsonb_build_object('bucket_id', new.id, 'title', new.title)
    );

    if v_actor is not null then
      perform public.award_stars_capped(v_actor, 10, 'bucket_place', 'bucket_places', new.id, 3);
    end if;
  end if;

  if (tg_op = 'INSERT' and new.status = 'visited')
     or (tg_op = 'UPDATE' and old.status <> 'visited' and new.status = 'visited') then
    perform public.emit_event(
      'bucket_visited',
      v_actor,
      jsonb_build_object('bucket_id', new.id, 'title', new.title)
    );

    if v_actor is not null then
      perform public.award_stars_capped(v_actor, 10, 'bucket_visited', 'bucket_places', new.id, 3);
    end if;
  end if;
  return null;
end $$;

create or replace function public.adventure_ideas_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_actor uuid;
begin
  if (tg_op = 'INSERT' and new.status = 'done')
     or (tg_op = 'UPDATE' and old.status <> 'done' and new.status = 'done') then
    v_actor := coalesce(auth.uid(), new.created_by);
    perform public.emit_event(
      'adventure_done',
      v_actor,
      jsonb_build_object('adventure_id', new.id, 'title', new.title, 'category', new.category)
    );

    if v_actor is not null then
      perform public.award_stars_capped(v_actor, 10, 'adventure_done', 'adventure_ideas', new.id, 3);
    end if;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Block direct DELETE on locked quiz_answers & this_or_that_choices (§1.1)
-- ---------------------------------------------------------------------------
-- Parent ON DELETE CASCADE (deleting custom quiz_questions / this_or_that_pairs)
-- runs as the table owner and continues to fire AFTER DELETE event cleanup triggers.
drop policy if exists "write own delete" on public.quiz_answers;
drop policy if exists "write own delete" on public.this_or_that_choices;

revoke delete on public.quiz_answers from authenticated;
revoke delete on public.this_or_that_choices from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Wishlist delete guard + fulfillment pending snapshot count (§1.4)
-- ---------------------------------------------------------------------------
create or replace function public.wishlist_items_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated' and auth.uid() is not null then
    if old.got_it = true then
      raise exception 'Completed wishlist items cannot be deleted.';
    end if;
    if old.fulfill_requested_by is not null then
      raise exception 'Respond to the fulfillment request before deleting this wish.';
    end if;
    if now() > old.created_at + interval '24 hours' then
      raise exception 'Wishlist items can only be deleted within 24 hours of adding.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists wishlist_items_delete_guard on public.wishlist_items;
create trigger wishlist_items_delete_guard before delete on public.wishlist_items
  for each row execute function public.wishlist_items_delete_guard();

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
  v_wishlist_fulfill_pending int := 0;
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

  select count(*)::int into v_wishlist_fulfill_pending
    from public.wishlist_items w
   where w.owner_id = v_me
     and w.revealed = true
     and w.got_it = false
     and w.fulfill_requested_by is not null;

  return jsonb_build_object(
    'quizWaiting', v_quiz_waiting,
    'thisOrThatWaiting', v_tot_waiting,
    'activeGoals', v_active_goals,
    'bucketDreaming', v_bucket_dreaming,
    'revealedWishlistForMe', v_wishlist_for_me,
    'wishlistFulfillPending', v_wishlist_fulfill_pending
  );
end $$;

-- ---------------------------------------------------------------------------
-- 4. Shared delete cleanup for memories/adventures/* & memories/bucket/* (§1.5)
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: remove own" on storage.objects;
create policy "memories+voice: remove own" on storage.objects for delete to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and (
      owner_id = auth.uid()::text
      or (
        bucket_id = 'voice'
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or (
            coalesce((storage.foldername(name))[1], '') = 'capsules'
            and (storage.foldername(name))[2] = auth.uid()::text
          )
        )
      )
      or (
        bucket_id = 'memories'
        and coalesce((storage.foldername(name))[1], '') in (
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures'
        )
        and (storage.foldername(name))[2] = auth.uid()::text
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'adventures'
        and public.is_member()
        and not exists (
          select 1 from public.adventure_ideas ai where ai.photo_path = name
        )
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'bucket'
        and public.is_member()
        and not exists (
          select 1 from public.bucket_places bp where bp.photo_path = name
        )
      )
    )
    and (
      coalesce((storage.foldername(name))[1], '') <> 'capsules'
      or not exists (
        select 1 from public.capsules c
         where (c.photo_path = name or c.voice_path = name)
           and (c.unlock_at <= now() or c.created_at < now() - interval '30 minutes')
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Lock direct goals progress/target/stage/completed_at updates (§1.6)
-- ---------------------------------------------------------------------------
create or replace function public.goals_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    new.target := greatest(1, least(100, coalesce(new.target, 1)));
    if current_user = 'authenticated' then
      new.progress := 0;
      new.stage := 0;
      new.completed_at := null;
    else
      new.progress := greatest(0, least(new.target, coalesce(new.progress, 0)));
      new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
      new.completed_at := case when new.progress >= new.target then coalesce(new.completed_at, now()) else null end;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if coalesce(current_setting('olc.goal_water', true), '0') <> '1'
       and (
         new.progress is distinct from old.progress
         or new.target is distinct from old.target
         or new.stage is distinct from old.stage
         or new.completed_at is distinct from old.completed_at
       ) then
      raise exception 'Use water_goal() to update goal progress.';
    end if;
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.target := greatest(1, least(100, coalesce(new.target, old.target)));
  new.progress := greatest(0, least(new.target, coalesce(new.progress, old.progress)));

  if old.completed_at is not null then
    new.progress := greatest(old.progress, new.progress);
    new.completed_at := old.completed_at;
  else
    new.completed_at := case when new.progress >= new.target then now() else null end;
  end if;
  new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
  return new;
end $$;

drop trigger if exists goals_guard on public.goals;
create trigger goals_guard before insert or update on public.goals
  for each row execute function public.goals_guard();

create or replace function public.water_goal(p_goal_id uuid) returns public.goals
  language plpgsql security definer set search_path = public as
$$
declare
  v_row public.goals%rowtype;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_row from public.goals where id = p_goal_id for update;
  if not found then
    raise exception 'Goal not found.';
  end if;
  if v_row.completed_at is not null or v_row.progress >= v_row.target then
    return v_row;
  end if;

  perform set_config('olc.goal_water', '1', true);
  begin
    update public.goals
       set progress = least(target, progress + 1)
     where id = v_row.id
     returning * into v_row;
  exception when others then
    perform set_config('olc.goal_water', '0', true);
    raise;
  end;
  perform set_config('olc.goal_water', '0', true);

  return v_row;
end $$;

-- Preserve 0005 selfie_after_change() verbatim while setting olc.goal_water = '1'.
create or replace function public.selfie_after_change() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  p record;
  newly_both boolean := false;
begin
  if old.status <> 'confirmed' and new.status = 'confirmed' then
    perform public.award_stars(new.author_id, 15, 'selfie_confirmed', 'selfies', new.id);
    perform public.award_stars(new.confirmed_by, 5, 'selfie_confirm_review', 'selfies', new.id);
    perform public.emit_event('selfie_confirmed', new.confirmed_by,
      jsonb_build_object('day', new.day, 'author_id', new.author_id, 'reaction', new.reaction));

    -- Both people confirmed today: bonus stars, the pet's daily meal, and a water drop for the garden.
    if (select count(distinct s.author_id)
          from public.selfies s
          join public.profiles pr on pr.id = s.author_id
         where s.day = new.day and s.status = 'confirmed') = 2 then
      for p in select id from public.profiles loop
        if public.award_stars(p.id, 10, 'show_up_both', 'selfies_day:' || new.day::text, null) then
          newly_both := true;
        end if;
      end loop;

      if newly_both then
        perform public.pet_settle(true);
        update public.pet_state
           set fullness = least(100, fullness + 35),
               happiness = least(100, happiness + 15),
               sleepiness = greatest(0, sleepiness - 10),
               last_fed_at = now()
         where id is not null;
        perform public.emit_event('pet_fed', new.confirmed_by,
          jsonb_build_object('source', 'selfies', 'day', new.day));

        -- Goals Garden (safe when there are no goals yet).
        perform set_config('olc.goal_water', '1', true);
        begin
          update public.goals
             set progress = least(target, progress + 1),
                 stage = least(4, floor((least(target, progress + 1)::numeric / greatest(1, target)) * 4)::int),
                 completed_at = case when progress + 1 >= target then coalesce(completed_at, now()) else completed_at end
           where completed_at is null;
        exception when others then
          perform set_config('olc.goal_water', '0', true);
          raise;
        end;
        perform set_config('olc.goal_water', '0', true);
      end if;
    end if;

    perform public.evaluate_room_unlocks();

  elsif old.status <> 'retry' and new.status = 'retry' and auth.uid() is not null then
    perform public.emit_event('selfie_retry', auth.uid(),
      jsonb_build_object('day', new.day, 'author_id', new.author_id));
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Mode A & Mode B safe explicit privileges + PostgREST schema reload
-- ---------------------------------------------------------------------------
revoke execute on function
  public.award_stars_capped(uuid, int, text, text, uuid, int),
  public.quiz_answers_events_trg(),
  public.this_or_that_choices_events_trg(),
  public.goals_guard(),
  public.goals_events_trg(),
  public.bucket_places_events_trg(),
  public.adventure_ideas_events_trg(),
  public.wishlist_items_delete_guard(),
  public.selfie_after_change()
from public, anon, authenticated;

revoke execute on function
  public.water_goal(uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz)
from public, anon;

grant execute on function
  public.water_goal(uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
