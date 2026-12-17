-- =============================================================================
-- 0015: Phase 5 Audit & Polish + Experience Upgrades (version 0.5.10)
-- Run ONCE in Supabase SQL Editor -> New query -> Run (choose "Run with RLS").
-- Single atomic transaction, safe and idempotent on live databases.
--
-- Includes:
--   1. Dedicated owner-only public.push_subscriptions table (RLS + host CHECK
--      + max 10 devices/user + zero-data-loss migration from profiles)
--   2. Due-time notification tracking (letters.notified_at, capsules.notified_at)
--      + partial indexes for notify-due Edge Function
--   3. letters.open_together ("Open together" presence-gated letters)
--   4. voice_notes.listened_at & play_count + mark_voice_note_played() RPC
--   5. todays_question() skips already-answered questions (prevents duplicates)
--   6. get_corner_snapshot() uses server now(), returns open_together,
--      listened_at, play_count, weekFeelingsCount & totalFeelingsCount
--   7. Explicit Mode A & Mode B REVOKE/GRANT hygiene + schema reload
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Owner-only push_subscriptions table (replaces shared profiles column)
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint),
  constraint push_subscriptions_endpoint_valid check (
    char_length(endpoint) between 1 and 2048
    and endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
  ),
  constraint push_subscriptions_keys_valid check (
    char_length(p256dh) between 1 and 256
    and char_length(auth_key) between 1 and 128
  )
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions: read own" on public.push_subscriptions;
create policy "push_subscriptions: read own" on public.push_subscriptions
  for select to authenticated
  using (public.is_member() and user_id = auth.uid());

drop policy if exists "push_subscriptions: insert own" on public.push_subscriptions;
create policy "push_subscriptions: insert own" on public.push_subscriptions
  for insert to authenticated
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists "push_subscriptions: update own" on public.push_subscriptions;
create policy "push_subscriptions: update own" on public.push_subscriptions
  for update to authenticated
  using (public.is_member() and user_id = auth.uid())
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists "push_subscriptions: delete own" on public.push_subscriptions;
create policy "push_subscriptions: delete own" on public.push_subscriptions
  for delete to authenticated
  using (public.is_member() and user_id = auth.uid());

create or replace function public.push_subscriptions_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_count int;
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.user_id := auth.uid();
      select count(*) into v_count
        from public.push_subscriptions
       where user_id = auth.uid()
         and endpoint <> new.endpoint;
      if v_count >= 10 then
        raise exception 'Too many subscribed devices (max 10).';
      end if;
    else
      new.user_id := old.user_id;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists push_subscriptions_guard on public.push_subscriptions;
create trigger push_subscriptions_guard before insert or update on public.push_subscriptions
  for each row execute function public.push_subscriptions_guard();

-- Backfill any valid existing subscriptions from profiles.push_subscriptions
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
select
  p.id,
  elem->>'endpoint',
  elem->'keys'->>'p256dh',
  elem->'keys'->>'auth'
from public.profiles p
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(p.push_subscriptions) = 'array' then p.push_subscriptions else '[]'::jsonb end
) elem
where coalesce(elem->>'endpoint', '') ~ '^https://(fcm\.googleapis\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
  and char_length(coalesce(elem->>'endpoint', '')) between 1 and 2048
  and char_length(coalesce(elem->'keys'->>'p256dh', '')) between 1 and 256
  and char_length(coalesce(elem->'keys'->>'auth', '')) between 1 and 128
on conflict (user_id, endpoint) do nothing;

-- Clear legacy JSONB column and revoke client writes to it (SELECT stays safe for profiles.*)
update public.profiles
   set push_subscriptions = '[]'::jsonb
 where push_subscriptions <> '[]'::jsonb;

revoke update (push_subscriptions) on public.profiles from authenticated;

revoke all on public.push_subscriptions from public, anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Due-time notification tracking + "Open together" letters
-- ---------------------------------------------------------------------------
alter table public.letters
  add column if not exists notified_at timestamptz,
  add column if not exists open_together boolean not null default false;

alter table public.capsules
  add column if not exists notified_at timestamptz;

create index if not exists letters_due_notify_idx
  on public.letters (deliver_at)
  where notified_at is null;

create index if not exists capsules_due_notify_idx
  on public.capsules (unlock_at)
  where notified_at is null;

create or replace function public.letters_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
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
-- 3. Voice notes: listened_at, play_count & mark_voice_note_played() RPC
-- ---------------------------------------------------------------------------
alter table public.voice_notes
  add column if not exists listened_at timestamptz,
  add column if not exists play_count int not null default 0;

alter table public.voice_notes
  drop constraint if exists voice_notes_play_count_valid,
  add constraint voice_notes_play_count_valid check (play_count >= 0 and play_count <= 10000);

create or replace function public.voice_notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.storage_path is null or new.storage_path not like new.from_id::text || '/%' then
      raise exception 'A voice note must be uploaded to your own folder.';
    end if;
    if new.duration_s is null or new.duration_s < 1 or new.duration_s > 60 then
      raise exception 'Voice notes can be between 1 and 60 seconds.';
    end if;
    if auth.uid() is not null then
      new.listened_at := null;
      new.play_count := 0;
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.storage_path := old.storage_path;
    new.duration_s := old.duration_s;
    new.caption := old.caption;
    new.created_at := old.created_at;
    if coalesce(current_setting('olc.voice_play', true), '0') <> '1' then
      new.listened_at := old.listened_at;
      new.play_count := old.play_count;
    end if;
  end if;
  return new;
end $$;

create or replace function public.mark_voice_note_played(p_note uuid) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_to uuid;
  v_listened timestamptz;
  v_count int;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select to_id into v_to from public.voice_notes where id = p_note;
  if not found or v_to <> v_me then
    raise exception 'Voice note not found.';
  end if;

  perform set_config('olc.voice_play', '1', true);
  update public.voice_notes
     set listened_at = coalesce(listened_at, now()),
         play_count = least(play_count + 1, 10000)
   where id = p_note
     and to_id = v_me
   returning listened_at, play_count into v_listened, v_count;
  perform set_config('olc.voice_play', '0', true);

  return jsonb_build_object('listened_at', v_listened, 'play_count', v_count);
end $$;

-- ---------------------------------------------------------------------------
-- 4. todays_question(): skip questions that already have answers
-- ---------------------------------------------------------------------------
create or replace function public.todays_question(p_day date)
  returns table (question_id uuid, question_text text, category text)
  language plpgsql security definer set search_path = public as
$$
#variable_conflict use_column
declare picked uuid;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  if not exists (select 1 from public.daily_question_assignments a where a.date = p_day) then
    select q.id into picked
      from public.questions q
     where not exists (select 1 from public.daily_question_assignments a where a.question_id = q.id)
       and not exists (select 1 from public.question_answers qa where qa.question_id = q.id)
     order by random()
     limit 1;

    if picked is null then
      select q.id into picked
        from public.questions q
        left join public.daily_question_assignments a on a.question_id = q.id
       group by q.id
       order by max(a.date) nulls first, random()
       limit 1;
    end if;

    if picked is not null then
      insert into public.daily_question_assignments (date, question_id)
      values (p_day, picked)
      on conflict (date) do nothing;
    end if;
  end if;

  return query
    select q.id, q.text, q.category
      from public.daily_question_assignments a
      join public.questions q on q.id = a.question_id
     where a.date = p_day;
end $$;

-- ---------------------------------------------------------------------------
-- 5. get_corner_snapshot(): use server now() + add new fields in the same 1 RPC
-- ---------------------------------------------------------------------------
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
  v_now timestamptz := now();
  v_since timestamptz := now() - interval '24 hours';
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
  v_total_feelings_count int := 0;
  v_surprise jsonb;
  v_unseen_feelings jsonb;
  v_recent_feelings jsonb;
  v_letters jsonb;
  v_promises jsonb;
  v_voice_notes jsonb;
  v_capsules jsonb;
  v_notes_count int;
  v_events jsonb;
  v_upcoming_letters jsonb;
  v_upcoming_capsules jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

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

  select count(*)::int
    into v_total_feelings_count
    from public.feelings f
   where f.type <> 'care-package';

  select jsonb_build_object('content', ds.content)
    into v_surprise
    from public.daily_surprises ds
   where ds.day = p_day
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'type', f.type)), '[]'::jsonb)
    into v_unseen_feelings
    from public.feelings f
   where f.to_id = v_me
     and f.seen_at is null;

  select coalesce(jsonb_agg(to_jsonb(f_row) order by f_row.created_at desc), '[]'::jsonb)
    into v_recent_feelings
    from (
      select id, from_id, type, item, note, created_at, seen_at
        from public.feelings
       where to_id = v_me
       order by created_at desc
       limit 10
    ) f_row;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'from_id', l.from_id,
    'deliver_at', l.deliver_at,
    'open_together', l.open_together
  ) order by l.deliver_at desc), '[]'::jsonb)
    into v_letters
    from public.letters l
   where l.to_id = v_me
     and l.opened_at is null
     and l.deliver_at <= v_now;

  select coalesce(jsonb_agg(to_jsonb(pr) order by pr.created_at desc), '[]'::jsonb)
    into v_promises
    from (
      select id, from_id, title, created_at, expires_at
        from public.promises
       where to_id = v_me
         and redeemed_at is null
       order by created_at desc
       limit 20
    ) pr;

  select coalesce(jsonb_agg(to_jsonb(vn) order by vn.created_at desc), '[]'::jsonb)
    into v_voice_notes
    from (
      select id, from_id, duration_s, caption, created_at, listened_at, play_count
        from public.voice_notes
       where to_id = v_me
         and created_at >= v_since
       order by created_at desc
       limit 5
    ) vn;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'author_id', c.author_id,
    'unlock_at', c.unlock_at,
    'opened_at', c.opened_at
  )), '[]'::jsonb)
    into v_capsules
    from public.capsules c
   where c.unlock_at <= v_now;

  select count(*)::int
    into v_notes_count
    from public.notes n
   where n.author_id <> v_me
     and n.is_draft = false
     and n.deleted_at is null
     and n.created_at >= v_since;

  select coalesce(jsonb_agg(to_jsonb(ef) order by ef.created_at desc), '[]'::jsonb)
    into v_events
    from (
      select id, type, actor_id, payload, created_at
        from public.events_feed
       order by created_at desc
       limit 8
    ) ef;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ul.id,
    'from_id', ul.from_id,
    'deliver_at', ul.deliver_at
  )), '[]'::jsonb)
    into v_upcoming_letters
    from public.upcoming_letters() ul;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', uc.id,
    'author_id', uc.author_id,
    'unlock_at', uc.unlock_at
  )), '[]'::jsonb)
    into v_upcoming_capsules
    from public.upcoming_capsules() uc;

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
    'totalFeelingsCount', v_total_feelings_count,
    'surprise', v_surprise,
    'unseenFeelings', v_unseen_feelings,
    'recentFeelings', v_recent_feelings,
    'letters', v_letters,
    'promises', v_promises,
    'voiceNotes', v_voice_notes,
    'capsules', v_capsules,
    'recentNotes', v_notes_count,
    'events', v_events,
    'upcomingLetters', v_upcoming_letters,
    'upcomingCapsules', v_upcoming_capsules
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6. Explicit Mode A & Mode B privilege hygiene + PostgREST schema reload
-- ---------------------------------------------------------------------------
revoke execute on function
  public.push_subscriptions_guard(),
  public.letters_guard(),
  public.voice_notes_guard()
from public, anon, authenticated;

revoke execute on function public.mark_voice_note_played(uuid) from public, anon;
grant execute on function public.mark_voice_note_played(uuid) to authenticated, service_role;

revoke execute on function public.todays_question(date) from public, anon;
grant execute on function public.todays_question(date) to authenticated, service_role;

revoke execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) from public, anon;
grant execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
