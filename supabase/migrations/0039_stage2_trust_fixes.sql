-- =============================================================================
-- 0039: Stage 2 — Trust Fixes (C-04, C-06, C-09, C-12)
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0038.
--
-- Includes:
--   1. (C-04) Guarded private Realtime authorization policies on realtime.messages
--             for topic 'corner-live' (broadcast & presence, members only).
--   2. (C-06) Shared public.show_up_streak_in_range(p_from, p_to) helper +
--             updated year_in_review() and first_month_recap() using the same
--             forgiving 1-grace-day-per-ISO-week streak logic, adding
--             days_showed_up, and counting only BOTH-confirmed selfie days.
--   3. (C-09) quiz_answers.verdict column + set_quiz_verdict() RPC (subject-only).
--   4. (C-12) playlist_items events_feed insert/delete triggers.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. (C-04) Private Realtime channel policies (guarded for plain Postgres CI)
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists "corner-live: members receive" on realtime.messages;
    create policy "corner-live: members receive" on realtime.messages
      for select to authenticated
      using (
        realtime.topic() = 'corner-live'
        and public.is_member()
        and extension in ('broadcast', 'presence')
      );

    drop policy if exists "corner-live: members send" on realtime.messages;
    create policy "corner-live: members send" on realtime.messages
      for insert to authenticated
      with check (
        realtime.topic() = 'corner-live'
        and public.is_member()
        and extension in ('broadcast', 'presence')
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. (C-06) Shared forgiving streak calculator for any date range
-- ---------------------------------------------------------------------------
create or replace function public.show_up_streak_in_range(
  p_from date default null,
  p_to date default null
) returns int
  language plpgsql stable security definer set search_path = public as
$$
declare
  all_both_days date[];
  first_day date;
  end_day date;
  d date;
  wk text;
  used_weeks text[];
  pending_weeks text[];
  v_walk int := 0;
  v_best int := 0;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  select array_agg(x.day order by x.day asc) into all_both_days
    from (
      select s.day
        from public.selfies s
        join public.profiles p on p.id = s.author_id
       where s.status = 'confirmed'
         and (p_from is null or s.day >= p_from)
         and (p_to is null or s.day <= p_to)
       group by s.day
      having count(distinct s.author_id) = 2
    ) x;

  if all_both_days is null then
    return 0;
  end if;

  first_day := all_both_days[1];
  foreach end_day in array all_both_days loop
    v_walk := 0;
    used_weeks := '{}';
    pending_weeks := '{}';
    d := end_day;
    while d >= first_day loop
      if d = any (all_both_days) then
        v_walk := v_walk + 1;
        used_weeks := used_weeks || pending_weeks;
        pending_weeks := '{}';
      else
        wk := to_char(d, 'IYYY-IW');
        if wk = any (used_weeks) or wk = any (pending_weeks) then
          exit;
        end if;
        pending_weeks := array_append(pending_weeks, wk);
      end if;
      d := d - 1;
    end loop;
    if v_walk > v_best then
      v_best := v_walk;
    end if;
  end loop;

  return v_best;
end $$;

create or replace function public.first_month_recap() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_start date;
  v_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_hugs int := 0;
  v_top_mood text := null;
  v_fav_note jsonb := null;
  v_best_streak int := 0;
  v_days_showed_up int := 0;
  v_selfie_days int := 0;
  v_saved_id uuid := null;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select start_date into v_start from public.app_settings limit 1;
  if v_start is null then
    return null;
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_end := (v_start + interval '1 month')::date;
  v_from := (v_start::timestamp at time zone v_tz);
  v_to := (v_end::timestamp at time zone v_tz);

  select count(*)::int into v_hugs
    from public.feelings f
   where f.type <> 'care-package'
     and f.created_at >= v_from
     and f.created_at < v_to;

  select m.orb_color into v_top_mood
    from public.moods m
   where m.day >= v_start
     and m.day < v_end
     and m.orb_color is not null
     and char_length(btrim(m.orb_color)) > 0
   group by m.orb_color
   order by count(*) desc, m.orb_color asc
   limit 1;

  select jsonb_build_object(
    'id', n.id,
    'author_id', n.author_id,
    'body', n.body,
    'created_at', n.created_at
  ) into v_fav_note
    from public.notes n
   where n.kind = 'sweet'
     and n.is_draft = false
     and n.deleted_at is null
     and char_length(btrim(n.body)) > 0
     and n.created_at >= v_from
     and n.created_at < v_to
   order by char_length(btrim(n.body)) desc, n.created_at asc, n.id asc
   limit 1;

  -- C-06: Best streak matches show_up_streak_summary() exactly.
  v_best_streak := public.show_up_streak_in_range(v_start, v_end - 1);

  select count(*)::int into v_selfie_days
    from (
      select s.day
        from public.selfies s
       where s.status = 'confirmed'
         and s.day >= v_start
         and s.day < v_end
       group by s.day
      having count(distinct s.author_id) >= 2
    ) both_days;

  with active_days as (
    select distinct d from (
      select s.day as d from public.selfies s where s.status = 'confirmed' and s.day >= v_start and s.day < v_end
      union
      select m.day as d from public.moods m where m.day >= v_start and m.day < v_end
      union
      select (n.created_at at time zone v_tz)::date as d
        from public.notes n
       where n.deleted_at is null and n.is_draft = false
         and n.created_at >= v_from and n.created_at < v_to
      union
      select (qa.created_at at time zone v_tz)::date as d
        from public.question_answers qa
       where qa.created_at >= v_from and qa.created_at < v_to
      union
      select (f.created_at at time zone v_tz)::date as d
        from public.feelings f
       where f.type <> 'care-package'
         and f.created_at >= v_from and f.created_at < v_to
    ) u
    where d >= v_start and d < v_end
  )
  select count(*)::int into v_days_showed_up from active_days;

  select te.id into v_saved_id
    from public.timeline_events te
   where te.deleted_at is null
     and te.title = 'Our First Month Together'
     and te.event_date = v_end
   order by te.created_at asc
   limit 1;

  return jsonb_build_object(
    'start_date', v_start,
    'recap_date', v_end,
    'hugs_count', v_hugs,
    'top_mood', v_top_mood,
    'favorite_note', v_fav_note,
    'best_streak', v_best_streak,
    'days_showed_up', v_days_showed_up,
    'selfie_days', v_selfie_days,
    'saved_timeline_id', v_saved_id
  );
end $$;

create or replace function public.year_in_review(
  p_year int default null
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_start date;
  v_current_year int;
  v_year int;
  v_start_year int;
  v_day_start date;
  v_day_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_sweet_notes int := 0;
  v_wishes_fulfilled int := 0;
  v_gratitude int := 0;
  v_feelings int := 0;
  v_top_feeling text := null;
  v_selfie_days int := 0;
  v_best_streak int := 0;
  v_days_showed_up int := 0;
  v_top_mood text := null;
  v_letters_opened int := 0;
  v_capsules_opened int := 0;
  v_voice_notes int := 0;
  v_timeline int := 0;
  v_corkboard int := 0;
  v_places_visited int := 0;
  v_adventures_done int := 0;
  v_goals_bloomed int := 0;
  v_stars_earned bigint := 0;
  v_badges_earned int := 0;
  v_playlist_songs int := 0;
  v_fav_note jsonb := null;
  v_saved_id uuid := null;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  select start_date into v_start from public.app_settings limit 1;
  v_current_year := extract(year from (now() at time zone v_tz))::int;
  v_year := coalesce(p_year, v_current_year);
  if v_year < 2000 or v_year > 2100 then
    raise exception 'Year must be between 2000 and 2100.';
  end if;

  v_start_year := extract(year from coalesce(v_start, (now() at time zone v_tz)::date))::int;
  v_day_start := make_date(v_year, 1, 1);
  v_day_end := make_date(v_year + 1, 1, 1);
  v_from := (v_day_start::timestamp at time zone v_tz);
  v_to := (v_day_end::timestamp at time zone v_tz);

  select count(*)::int into v_sweet_notes
    from public.notes n
   where n.kind = 'sweet'
     and n.is_draft = false
     and n.deleted_at is null
     and n.created_at >= v_from
     and n.created_at < v_to;

  select count(*)::int into v_wishes_fulfilled
    from public.notes n
   where n.kind = 'wish'
     and n.status = 'resolved'
     and n.is_draft = false
     and n.deleted_at is null
     and coalesce(n.resolved_at, n.created_at) >= v_from
     and coalesce(n.resolved_at, n.created_at) < v_to;

  select count(*)::int into v_gratitude
    from public.gratitude_items g
   where g.created_at >= v_from
     and g.created_at < v_to;

  select count(*)::int into v_feelings
    from public.feelings f
   where f.type <> 'care-package'
     and f.created_at >= v_from
     and f.created_at < v_to;

  select f.type into v_top_feeling
    from public.feelings f
   where f.type <> 'care-package'
     and f.created_at >= v_from
     and f.created_at < v_to
   group by f.type
   order by count(*) desc, f.type asc
   limit 1;

  -- C-06: Only count days where BOTH selfies were confirmed.
  select count(*)::int into v_selfie_days
    from (
      select s.day
        from public.selfies s
       where s.status = 'confirmed'
         and s.day >= v_day_start
         and s.day < v_day_end
       group by s.day
      having count(distinct s.author_id) >= 2
    ) both_days;

  select m.orb_color into v_top_mood
    from public.moods m
   where m.day >= v_day_start
     and m.day < v_day_end
     and m.orb_color is not null
     and char_length(btrim(m.orb_color)) > 0
   group by m.orb_color
   order by count(*) desc, m.orb_color asc
   limit 1;

  -- C-06: Exact same forgiving streak logic as show_up_streak_summary().
  v_best_streak := public.show_up_streak_in_range(v_day_start, v_day_end - 1);

  with active_days as (
    select distinct d from (
      select s.day as d from public.selfies s
       where s.status = 'confirmed' and s.day >= v_day_start and s.day < v_day_end
      union
      select m.day as d from public.moods m
       where m.day >= v_day_start and m.day < v_day_end
      union
      select (n.created_at at time zone v_tz)::date as d from public.notes n
       where n.is_draft = false and n.deleted_at is null
         and n.created_at >= v_from and n.created_at < v_to
      union
      select (qa.created_at at time zone v_tz)::date as d from public.question_answers qa
       where qa.created_at >= v_from and qa.created_at < v_to
      union
      select (f.created_at at time zone v_tz)::date as d from public.feelings f
       where f.type <> 'care-package'
         and f.created_at >= v_from and f.created_at < v_to
    ) u
    where d >= v_day_start and d < v_day_end
  )
  select count(*)::int into v_days_showed_up from active_days;

  select count(*)::int into v_letters_opened
    from public.letters l
   where l.opened_at is not null
     and l.opened_at >= v_from
     and l.opened_at < v_to;

  select count(*)::int into v_capsules_opened
    from public.capsules c
   where c.unlock_at <= now()
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) is not null
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) >= v_from
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) < v_to;

  select count(*)::int into v_voice_notes
    from public.voice_notes vn
   where vn.created_at >= v_from
     and vn.created_at < v_to;

  select count(*)::int into v_timeline
    from public.timeline_events te
   where te.deleted_at is null
     and te.event_date >= v_day_start
     and te.event_date < v_day_end;

  select count(*)::int into v_corkboard
    from public.corkboard_items ci
   where ci.deleted_at is null
     and ci.created_at >= v_from
     and ci.created_at < v_to;

  select count(*)::int into v_places_visited
    from public.bucket_places bp
   where bp.status = 'visited'
     and coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date) >= v_day_start
     and coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date) < v_day_end;

  select count(*)::int into v_adventures_done
    from public.adventure_ideas ai
   where ai.status = 'done'
     and coalesce(ai.done_on, (ai.created_at at time zone v_tz)::date) >= v_day_start
     and coalesce(ai.done_on, (ai.created_at at time zone v_tz)::date) < v_day_end;

  select count(*)::int into v_goals_bloomed
    from public.goals gl
   where gl.completed_at is not null
     and gl.completed_at >= v_from
     and gl.completed_at < v_to;

  select coalesce(sum(sl.amount), 0)::bigint into v_stars_earned
    from public.star_ledger sl
   where sl.created_at >= v_from
     and sl.created_at < v_to;

  select count(*)::int into v_badges_earned
    from public.badges_earned be
   where be.earned_at >= v_from
     and be.earned_at < v_to;

  select count(*)::int into v_playlist_songs
    from public.playlist_items pi
   where pi.created_at >= v_from
     and pi.created_at < v_to;

  select jsonb_build_object(
    'id', n.id,
    'author_id', n.author_id,
    'body', n.body,
    'created_at', n.created_at
  ) into v_fav_note
    from public.notes n
   where n.kind = 'sweet'
     and n.is_draft = false
     and n.deleted_at is null
     and char_length(btrim(n.body)) > 0
     and n.created_at >= v_from
     and n.created_at < v_to
   order by char_length(btrim(n.body)) desc, n.created_at asc, n.id asc
   limit 1;

  select te.id into v_saved_id
    from public.timeline_events te
   where te.title = 'Our ' || v_year::text || ' in Review'
     and te.deleted_at is null
   order by te.created_at asc
   limit 1;

  return jsonb_build_object(
    'year', v_year,
    'current_year', v_current_year,
    'start_year', v_start_year,
    'sweet_notes_count', v_sweet_notes,
    'wishes_fulfilled_count', v_wishes_fulfilled,
    'gratitude_count', v_gratitude,
    'feelings_count', v_feelings,
    'top_feeling', v_top_feeling,
    'selfie_days', v_selfie_days,
    'best_streak', v_best_streak,
    'days_showed_up', v_days_showed_up,
    'top_mood', v_top_mood,
    'letters_opened', v_letters_opened,
    'capsules_opened', v_capsules_opened,
    'voice_notes_count', v_voice_notes,
    'timeline_count', v_timeline,
    'corkboard_count', v_corkboard,
    'places_visited', v_places_visited,
    'adventures_done', v_adventures_done,
    'goals_bloomed', v_goals_bloomed,
    'stars_earned', v_stars_earned,
    'badges_earned', v_badges_earned,
    'playlist_songs', v_playlist_songs,
    'favorite_note', v_fav_note,
    'saved_timeline_id', v_saved_id
  );
end $$;

-- ---------------------------------------------------------------------------
-- 3. (C-09) Quiz verdict column & subject-only RPC
-- ---------------------------------------------------------------------------
alter table public.quiz_answers
  add column if not exists verdict text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'quiz_answers_verdict_check'
  ) then
    alter table public.quiz_answers
      add constraint quiz_answers_verdict_check
      check (verdict is null or verdict in ('yes', 'close', 'no'));
  end if;
end $$;

create or replace function public.quiz_answers_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.answered_by := coalesce(auth.uid(), new.answered_by);
    new.verdict := null;
    if not exists (select 1 from public.profiles where id = new.about_id) then
      raise exception 'Quiz subject must be one of the two members.';
    end if;

    if new.about_id = new.answered_by then
      new.answer := btrim(coalesce(new.answer, ''));
      if char_length(new.answer) = 0 then
        raise exception 'Please write your answer before submitting.';
      end if;
      new.guess := null;
    else
      new.guess := btrim(coalesce(new.guess, ''));
      if char_length(new.guess) = 0 then
        raise exception 'Please write your guess before submitting.';
      end if;
      new.answer := null;
    end if;
    return new;
  end if;

  if current_setting('olc.quiz_verdict', true) = '1'
     and current_user <> 'authenticated' then
    new.question_id := old.question_id;
    new.about_id := old.about_id;
    new.answered_by := old.answered_by;
    new.answer := old.answer;
    new.guess := old.guess;
    return new;
  end if;

  if current_user = 'authenticated' then
    raise exception 'Quiz answers are locked once submitted.';
  end if;
  return new;
end $$;

create or replace function public.set_quiz_verdict(
  p_question uuid,
  p_about uuid,
  p_verdict text
) returns public.quiz_answers
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_updated public.quiz_answers%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  if v_me <> p_about then
    raise exception 'Only the person this question is about can decide.';
  end if;
  if p_verdict not in ('yes', 'close', 'no') then
    raise exception 'Invalid verdict.';
  end if;

  if not exists (
    select 1 from public.quiz_answers
     where question_id = p_question and about_id = p_about and answered_by = p_about
  ) then
    raise exception 'Both answers are needed first.';
  end if;

  if not exists (
    select 1 from public.quiz_answers
     where question_id = p_question and about_id = p_about and answered_by <> p_about
  ) then
    raise exception 'Both answers are needed first.';
  end if;

  perform set_config('olc.quiz_verdict', '1', true);
  update public.quiz_answers
     set verdict = p_verdict
   where question_id = p_question
     and about_id = p_about
     and answered_by <> p_about
   returning * into v_updated;
  perform set_config('olc.quiz_verdict', '0', true);

  return v_updated;
end $$;

-- ---------------------------------------------------------------------------
-- 4. (C-12) Playlist events_feed triggers
-- ---------------------------------------------------------------------------
create or replace function public.playlist_items_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  perform public.emit_event(
    'playlist_added',
    new.created_by,
    jsonb_build_object(
      'playlist_id', new.id,
      'title', new.title,
      'artist', new.artist
    )
  );
  return null;
end $$;

create or replace function public.playlist_items_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'playlist_added'
     and payload->>'playlist_id' = old.id::text;
  return null;
end $$;

drop trigger if exists playlist_items_events on public.playlist_items;
create trigger playlist_items_events after insert on public.playlist_items
  for each row execute function public.playlist_items_events_trg();

drop trigger if exists playlist_items_cleanup_events on public.playlist_items;
create trigger playlist_items_cleanup_events after delete on public.playlist_items
  for each row execute function public.playlist_items_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 5. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.quiz_answers_guard(),
  public.playlist_items_events_trg(),
  public.playlist_items_cleanup_events_trg()
from public, anon, authenticated;

revoke execute on function
  public.show_up_streak_in_range(date, date),
  public.first_month_recap(),
  public.year_in_review(int),
  public.set_quiz_verdict(uuid, uuid, text)
from public, anon;

grant execute on function
  public.show_up_streak_in_range(date, date),
  public.first_month_recap(),
  public.year_in_review(int),
  public.set_quiz_verdict(uuid, uuid, text)
to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
