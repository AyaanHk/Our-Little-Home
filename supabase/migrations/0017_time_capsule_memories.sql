-- =============================================================================
-- 0017: Time Capsule & Memories hardening, storage sealing, Realtime & snapshot
-- Run ONCE in a new SQL query after 0001-0016 (choose "Run with RLS").
-- Nothing active is deleted. Single atomic transaction, safe and idempotent.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Harden public.capsules
-- ---------------------------------------------------------------------------
alter table public.capsules
  add column if not exists title text;

alter table public.capsules
  drop constraint if exists capsules_title_len,
  add constraint capsules_title_len check (
    title is null or char_length(btrim(title)) between 1 and 80
  );

alter table public.capsules
  drop constraint if exists capsules_body_len,
  add constraint capsules_body_len check (
    body is null or char_length(body) <= 4000
  );

alter table public.capsules
  drop constraint if exists capsules_has_content,
  add constraint capsules_has_content check (
    nullif(btrim(coalesce(body, '')), '') is not null
    or photo_path is not null
    or voice_path is not null
  );

create index if not exists capsules_unlock_idx
  on public.capsules (unlock_at desc);

create or replace function public.capsules_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    if auth.uid() is not null then
      new.notified_at := null;
      if new."to" <> 'self' and (new.unlock_at is null or new.unlock_at < now() - interval '5 minutes') then
        raise exception 'Unlock time cannot be in the past.';
      end if;
    end if;
    if new.photo_path is not null and new.photo_path not like 'capsules/' || new.author_id::text || '/%' then
      raise exception 'A capsule photo must be uploaded to your own folder.';
    end if;
    if new.voice_path is not null and new.voice_path not like 'capsules/' || new.author_id::text || '/%' then
      raise exception 'A capsule voice note must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.author_id := old.author_id;
    new."to" := old."to";
    new.title := old.title;
    new.body := old.body;
    new.photo_path := old.photo_path;
    new.voice_path := old.voice_path;
    new.unlock_at := old.unlock_at;
    new.created_at := old.created_at;
    new.notified_at := old.notified_at;

    if old.unlock_at > now() then
      raise exception 'That capsule is still sealed.';
    end if;
    if old.opened_at is not null and new.opened_at is null then
      raise exception 'An opened capsule cannot be sealed again.';
    end if;
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif new.opened_at is not null then
      new.opened_at := now();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists capsules_guard on public.capsules;
create trigger capsules_guard before insert or update on public.capsules
  for each row execute function public.capsules_guard();

create or replace function public.capsules_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if tg_op = 'INSERT' then
    -- Award 15 stars (capped at 2/local day). Never emit sealed content to events_feed.
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.author_id;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.author_id
       and reason = 'capsule_sealed'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 2 then
      perform public.award_stars(new.author_id, 15, 'capsule_sealed', 'capsules', new.id);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.opened_at is null and new.opened_at is not null and new."to" <> 'self' then
      perform public.emit_event(
        'capsule_unlocked',
        coalesce(auth.uid(), new.author_id),
        jsonb_build_object('capsule_id', new.id, 'title', new.title)
      );
    end if;
  end if;
  return null;
end $$;

drop trigger if exists capsules_events on public.capsules;
create trigger capsules_events after insert or update on public.capsules
  for each row execute function public.capsules_events_trg();

create or replace function public.capsules_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'capsule_unlocked'
     and payload->>'capsule_id' = old.id::text;
  return null;
end $$;

drop trigger if exists capsules_cleanup_events on public.capsules;
create trigger capsules_cleanup_events after delete on public.capsules
  for each row execute function public.capsules_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 2. Harden public.timeline_events
-- ---------------------------------------------------------------------------
alter table public.timeline_events
  drop constraint if exists timeline_title_len,
  add constraint timeline_title_len check (
    char_length(btrim(title)) between 1 and 80
  );

alter table public.timeline_events
  drop constraint if exists timeline_emoji_len,
  add constraint timeline_emoji_len check (
    emoji is null or char_length(emoji) <= 16
  );

alter table public.timeline_events
  drop constraint if exists timeline_desc_len,
  add constraint timeline_desc_len check (
    description is null or char_length(description) <= 1000
  );

alter table public.timeline_events
  drop constraint if exists timeline_date_min,
  add constraint timeline_date_min check (
    event_date >= date '1900-01-01'
  );

create index if not exists timeline_events_date_idx
  on public.timeline_events (event_date desc)
  where deleted_at is null;

drop policy if exists "members read" on public.timeline_events;
create policy "members read" on public.timeline_events for select to authenticated
  using (public.is_member() and (deleted_at is null or created_by = auth.uid()));

create or replace function public.timeline_events_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.deleted_at := null;
    if new.photo_path is not null and new.photo_path not like 'timeline/' || new.created_by::text || '/%' then
      raise exception 'A timeline photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.deleted_at is distinct from old.deleted_at and old.created_by is distinct from auth.uid() then
      raise exception 'Only the person who added this milestone can remove it.';
    end if;
    if new.photo_path is distinct from old.photo_path
       and new.photo_path is not null
       and new.photo_path not like 'timeline/' || auth.uid()::text || '/%' then
      raise exception 'A timeline photo must be uploaded to your own folder.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists timeline_events_guard on public.timeline_events;
create trigger timeline_events_guard before insert or update on public.timeline_events
  for each row execute function public.timeline_events_guard();

create or replace function public.timeline_events_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  perform public.emit_event(
    'timeline_event',
    new.created_by,
    jsonb_build_object('timeline_id', new.id, 'title', new.title, 'emoji', new.emoji)
  );

  if new.created_by is not null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.created_by;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.created_by
       and reason = 'timeline_event'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 3 then
      perform public.award_stars(new.created_by, 10, 'timeline_event', 'timeline_events', new.id);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists timeline_events_events on public.timeline_events;
create trigger timeline_events_events after insert on public.timeline_events
  for each row execute function public.timeline_events_events_trg();

create or replace function public.timeline_events_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'DELETE' or (old.deleted_at is null and new.deleted_at is not null) then
    delete from public.events_feed
     where type = 'timeline_event'
       and payload->>'timeline_id' = old.id::text;
  end if;
  return null;
end $$;

drop trigger if exists timeline_events_cleanup_events on public.timeline_events;
create trigger timeline_events_cleanup_events after update or delete on public.timeline_events
  for each row execute function public.timeline_events_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 3. Harden public.corkboard_items
-- ---------------------------------------------------------------------------
alter table public.corkboard_items
  drop constraint if exists corkboard_caption_len,
  add constraint corkboard_caption_len check (
    caption is null or char_length(caption) <= 140
  );

alter table public.corkboard_items
  drop constraint if exists corkboard_x_range,
  add constraint corkboard_x_range check (x between 0 and 100);

alter table public.corkboard_items
  drop constraint if exists corkboard_y_range,
  add constraint corkboard_y_range check (y between 0 and 100);

alter table public.corkboard_items
  drop constraint if exists corkboard_rotation_range,
  add constraint corkboard_rotation_range check (rotation between -45 and 45);

alter table public.corkboard_items
  drop constraint if exists corkboard_z_range,
  add constraint corkboard_z_range check (z between 0 and 1000);

alter table public.corkboard_items
  drop constraint if exists corkboard_stickers_array,
  add constraint corkboard_stickers_array check (jsonb_typeof(stickers) = 'array');

drop policy if exists "members read" on public.corkboard_items;
create policy "members read" on public.corkboard_items for select to authenticated
  using (public.is_member() and (deleted_at is null or created_by = auth.uid()));

create or replace function public.corkboard_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.deleted_at := null;
    if new.photo_path is null or new.photo_path not like 'corkboard/' || new.created_by::text || '/%' then
      raise exception 'A corkboard photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.photo_path := old.photo_path;
    if new.deleted_at is distinct from old.deleted_at and old.created_by is distinct from auth.uid() then
      raise exception 'Only the person who pinned this photo can remove it.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists corkboard_items_guard on public.corkboard_items;
create trigger corkboard_items_guard before insert or update on public.corkboard_items
  for each row execute function public.corkboard_items_guard();

create or replace function public.corkboard_items_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  perform public.emit_event(
    'corkboard_pin',
    new.created_by,
    jsonb_build_object('corkboard_id', new.id)
  );

  if new.created_by is not null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.created_by;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.created_by
       and reason = 'corkboard_pin'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 5 then
      perform public.award_stars(new.created_by, 5, 'corkboard_pin', 'corkboard_items', new.id);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists corkboard_items_events on public.corkboard_items;
create trigger corkboard_items_events after insert on public.corkboard_items
  for each row execute function public.corkboard_items_events_trg();

create or replace function public.corkboard_items_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'DELETE' or (old.deleted_at is null and new.deleted_at is not null) then
    delete from public.events_feed
     where type = 'corkboard_pin'
       and payload->>'corkboard_id' = old.id::text;
  end if;
  return null;
end $$;

drop trigger if exists corkboard_items_cleanup_events on public.corkboard_items;
create trigger corkboard_items_cleanup_events after update or delete on public.corkboard_items
  for each row execute function public.corkboard_items_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 4. Storage policy updates (storage.objects)
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in ('capsules', 'letters', 'notes', 'timeline', 'corkboard')
      or (
        coalesce((storage.foldername(name))[1], '') = 'capsules'
        and exists (select 1 from public.capsules c where c.photo_path = name or c.voice_path = name)
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'letters'
        and exists (select 1 from public.letters l where l.photo_path = name)
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'notes'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.notes n
             where n.photo_path = name
               and not n.is_draft
               and n.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'timeline'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.timeline_events te
             where te.photo_path = name
               and te.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'corkboard'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.corkboard_items ci
             where ci.photo_path = name
               and ci.deleted_at is null
          )
        )
      )
    )
  );

drop policy if exists "memories+voice: upload" on storage.objects;
create policy "memories+voice: upload" on storage.objects for insert to authenticated
  with check (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      (
        bucket_id = 'memories'
        and (
          coalesce((storage.foldername(name))[1], '') not in ('notes', 'letters', 'capsules', 'timeline', 'corkboard')
          or (storage.foldername(name))[2] = auth.uid()::text
        )
      )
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
    )
  );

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
        and coalesce((storage.foldername(name))[1], '') in ('notes', 'letters', 'capsules', 'timeline', 'corkboard')
        and (storage.foldername(name))[2] = auth.uid()::text
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Update get_corner_snapshot() backwards-compatibly (adds onThisDayCount + capsule title/"to")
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
  v_tz text := 'UTC';
  v_target_dom int := extract(day from p_day)::int;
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
  v_on_this_day_count int := 0;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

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
    'title', c.title,
    'to', c."to",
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

  v_on_this_day_count :=
    (select count(*)::int
       from public.selfies s
      where s.status = 'confirmed'
        and s.day < p_day
        and extract(day from s.day)::int = v_target_dom)
    + (select count(*)::int
         from public.notes n
        where n.is_draft = false
          and n.deleted_at is null
          and (n.created_at at time zone v_tz)::date < p_day
          and extract(day from (n.created_at at time zone v_tz)::date)::int = v_target_dom)
    + (select count(*)::int
         from public.timeline_events te
        where te.deleted_at is null
          and te.event_date < p_day
          and extract(day from te.event_date)::int = v_target_dom)
    + (select count(*)::int
         from public.question_answers qa
        where (qa.created_at at time zone v_tz)::date < p_day
          and extract(day from (qa.created_at at time zone v_tz)::date)::int = v_target_dom);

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
    'upcomingCapsules', v_upcoming_capsules,
    'onThisDayCount', v_on_this_day_count
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6. Supabase Realtime & REPLICA IDENTITY FULL for Phase 6 tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['capsules', 'timeline_events', 'corkboard_items'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

alter table public.capsules replica identity full;
alter table public.timeline_events replica identity full;
alter table public.corkboard_items replica identity full;

-- ---------------------------------------------------------------------------
-- 7. Explicit privileges & PostgREST schema reload
-- ---------------------------------------------------------------------------
revoke execute on function
  public.capsules_guard(),
  public.capsules_events_trg(),
  public.capsules_cleanup_events_trg(),
  public.timeline_events_guard(),
  public.timeline_events_events_trg(),
  public.timeline_events_cleanup_events_trg(),
  public.corkboard_items_guard(),
  public.corkboard_items_events_trg(),
  public.corkboard_items_cleanup_events_trg()
from public, anon, authenticated;

revoke execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) from public, anon;
grant execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
