-- =============================================================================
-- 0008: Phase 4 Audit Implementation & Polish (version 0.4.1)
-- Run ONCE in a new SQL query after 0001-0007 (choose "Run with RLS").
-- Nothing active is deleted. If anything fails, nothing is changed (single transaction).
--
-- Includes:
--   1. public.star_total()             -- server-side star sum (avoids 1000-row API cap)
--   2. public.show_up_streak_summary() -- unified streak source of truth (+ show_up_streak_days())
--   3. Timezone-aware interact_pet()   -- daily pet star limits use profiles.timezone
--   4. Daily star caps (5/local day)   -- notes & gratitude items keyed on profiles.timezone
--   5. pet_name 24-char CHECK          -- matches client 24-char limit on app_settings & pet_state
--   6. profiles.weather_window         -- per-person live local weather opt-in & location
--
-- Phase 5 (Reach Out) prep reminder:
--   When adding new feeling types ('miss-you', 'kiss', 'call-me') in Phase 5, extend
--   public.feelings' feelings_type_valid CHECK constraint (0004) in lockstep with
--   FEELINGS in src/lib/feed.ts so new feeling types are never silently skipped.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. star_total(): server-side sum of star_ledger (never hits 1000-row cap)
-- ---------------------------------------------------------------------------
create or replace function public.star_total() returns bigint
  language plpgsql stable security definer set search_path = public as
$$
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  return coalesce((select sum(amount)::bigint from public.star_ledger), 0);
end $$;

-- ---------------------------------------------------------------------------
-- 2. Unified Show Up streak summary (single source of truth for server & app)
-- ---------------------------------------------------------------------------
create or replace function public.show_up_streak_summary() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  cutoff date;
  all_both_days date[];
  active_both_days date[];
  first_day date;
  d date;
  end_day date;
  v_current int := 0;
  v_best int := 0;
  v_walk int;
  wk text;
  used_weeks text[] := '{}';
  pending_weeks text[] := '{}';
  pending_days date[] := '{}';
  v_grace_days date[] := '{}';
  v_grace_used boolean := false;
  v_recent jsonb := '[]'::jsonb;
  v_kind text;
  i int;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  if (select count(*) from public.profiles) < 2 then
    select coalesce(min((now() at time zone p.timezone)::date), (now() at time zone 'utc')::date)
      into cutoff
      from public.profiles p;
    for i in reverse 13..0 loop
      v_recent := v_recent || jsonb_build_array(
        jsonb_build_object('day', (cutoff - i)::text, 'kind', 'open')
      );
    end loop;
    return jsonb_build_object(
      'current', 0,
      'best', 0,
      'graceUsedThisWeek', false,
      'graceDays', '[]'::jsonb,
      'totalBothDays', 0,
      'activeCutoff', cutoff::text,
      'recentDays', v_recent
    );
  end if;

  select min((now() at time zone p.timezone)::date) into cutoff from public.profiles p;

  select array_agg(x.day order by x.day asc) into all_both_days
    from (
      select s.day
        from public.selfies s
        join public.profiles p on p.id = s.author_id
       where s.status = 'confirmed'
       group by s.day
      having count(distinct s.author_id) = 2
    ) x;

  if all_both_days is null then
    for i in reverse 13..0 loop
      v_recent := v_recent || jsonb_build_array(
        jsonb_build_object('day', (cutoff - i)::text, 'kind', 'open')
      );
    end loop;
    return jsonb_build_object(
      'current', 0,
      'best', 0,
      'graceUsedThisWeek', false,
      'graceDays', '[]'::jsonb,
      'totalBothDays', 0,
      'activeCutoff', cutoff::text,
      'recentDays', v_recent
    );
  end if;

  -- Active both-confirmed days up to cutoff
  select array_agg(x order by x asc) into active_both_days
    from unnest(all_both_days) as x
   where x <= cutoff;

  if active_both_days is not null then
    first_day := active_both_days[1];
    d := cutoff;
    if not (d = any (active_both_days)) then
      d := d - 1;  -- today is still open: never counted as a miss
    end if;

    while d >= first_day loop
      if d = any (active_both_days) then
        v_current := v_current + 1;
        used_weeks := used_weeks || pending_weeks;
        v_grace_days := v_grace_days || pending_days;
        pending_weeks := '{}';
        pending_days := '{}';
      else
        wk := to_char(d, 'IYYY-IW');
        if wk = any (used_weeks) or wk = any (pending_weeks) then
          exit;
        end if;
        pending_weeks := array_append(pending_weeks, wk);
        pending_days := array_append(pending_days, d);
      end if;
      d := d - 1;
    end loop;

    v_grace_used := to_char(cutoff, 'IYYY-IW') = any (used_weeks);
  end if;

  -- Sort grace days ascending
  select coalesce(array_agg(g order by g asc), '{}') into v_grace_days from unnest(v_grace_days) as g;

  -- Compute all-time best streak across all confirmed pairs
  v_best := v_current;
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

  -- Build 14-day ribbon ending at cutoff
  for i in reverse 13..0 loop
    d := cutoff - i;
    if d = any (all_both_days) then
      v_kind := 'both';
    elsif d = any (v_grace_days) then
      v_kind := 'grace';
    else
      v_kind := 'open';
    end if;
    v_recent := v_recent || jsonb_build_array(
      jsonb_build_object('day', d::text, 'kind', v_kind)
    );
  end loop;

  return jsonb_build_object(
    'current', v_current,
    'best', v_best,
    'graceUsedThisWeek', v_grace_used,
    'graceDays', coalesce((select jsonb_agg(g::text order by g asc) from unnest(v_grace_days) as g), '[]'::jsonb),
    'totalBothDays', coalesce(array_length(all_both_days, 1), 0),
    'activeCutoff', cutoff::text,
    'recentDays', v_recent
  );
end $$;

-- Keep show_up_streak_days() backed by the exact same server logic.
create or replace function public.show_up_streak_days() returns int
  language plpgsql stable security definer set search_path = public as
$$
begin
  return coalesce((public.show_up_streak_summary()->>'current')::int, 0);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Timezone-aware interact_pet(): daily star limits use profiles.timezone
-- ---------------------------------------------------------------------------
create or replace function public.interact_pet(p_action text) returns public.pet_state
  language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid();
  my_tz text;
  local_day text;
  result public.pet_state;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_action is null or p_action not in ('feed_snack', 'pet', 'play', 'tuck_in') then
    raise exception 'That is not something we can do with the pet.';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into my_tz from public.profiles where id = me;
  my_tz := coalesce(my_tz, 'UTC');
  local_day := ((now() at time zone my_tz)::date)::text;

  if p_action = 'feed_snack' then
    perform public.pet_settle(true);
    update public.pet_state
       set fullness = least(100, fullness + 25),
           happiness = least(100, happiness + 6),
           last_fed_at = now()
     where id is not null;
    -- Stars (and the feed item) once per person per local day.
    if public.award_stars(me, 5, 'pet_fed_snack', 'day:' || local_day, null) then
      perform public.emit_event('pet_fed', me, jsonb_build_object('source', 'snack'));
    end if;

  elsif p_action = 'pet' then
    perform public.pet_settle(false);
    update public.pet_state
       set happiness = least(100, happiness + 8),
           last_pet_at = now()
     where id is not null;
    perform public.award_stars(me, 2, 'pet_cuddle', 'day:' || local_day, null);

  elsif p_action = 'play' then
    perform public.pet_settle(false);
    update public.pet_state
       set happiness = least(100, happiness + 12),
           sleepiness = least(100, sleepiness + 8),
           last_played_at = now()
     where id is not null;
    perform public.award_stars(me, 5, 'pet_play', 'day:' || local_day, null);

  else  -- tuck_in
    update public.pet_state
       set sleepiness = greatest(0, sleepiness - 20),
           happiness = least(100, happiness + 5)
     where id is not null;
  end if;

  perform public.evaluate_room_unlocks();
  select * into result from public.pet_state limit 1;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Daily star caps (5 per local day per person) for notes & gratitude items
-- ---------------------------------------------------------------------------
create or replace function public.note_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if new.deleted_at is null and not new.is_draft and (tg_op = 'INSERT' or old.is_draft) then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.author_id;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.author_id
       and reason = 'note'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 5 then
      perform public.award_stars(new.author_id, 5, 'note', 'notes', new.id);
    end if;
  end if;
  return null;
end $$;

create or replace function public.gratitude_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.author_id;
  v_tz := coalesce(v_tz, 'UTC');
  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*) into v_today_count
    from public.star_ledger
   where user_id = new.author_id
     and reason = 'gratitude'
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < 5 then
    perform public.award_stars(new.author_id, 5, 'gratitude', 'gratitude_items', new.id);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 5. DB CHECK constraint for pet_name (max 24 chars, non-empty)
-- ---------------------------------------------------------------------------
update public.app_settings
   set pet_name = coalesce(nullif(left(btrim(pet_name), 24), ''), 'Biscuit')
 where char_length(pet_name) > 24 or char_length(btrim(pet_name)) = 0;

update public.pet_state
   set name = coalesce(nullif(left(btrim(name), 24), ''), 'Biscuit')
 where char_length(name) > 24 or char_length(btrim(name)) = 0;

alter table public.app_settings
  drop constraint if exists app_settings_pet_name_len,
  add constraint app_settings_pet_name_len
    check (char_length(btrim(pet_name)) >= 1 and char_length(pet_name) <= 24);

alter table public.pet_state
  drop constraint if exists pet_state_name_len,
  add constraint pet_state_name_len
    check (char_length(btrim(name)) >= 1 and char_length(name) <= 24);

-- ---------------------------------------------------------------------------
-- 6. Per-person live local weather opt-in & location on public.profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists weather_window jsonb not null default '{"enabled": false}'::jsonb;

alter table public.profiles
  drop constraint if exists profiles_weather_window_object,
  add constraint profiles_weather_window_object check (jsonb_typeof(weather_window) = 'object');

grant update (weather_window) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Explicit privileges (REVOKE from PUBLIC & anon, GRANT only as required)
-- ---------------------------------------------------------------------------
revoke execute on function public.note_stars_trg(), public.gratitude_stars_trg()
  from public, anon, authenticated;

revoke execute on function
  public.star_total(),
  public.show_up_streak_summary(),
  public.show_up_streak_days(),
  public.interact_pet(text)
  from public, anon;

grant execute on function
  public.star_total(),
  public.show_up_streak_summary(),
  public.show_up_streak_days(),
  public.interact_pet(text)
  to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
