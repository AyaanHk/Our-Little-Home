-- =============================================================================
-- 0022: Phase 6 Audit Hardening (C3, C4, S1, S4, S7, S8, ownership & storage)
-- Run ONCE in Supabase SQL Editor -> New query -> Run (with RLS).
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0021.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Capsules: per-recipient notified_a_at/notified_b_at (C3)
--              & per-person opened_a_at/opened_b_at (C4)
-- ---------------------------------------------------------------------------
alter table public.capsules
  add column if not exists notified_a_at timestamptz,
  add column if not exists notified_b_at timestamptz,
  add column if not exists opened_a_at timestamptz,
  add column if not exists opened_b_at timestamptz;

-- Backfill from legacy single-column timestamps without overwriting newer values.
update public.capsules
   set notified_a_at = coalesce(notified_a_at, notified_at)
 where notified_at is not null
   and ("to" in ('a', 'both') or ("to" = 'self' and exists (
     select 1 from public.profiles p where p.id = capsules.author_id and p.role = 'a'
   )));

update public.capsules
   set notified_b_at = coalesce(notified_b_at, notified_at)
 where notified_at is not null
   and ("to" in ('b', 'both') or ("to" = 'self' and exists (
     select 1 from public.profiles p where p.id = capsules.author_id and p.role = 'b'
   )));

update public.capsules
   set opened_a_at = coalesce(opened_a_at, opened_at)
 where opened_at is not null
   and ("to" in ('a', 'both') or ("to" = 'self' and exists (
     select 1 from public.profiles p where p.id = capsules.author_id and p.role = 'a'
   )));

update public.capsules
   set opened_b_at = coalesce(opened_b_at, opened_at)
 where opened_at is not null
   and ("to" in ('b', 'both') or ("to" = 'self' and exists (
     select 1 from public.profiles p where p.id = capsules.author_id and p.role = 'b'
   )));

grant update (opened_a_at, opened_b_at) on public.capsules to authenticated;

create or replace function public.capsules_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_editing_content boolean;
  v_role text;
  v_want_open boolean;
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    new.opened_a_at := null;
    new.opened_b_at := null;
    if auth.uid() is not null then
      new.notified_at := null;
      new.notified_a_at := null;
      new.notified_b_at := null;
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
    new.created_at := old.created_at;
    new.notified_at := old.notified_at;
    new.notified_a_at := old.notified_a_at;
    new.notified_b_at := old.notified_b_at;

    v_editing_content := (
      new."to" is distinct from old."to"
      or new.title is distinct from old.title
      or new.body is distinct from old.body
      or new.photo_path is distinct from old.photo_path
      or new.voice_path is distinct from old.voice_path
      or new.unlock_at is distinct from old.unlock_at
    );

    if v_editing_content then
      if old.author_id is distinct from auth.uid() then
        raise exception 'Only the sender can edit a sealed capsule.';
      end if;
      if old.opened_at is not null
         or old.opened_a_at is not null
         or old.opened_b_at is not null
         or old.unlock_at <= now() then
        raise exception 'Unlocked capsules can no longer be edited.';
      end if;
      if old.created_at < now() - interval '30 minutes' then
        raise exception 'The 30-minute edit window has closed.';
      end if;
      if new."to" <> 'self' and (new.unlock_at is null or new.unlock_at < now() - interval '5 minutes') then
        raise exception 'Unlock time cannot be in the past.';
      end if;
      if new.photo_path is not null and new.photo_path not like 'capsules/' || old.author_id::text || '/%' then
        raise exception 'A capsule photo must be uploaded to your own folder.';
      end if;
      if new.voice_path is not null and new.voice_path not like 'capsules/' || old.author_id::text || '/%' then
        raise exception 'A capsule voice note must be uploaded to your own folder.';
      end if;
      new.opened_at := old.opened_at;
      new.opened_a_at := old.opened_a_at;
      new.opened_b_at := old.opened_b_at;
      return new;
    end if;

    if old.unlock_at > now() then
      raise exception 'That capsule is still sealed.';
    end if;

    -- Prevent re-sealing any already-opened state.
    if (old.opened_at is not null and new.opened_at is null)
       or (old.opened_a_at is not null and new.opened_a_at is null)
       or (old.opened_b_at is not null and new.opened_b_at is null) then
      raise exception 'An opened capsule cannot be sealed again.';
    end if;

    v_role := public.my_role();

    -- Enforce recipient-only unsealing (C4).
    if old."to" = 'self' and auth.uid() is distinct from old.author_id then
      raise exception 'Only the intended recipient can unseal this capsule.';
    end if;
    if old."to" in ('a', 'b') and v_role is distinct from old."to" then
      raise exception 'Only the intended recipient can unseal this capsule.';
    end if;

    v_want_open := (
      (old.opened_at is null and new.opened_at is not null)
      or (v_role = 'a' and old.opened_a_at is null and new.opened_a_at is not null)
      or (v_role = 'b' and old.opened_b_at is null and new.opened_b_at is not null)
    );

    -- Each person can only stamp their own opened_*_at column.
    if v_role = 'a' then
      new.opened_b_at := old.opened_b_at;
      new.opened_a_at := case
        when old.opened_a_at is not null then old.opened_a_at
        when v_want_open then now()
        else null
      end;
    elsif v_role = 'b' then
      new.opened_a_at := old.opened_a_at;
      new.opened_b_at := case
        when old.opened_b_at is not null then old.opened_b_at
        when v_want_open then now()
        else null
      end;
    else
      raise exception 'Only a member can unseal a capsule.';
    end if;

    -- Shared opened_at is stamped once BOTH have opened (for 'both') or immediately (for single-recipient).
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif old."to" = 'both' then
      new.opened_at := case
        when new.opened_a_at is not null and new.opened_b_at is not null then now()
        else null
      end;
    elsif new.opened_a_at is not null or new.opened_b_at is not null then
      new.opened_at := now();
    else
      new.opened_at := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.capsules_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
  v_newly_opened boolean;
begin
  if tg_op = 'INSERT' then
    -- Award 15 stars (capped at 2/local day).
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

    -- S7: emit a content-free signal so the recipient's Realtime countdown updates immediately.
    if new."to" <> 'self' then
      perform public.emit_event(
        'capsule_sealed',
        new.author_id,
        jsonb_build_object('capsule_id', new.id, 'unlock_at', new.unlock_at)
      );
    end if;
  elsif tg_op = 'UPDATE' then
    v_newly_opened := (
      (old.opened_at is null and new.opened_at is not null)
      or (old.opened_a_at is null and new.opened_a_at is not null)
      or (old.opened_b_at is null and new.opened_b_at is not null)
    );
    if v_newly_opened and new."to" <> 'self' then
      perform public.emit_event(
        'capsule_unlocked',
        coalesce(auth.uid(), new.author_id),
        jsonb_build_object('capsule_id', new.id, 'title', new.title)
      );
    end if;
  end if;
  return null;
end $$;

create or replace function public.capsules_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type in ('capsule_unlocked', 'capsule_sealed')
     and payload->>'capsule_id' = old.id::text;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tighten storage delete policy so capsule files cannot be removed via API
--    after the 30-minute window closes or after unlock.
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
        and coalesce((storage.foldername(name))[1], '') in ('notes', 'letters', 'capsules', 'timeline', 'corkboard')
        and (storage.foldername(name))[2] = auth.uid()::text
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
-- 3. Timeline Path: creator-only edits + events_feed title/emoji sync (S8)
-- ---------------------------------------------------------------------------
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

    -- Content edits allowed ONLY by the creator within 24 hours of adding.
    if new.title is distinct from old.title
       or new.event_date is distinct from old.event_date
       or new.emoji is distinct from old.emoji
       or new.description is distinct from old.description
       or new.photo_path is distinct from old.photo_path then
      if old.created_by is distinct from auth.uid() then
        raise exception 'Only the person who added this milestone can edit it.';
      end if;
      if old.deleted_at is not null then
        raise exception 'Deleted milestones cannot be edited.';
      end if;
      if now() > old.created_at + interval '24 hours' then
        raise exception 'Timeline milestones can only be edited within 24 hours of adding.';
      end if;
      if new.photo_path is distinct from old.photo_path
         and new.photo_path is not null
         and new.photo_path not like 'timeline/' || auth.uid()::text || '/%' then
        raise exception 'A timeline photo must be uploaded to your own folder.';
      end if;
    end if;

    -- Deletion & Undo allowed only by creator within 48 hours of adding.
    if new.deleted_at is distinct from old.deleted_at then
      if old.created_by is distinct from auth.uid() then
        raise exception 'Only the person who added this milestone can remove it.';
      end if;
      if old.deleted_at is null and new.deleted_at is not null then
        if now() > old.created_at + interval '48 hours' then
          raise exception 'Timeline milestones can only be deleted within 2 days of adding.';
        end if;
        new.deleted_at := now();
      elsif old.deleted_at is not null and new.deleted_at is null then
        if now() > old.deleted_at + interval '24 hours' then
          raise exception 'That deleted milestone has expired.';
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.timeline_events_sync_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.deleted_at is null
     and (new.title is distinct from old.title or new.emoji is distinct from old.emoji) then
    update public.events_feed
       set payload = jsonb_build_object(
         'timeline_id', new.id,
         'title', new.title,
         'emoji', new.emoji
       )
     where type = 'timeline_event'
       and payload->>'timeline_id' = new.id::text;
  end if;
  return null;
end $$;

drop trigger if exists timeline_events_sync_events on public.timeline_events;
create trigger timeline_events_sync_events after update on public.timeline_events
  for each row execute function public.timeline_events_sync_events_trg();

-- ---------------------------------------------------------------------------
-- 4. Photo Corkboard: creator-only caption edits (shared arranging stays open)
-- ---------------------------------------------------------------------------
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
    if new.caption is distinct from old.caption and old.created_by is distinct from auth.uid() then
      raise exception 'Only the person who pinned this photo can edit its caption.';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Single On This Day SQL source of truth (S1) — no 400-row cap
-- ---------------------------------------------------------------------------
create or replace function public.on_this_day_memories(
  p_day date default null,
  p_tz text default null
)
returns table (
  id text,
  kind text,
  note_kind text,
  memory_date date,
  author_id uuid,
  title text,
  body text,
  emoji text,
  photo_path text
)
  language plpgsql
  stable
  security invoker
  set search_path = public
as $$
declare
  v_tz text;
  v_day date;
  v_target_dom int;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  if p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then
    v_tz := p_tz;
  elsif auth.uid() is not null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
      from public.profiles
     where profiles.id = auth.uid();
  end if;
  v_tz := coalesce(nullif(btrim(v_tz), ''), 'UTC');
  v_day := coalesce(p_day, (now() at time zone v_tz)::date);
  v_target_dom := extract(day from v_day)::int;

  return query
    select
      'note-' || n.id::text as id,
      'note'::text as kind,
      case when n.kind = 'wish' then 'wish' else 'sweet' end as note_kind,
      (n.created_at at time zone v_tz)::date as memory_date,
      n.author_id,
      case when n.kind = 'wish' then 'Little wish' else 'Sweet note' end as title,
      n.body,
      null::text as emoji,
      n.photo_path
    from public.notes n
    where n.is_draft = false
      and n.deleted_at is null
      and (n.created_at at time zone v_tz)::date < v_day
      and extract(day from (n.created_at at time zone v_tz)::date)::int = v_target_dom
  union all
    select
      'timeline-' || te.id::text as id,
      'timeline'::text as kind,
      null::text as note_kind,
      te.event_date as memory_date,
      te.created_by as author_id,
      te.title,
      te.description as body,
      te.emoji,
      te.photo_path
    from public.timeline_events te
    where te.deleted_at is null
      and te.event_date < v_day
      and extract(day from te.event_date)::int = v_target_dom
  order by memory_date desc, id asc;
end $$;

create or replace function public.on_this_day_count(
  p_day date default null,
  p_tz text default null
) returns int
  language sql
  stable
  security invoker
  set search_path = public
as $$
  select count(*)::int from public.on_this_day_memories(p_day, p_tz);
$$;

-- ---------------------------------------------------------------------------
-- 6. Server-clock soft-deleted memory purge (S4)
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_soft_deleted_memories(
  p_grace_seconds int default 12
)
returns table (
  kind text,
  id uuid,
  photo_path text
)
  language plpgsql
  security definer
  set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_cutoff timestamptz := now() - make_interval(secs => greatest(10, coalesce(p_grace_seconds, 12)));
begin
  if v_me is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  return query
    with del_tl as (
      delete from public.timeline_events te
       where te.deleted_at is not null
         and te.deleted_at <= v_cutoff
         and (v_me is null or te.created_by = v_me)
      returning te.id, te.photo_path
    ),
    del_cb as (
      delete from public.corkboard_items ci
       where ci.deleted_at is not null
         and ci.deleted_at <= v_cutoff
         and (v_me is null or ci.created_by = v_me)
      returning ci.id, ci.photo_path
    )
    select 'timeline'::text, del_tl.id, del_tl.photo_path from del_tl
    union all
    select 'corkboard'::text, del_cb.id, del_cb.photo_path from del_cb;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Phase 7 prep: modular Home snapshot helper functions
-- ---------------------------------------------------------------------------
create or replace function public.snapshot_reach_out(
  p_me uuid,
  p_now timestamptz,
  p_since timestamptz
) returns jsonb
  language plpgsql
  security invoker
  set search_path = public
as $$
declare
  v_total_feelings_count int := 0;
  v_unseen_feelings jsonb;
  v_recent_feelings jsonb;
  v_letters jsonb;
  v_promises jsonb;
  v_voice_notes jsonb;
  v_upcoming_letters jsonb;
begin
  select count(*)::int
    into v_total_feelings_count
    from public.feelings f
   where f.type <> 'care-package';

  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'type', f.type)), '[]'::jsonb)
    into v_unseen_feelings
    from public.feelings f
   where f.to_id = p_me
     and f.seen_at is null;

  select coalesce(jsonb_agg(to_jsonb(f_row) order by f_row.created_at desc), '[]'::jsonb)
    into v_recent_feelings
    from (
      select id, from_id, type, item, note, created_at, seen_at
        from public.feelings
       where to_id = p_me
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
   where l.to_id = p_me
     and l.opened_at is null
     and l.deliver_at <= p_now;

  select coalesce(jsonb_agg(to_jsonb(pr) order by pr.created_at desc), '[]'::jsonb)
    into v_promises
    from (
      select id, from_id, title, created_at, expires_at
        from public.promises
       where to_id = p_me
         and redeemed_at is null
       order by created_at desc
       limit 20
    ) pr;

  select coalesce(jsonb_agg(to_jsonb(vn) order by vn.created_at desc), '[]'::jsonb)
    into v_voice_notes
    from (
      select id, from_id, duration_s, caption, created_at, listened_at, play_count
        from public.voice_notes
       where to_id = p_me
         and created_at >= p_since
       order by created_at desc
       limit 5
    ) vn;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ul.id,
    'from_id', ul.from_id,
    'deliver_at', ul.deliver_at
  )), '[]'::jsonb)
    into v_upcoming_letters
    from public.upcoming_letters() ul;

  return jsonb_build_object(
    'totalFeelingsCount', v_total_feelings_count,
    'unseenFeelings', v_unseen_feelings,
    'recentFeelings', v_recent_feelings,
    'letters', v_letters,
    'promises', v_promises,
    'voiceNotes', v_voice_notes,
    'upcomingLetters', v_upcoming_letters
  );
end $$;

create or replace function public.snapshot_memories(
  p_me uuid,
  p_day date,
  p_tz text,
  p_now timestamptz
) returns jsonb
  language plpgsql
  security invoker
  set search_path = public
as $$
declare
  v_capsules jsonb;
  v_upcoming_capsules jsonb;
  v_on_this_day_count int := 0;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'author_id', c.author_id,
    'title', c.title,
    'to', c."to",
    'unlock_at', c.unlock_at,
    'opened_at', c.opened_at,
    'opened_a_at', c.opened_a_at,
    'opened_b_at', c.opened_b_at
  )), '[]'::jsonb)
    into v_capsules
    from public.capsules c
   where c.unlock_at <= p_now;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', uc.id,
    'author_id', uc.author_id,
    'unlock_at', uc.unlock_at
  )), '[]'::jsonb)
    into v_upcoming_capsules
    from public.upcoming_capsules() uc;

  v_on_this_day_count := public.on_this_day_count(p_day, p_tz);

  return jsonb_build_object(
    'capsules', v_capsules,
    'upcomingCapsules', v_upcoming_capsules,
    'onThisDayCount', v_on_this_day_count
  );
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
  v_events jsonb;
  v_reach_out jsonb;
  v_memories jsonb;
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
     and n.created_at >= v_since;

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
    'events', v_events
  ) || v_reach_out || v_memories;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.capsules_guard(),
  public.capsules_events_trg(),
  public.capsules_cleanup_events_trg(),
  public.timeline_events_guard(),
  public.timeline_events_sync_events_trg(),
  public.corkboard_items_guard()
from public, anon, authenticated;

revoke execute on function
  public.on_this_day_memories(date, text),
  public.on_this_day_count(date, text),
  public.purge_expired_soft_deleted_memories(int),
  public.snapshot_reach_out(uuid, timestamptz, timestamptz),
  public.snapshot_memories(uuid, date, text, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
from public, anon;

grant execute on function
  public.on_this_day_memories(date, text),
  public.on_this_day_count(date, text),
  public.purge_expired_soft_deleted_memories(int),
  public.snapshot_reach_out(uuid, timestamptz, timestamptz),
  public.snapshot_memories(uuid, date, text, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
