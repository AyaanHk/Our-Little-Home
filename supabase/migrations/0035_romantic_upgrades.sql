-- =============================================================================
-- 0035: Stage 4 Romantic Upgrades (v0.8.8 — R1, R2, R5, R8, R10)
-- Run ONCE in a new SQL query after 0001-0034 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0034.
--
-- Includes:
--   1. (R1) public.anniversary_first_notes() RPC (surviving non-draft sweet notes)
--   2. (R2) public.goodnight_tucks table (RLS member-only SELECT, Realtime)
--           + public.tuck_partner_in(p_night_day date default null) RPC (quiet, 1/person/night)
--           + public.snapshot_goodnight(p_day date) merged into get_corner_snapshot()
--   3. (R5) public.complete_daily_surprise_dare(p_surprise_id uuid) RPC
--   4. (R8) public.first_month_recap() & public.save_first_month_to_timeline() RPCs
--           (DB-side aggregation + advisory-locked single-entry timeline save)
--   5. (R10) public.letters.seal_initial column (nullable 1-2 chars) + letters_guard() preserve
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. (R1) public.anniversary_first_notes()
--    Returns each member's first surviving non-draft 'sweet' note (never drafts/deleted).
-- ---------------------------------------------------------------------------
create or replace function public.anniversary_first_notes() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_out jsonb;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'author_id', first_n.author_id,
    'body', first_n.body,
    'created_at', first_n.created_at
  ) order by first_n.created_at asc), '[]'::jsonb)
    into v_out
    from (
      select distinct on (n.author_id)
        n.author_id,
        n.body,
        n.created_at
      from public.notes n
      where n.deleted_at is null
        and n.is_draft = false
        and n.kind = 'sweet'
        and char_length(btrim(n.body)) > 0
      order by n.author_id, n.created_at asc, n.id asc
    ) first_n;

  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- 2. (R2) Goodnight tucks table, quiet RPC, Realtime, and snapshot helper
-- ---------------------------------------------------------------------------
create table if not exists public.goodnight_tucks (
  id uuid primary key default gen_random_uuid(),
  night_day date not null,
  from_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  to_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint goodnight_tucks_once_per_night unique (night_day, from_id),
  constraint goodnight_tucks_not_self check (from_id <> to_id)
);

create index if not exists goodnight_tucks_night_idx
  on public.goodnight_tucks (night_day desc, created_at desc);

alter table public.goodnight_tucks enable row level security;

drop policy if exists "goodnight_tucks: member read" on public.goodnight_tucks;
create policy "goodnight_tucks: member read" on public.goodnight_tucks
  for select to authenticated
  using (public.is_member());

revoke all on table public.goodnight_tucks from public, anon, authenticated;
grant select on table public.goodnight_tucks to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'goodnight_tucks'
     ) then
    execute 'alter publication supabase_realtime add table public.goodnight_tucks';
  end if;
end $$;

create or replace function public.tuck_partner_in(
  p_night_day date default null
) returns public.goodnight_tucks
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_tz text := 'UTC';
  v_local_now timestamp;
  v_local_today date;
  v_day date;
  v_row public.goodnight_tucks%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select p.id into v_other
    from public.profiles p
   where p.id <> v_me
   order by p.created_at asc
   limit 1;

  if v_other is null then
    raise exception 'No partner profile found yet.';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_local_now := now() at time zone v_tz;
  v_local_today := v_local_now::date;

  if p_night_day is null then
    if extract(hour from v_local_now) < 6 then
      v_day := v_local_today - 1;
    else
      v_day := v_local_today;
    end if;
  else
    if p_night_day < (v_local_today - 2) or p_night_day > (v_local_today + 1) then
      raise exception 'Night date is out of range.';
    end if;
    v_day := p_night_day;
  end if;

  insert into public.goodnight_tucks (night_day, from_id, to_id)
    values (v_day, v_me, v_other)
    on conflict (night_day, from_id) do nothing;

  select * into v_row
    from public.goodnight_tucks
   where night_day = v_day
     and from_id = v_me;

  return v_row;
end $$;

create or replace function public.snapshot_goodnight(
  p_day date
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_rows jsonb;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', gt.id,
    'night_day', gt.night_day,
    'from_id', gt.from_id,
    'to_id', gt.to_id,
    'created_at', gt.created_at
  ) order by gt.created_at desc), '[]'::jsonb)
    into v_rows
    from public.goodnight_tucks gt
   where gt.night_day >= (p_day - 2)
     and gt.night_day <= (p_day + 1);

  return jsonb_build_object('goodnightTucks', v_rows);
end $$;

create or replace function public.get_corner_snapshot(
  p_day date,
  p_now timestamptz default now(),
  p_since timestamptz default (now() - interval '24 hours'),
  p_question_id uuid default null,
  p_week_start date default null,
  p_star_since timestamptz default null
) returns jsonb
  language plpgsql
  security invoker
  set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_now timestamptz := now();
  v_since timestamptz := now() - interval '24 hours';
  v_notes_seen timestamptz;
  v_question_id uuid := p_question_id;
  v_moods jsonb;
  v_today_selfies jsonb;
  v_answers jsonb;
  v_pet jsonb;
  v_total_stars bigint;
  v_room_unlocks jsonb;
  v_streak_summary jsonb;
  v_week_selfies jsonb := null;
  v_week_stars jsonb := null;
  v_week_feelings_count int := null;
  v_surprise jsonb;
  v_notes_count int;
  v_latest_partner_note_at timestamptz;
  v_events jsonb;
  v_reach_out jsonb;
  v_memories jsonb;
  v_play_adventures jsonb;
  v_surprises jsonb;
  v_goodnight jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  select seen_at into v_notes_seen
    from public.module_seen
   where user_id = v_me and module_key = 'daily_notes';

  select coalesce(jsonb_agg(jsonb_build_object(
    'author_id', m.author_id,
    'orb_color', m.orb_color,
    'orb_shape', m.orb_shape,
    'note', m.note,
    'weather', m.weather,
    'battery', m.battery,
    'battery_note', m.battery_note
  )), '[]'::jsonb)
    into v_moods
    from public.moods m
   where m.day = p_day;

  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
    into v_today_selfies
    from public.selfies s
   where s.day = p_day;

  if v_question_id is null then
    begin
      select tq.question_id
        into v_question_id
        from public.todays_question(p_day) tq
       limit 1;
    exception when others then
      v_question_id := null;
    end;
  end if;

  if v_question_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('author_id', qa.author_id)), '[]'::jsonb)
      into v_answers
      from public.question_answers qa
     where qa.question_id = v_question_id;
  else
    v_answers := '[]'::jsonb;
  end if;

  select to_jsonb(p_row)
    into v_pet
    from (
      select id, name, species, fullness, happiness, sleepiness, level, xp,
             last_fed_at, last_pet_at, last_played_at, accessories
        from public.pet_state
       limit 1
    ) p_row;

  v_total_stars := coalesce(public.star_total(), 0);

  select coalesce(jsonb_agg(to_jsonb(ru)), '[]'::jsonb)
    into v_room_unlocks
    from public.room_unlocks ru;

  v_streak_summary := public.show_up_streak_summary();

  if p_week_start is not null and p_star_since is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'author_id', s.author_id,
      'day', s.day,
      'status', s.status,
      'reaction', s.reaction
    )), '[]'::jsonb)
      into v_week_selfies
      from public.selfies s
     where s.day >= p_week_start
       and s.day <= p_day;

    select coalesce(jsonb_agg(jsonb_build_object('amount', sl.amount)), '[]'::jsonb)
      into v_week_stars
      from public.star_ledger sl
     where sl.created_at >= p_star_since;

    select count(*)::int
      into v_week_feelings_count
      from public.feelings f
     where f.type <> 'care-package'
       and f.created_at >= p_star_since;
  end if;

  select jsonb_build_object('content', ds.content)
    into v_surprise
    from public.daily_surprises ds
   where ds.day = p_day
   limit 1;

  select count(*)::int
    into v_notes_count
    from public.notes n
   where n.author_id <> v_me
     and n.is_draft = false
     and n.deleted_at is null
     and n.created_at > coalesce(v_notes_seen, v_since);

  select max(n.created_at)
    into v_latest_partner_note_at
    from public.notes n
   where n.author_id <> v_me
     and n.is_draft = false
     and n.deleted_at is null;

  select coalesce(jsonb_agg(to_jsonb(ef) order by ef.created_at desc), '[]'::jsonb)
    into v_events
    from (
      select id, type, actor_id, payload, created_at
        from public.events_feed
       where type <> 'capsule_sealed'
       order by created_at desc
       limit 8
    ) ef;

  v_reach_out := public.snapshot_reach_out(v_me, v_now, v_since);
  v_memories := public.snapshot_memories(v_me, p_day, v_tz, v_now);
  v_play_adventures := public.snapshot_play_adventures(v_me, p_day, v_now);
  v_surprises := public.snapshot_surprises(v_me, p_day, v_now);
  v_goodnight := public.snapshot_goodnight(p_day);

  return jsonb_build_object(
    'moods', v_moods,
    'todaySelfies', v_today_selfies,
    'todayQuestionId', v_question_id,
    'answers', v_answers,
    'pet', v_pet,
    'totalStars', v_total_stars,
    'roomUnlocks', v_room_unlocks,
    'streakSummary', v_streak_summary,
    'weekSelfies', v_week_selfies,
    'weekStars', v_week_stars,
    'weekFeelingsCount', v_week_feelings_count,
    'surprise', v_surprise,
    'recentNotes', v_notes_count,
    'latestPartnerNoteAt', v_latest_partner_note_at,
    'events', v_events
  ) || v_reach_out || v_memories || v_play_adventures || v_surprises || v_goodnight;
end $$;

-- ---------------------------------------------------------------------------
-- 3. (R5) complete_daily_surprise_dare(p_surprise_id uuid)
--    Idempotently appends auth.uid() to content->'completed_by' on challenge rows.
-- ---------------------------------------------------------------------------
create or replace function public.complete_daily_surprise_dare(
  p_surprise_id uuid
) returns public.daily_surprises
  language plpgsql security definer set search_path = public as
$$
declare
  v_me text := auth.uid()::text;
  v_row public.daily_surprises%rowtype;
  v_completed jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_row
    from public.daily_surprises
   where id = p_surprise_id
   for update;

  if not found or v_row.kind <> 'challenge' then
    raise exception 'Dare surprise not found.';
  end if;

  v_completed := case
    when jsonb_typeof(v_row.content->'completed_by') = 'array' then v_row.content->'completed_by'
    else '[]'::jsonb
  end;

  if not (v_completed ? v_me) then
    update public.daily_surprises
       set content = jsonb_set(
         coalesce(content, '{}'::jsonb),
         '{completed_by}',
         v_completed || jsonb_build_array(v_me),
         true
       )
     where id = p_surprise_id
     returning * into v_row;
  end if;

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 4. (R8) Our First Month recap (DB-side aggregate) & single-entry timeline save
-- ---------------------------------------------------------------------------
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

  -- Best consecutive active day run within the first month [v_start, v_end).
  with active_days as (
    select distinct d from (
      select s.day as d from public.selfies s where s.day >= v_start and s.day < v_end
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
  ),
  grouped as (
    select d, d - (row_number() over (order by d))::int as grp
      from active_days
  )
  select coalesce(max(cnt), 0)::int into v_best_streak
    from (
      select count(*) as cnt from grouped group by grp
    ) runs;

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
    'saved_timeline_id', v_saved_id
  );
end $$;

create or replace function public.save_first_month_to_timeline() returns public.timeline_events
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_recap jsonb;
  v_end date;
  v_existing public.timeline_events%rowtype;
  v_hugs int;
  v_streak int;
  v_mood text;
  v_quote text;
  v_desc text;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  -- Serialize simultaneous clicks so strictly ONE timeline row is ever created.
  perform pg_advisory_xact_lock(hashtext('olc_first_month_timeline'));

  v_recap := public.first_month_recap();
  if v_recap is null then
    raise exception 'Start date is not set yet.';
  end if;

  v_end := (v_recap->>'recap_date')::date;

  select * into v_existing
    from public.timeline_events te
   where te.deleted_at is null
     and te.title = 'Our First Month Together'
     and te.event_date = v_end
   order by te.created_at asc
   limit 1;

  if found then
    return v_existing;
  end if;

  v_hugs := coalesce((v_recap->>'hugs_count')::int, 0);
  v_streak := coalesce((v_recap->>'best_streak')::int, 0);
  v_mood := nullif(btrim(coalesce(v_recap->>'top_mood', '')), '');
  v_quote := nullif(btrim(coalesce(v_recap->'favorite_note'->>'body', '')), '');

  v_desc := format(
    '%s moments of warmth sent, %s-day best streak%s.',
    v_hugs,
    v_streak,
    case when v_mood is not null then format(', favorite mood color: %s', v_mood) else '' end
  );

  if v_quote is not null then
    v_desc := left(v_desc || E'\n\n“' || left(split_part(v_quote, E'\n', 1), 160) || '”', 980);
  end if;

  insert into public.timeline_events (created_by, title, event_date, emoji, description)
    values (v_me, 'Our First Month Together', v_end, '💗', v_desc)
    returning * into v_existing;

  return v_existing;
end $$;

-- ---------------------------------------------------------------------------
-- 5. (R10) public.letters.seal_initial + preserve on UPDATE in letters_guard()
-- ---------------------------------------------------------------------------
alter table public.letters
  add column if not exists seal_initial text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'letters_seal_initial_len'
  ) then
    alter table public.letters
      add constraint letters_seal_initial_len
      check (seal_initial is null or char_length(btrim(seal_initial)) between 1 and 2);
  end if;
end $$;

create or replace function public.letters_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    if new.seal_initial is not null then
      new.seal_initial := nullif(btrim(new.seal_initial), '');
    end if;
    if auth.uid() is not null then
      new.notified_at := null;
      if new.deliver_at is null or new.deliver_at < now() - interval '5 minutes' then
        raise exception 'Delivery time cannot be in the past.';
      end if;
    end if;
    if new.photo_path is not null and new.photo_path not like 'letters/' || new.from_id::text || '/%' then
      raise exception 'A letter photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.body := old.body;
    new.photo_path := old.photo_path;
    new.stationery := old.stationery;
    new.deliver_at := old.deliver_at;
    new.open_together := old.open_together;
    new.notified_at := old.notified_at;
    new.seal_initial := old.seal_initial;
    new.created_at := old.created_at;

    if old.deliver_at > now() then
      raise exception 'That letter has not arrived yet.';
    end if;
    if old.opened_at is not null and new.opened_at is null then
      raise exception 'An opened letter cannot be sealed again.';
    end if;
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif new.opened_at is not null then
      new.opened_at := now();
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.letters_guard()
from public, anon, authenticated;

revoke execute on function
  public.anniversary_first_notes(),
  public.tuck_partner_in(date),
  public.snapshot_goodnight(date),
  public.complete_daily_surprise_dare(uuid),
  public.first_month_recap(),
  public.save_first_month_to_timeline(),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
from public, anon;

grant execute on function
  public.anniversary_first_notes(),
  public.tuck_partner_in(date),
  public.snapshot_goodnight(date),
  public.complete_daily_surprise_dare(uuid),
  public.first_month_recap(),
  public.save_first_month_to_timeline(),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
