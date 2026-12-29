-- =============================================================================
-- 0034: Full Audit Hardening — Stages 1 & 2 (v0.8.5 + v0.8.6)
-- Run ONCE in a new SQL query after 0001-0033 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0033.
--
-- Includes:
--   Stage 1 (v0.8.5):
--   1. (C3) Idempotent public.water_goal(p_goal_id uuid, p_request_id uuid default null)
--   2. (C3 + M3 preview) Hardened public.notes_guard() created_at rules
--   3. (C5) Server-side delete protections (goals, quiz_questions, this_or_that_pairs)
--   Stage 2 (v0.8.6):
--   4. (S2) pick_daily_surprise_memory() adds source_table + source_id, backfill,
--      and delete/update/restore triggers to scrub deleted memories & restore on undo
--   5. (S11) Internal public.quiet_push_queue table for morning quiet-hours summary
--   6. (S18 + S10) wishlist_items.revealed_at, owner-only public.module_seen
--      (Realtime), and get_corner_snapshot() unread counts + latestPartnerNoteAt
--   7. (M3) profiles.timezone IANA validation against pg_timezone_names
--   8. (M8) O(n) single-pass show_up_streak_summary()
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. (C3) Idempotent water_goal(p_goal_id, p_request_id default null)
-- ---------------------------------------------------------------------------
create table if not exists public.goal_water_requests (
  request_id uuid primary key,
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references auth.users,
  created_at timestamptz not null default now()
);

alter table public.goal_water_requests enable row level security;
revoke all on table public.goal_water_requests from public, anon, authenticated;

drop function if exists public.water_goal(uuid);

create or replace function public.water_goal(
  p_goal_id uuid,
  p_request_id uuid default null
) returns public.goals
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

  if p_request_id is not null then
    insert into public.goal_water_requests (request_id, goal_id, user_id)
      values (p_request_id, v_row.id, auth.uid())
      on conflict (request_id) do nothing;
    if not found then
      return v_row;
    end if;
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

-- ---------------------------------------------------------------------------
-- 2. (C3 + M3 preview) notes_guard(): preserve offline created_at, block future/edit
-- ---------------------------------------------------------------------------
create or replace function public.notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare prefix text;
begin
  if tg_op = 'INSERT' then
    -- The app cannot choose these: a wish always starts "open", sweet things have no status.
    new.resolved_at := null;
    new.deleted_at := null;
    new.resolve_requested_by := null;
    new.resolve_requested_at := null;
    new.status := case when new.kind = 'wish' then 'open' else null end;

    if current_user = 'authenticated' and auth.uid() is not null then
      if new.created_at is null then
        new.created_at := now();
      elsif new.created_at > now() + interval '5 minutes' then
        raise exception 'Note timestamp cannot be in the future.';
      elsif new.created_at > now() then
        new.created_at := now();
      end if;
    end if;
  else
    if auth.uid() is not null then
      new.author_id := old.author_id;
      new.kind := old.kind;

      -- Status and resolve-request fields only change through the dedicated wish RPCs.
      if coalesce(current_setting('olc.status_change', true), '0') <> '1' then
        new.status := old.status;
        new.resolved_at := old.resolved_at;
        new.resolve_requested_by := old.resolve_requested_by;
        new.resolve_requested_at := old.resolve_requested_at;
      end if;

      -- Sending a private draft starts the 15-min edit & 48-hour delete windows from send time.
      if old.is_draft and not new.is_draft then
        new.created_at := now();
      elsif current_user = 'authenticated' and new.created_at is distinct from old.created_at then
        raise exception 'Note timestamp cannot be changed.';
      else
        new.created_at := old.created_at;
      end if;

      -- Once a wish is shared it can never go back to being a draft.
      if not old.is_draft then
        new.is_draft := false;
      end if;

      -- Editing window: shared notes/wishes can only be edited within 15 minutes of sending.
      if not old.is_draft
         and (new.body is distinct from old.body
              or new.tag is distinct from old.tag
              or new.photo_path is distinct from old.photo_path) then
        if old.deleted_at is not null then
          raise exception 'Deleted notes cannot be edited.';
        end if;
        if now() > old.created_at + interval '15 minutes' then
          raise exception 'Notes can only be edited within 15 minutes of sending.';
        end if;
      end if;

      -- Deletion window: shared notes/wishes can only be deleted within 48 hours (2 days) of sending.
      if old.deleted_at is null and new.deleted_at is not null then
        if not old.is_draft and now() > old.created_at + interval '48 hours' then
          raise exception 'Notes can only be deleted within 2 days of sending.';
        end if;
        new.deleted_at := now();
      elsif old.deleted_at is not null and new.deleted_at is not null then
        new.deleted_at := old.deleted_at;
      elsif old.deleted_at is not null and new.deleted_at is null then
        if now() > old.deleted_at + interval '24 hours' then
          raise exception 'That deleted note has expired.';
        end if;
      end if;
    end if;
  end if;

  -- Always: sweet things never carry a tag, status, resolve request or draft flag.
  if new.kind = 'sweet' then
    new.tag := null;
    new.status := null;
    new.resolved_at := null;
    new.resolve_requested_by := null;
    new.resolve_requested_at := null;
    new.is_draft := false;
  end if;

  if new.photo_path is not null then
    prefix := 'notes/' || new.author_id::text || '/';
    if left(new.photo_path, char_length(prefix)) <> prefix or char_length(new.photo_path) <= char_length(prefix) then
      raise exception 'A photo must be uploaded to your own folder.';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3. (C5) Server-side delete protections for bloomed goals, answered quiz
--    questions, and answered This or That pairs
-- ---------------------------------------------------------------------------
create or replace function public.goals_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated' and auth.uid() is not null and old.completed_at is not null then
    raise exception 'Bloomed flowers stay in the garden forever.';
  end if;
  return old;
end $$;

drop trigger if exists goals_delete_guard on public.goals;
create trigger goals_delete_guard before delete on public.goals
  for each row execute function public.goals_delete_guard();

-- security definer so hidden-until-both RLS on quiz_answers cannot hide a partner's answer.
-- Note: current_user inside security definer is the function owner, so check auth.uid() is not null.
create or replace function public.quiz_questions_delete_guard() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null then
    if exists (
      select 1 from public.quiz_answers qa
       where qa.question_id = old.id
         and qa.answered_by <> auth.uid()
    ) then
      raise exception 'Questions the other person has answered cannot be deleted.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists quiz_questions_delete_guard on public.quiz_questions;
create trigger quiz_questions_delete_guard before delete on public.quiz_questions
  for each row execute function public.quiz_questions_delete_guard();

-- security definer so hidden-until-both RLS on this_or_that_choices cannot hide a partner's pick.
-- Note: current_user inside security definer is the function owner, so check auth.uid() is not null.
create or replace function public.this_or_that_pairs_delete_guard() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null then
    if exists (
      select 1 from public.this_or_that_choices tc
       where tc.pair_id = old.id
         and tc.user_id <> auth.uid()
    ) then
      raise exception 'Pairs the other person has answered cannot be deleted.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists this_or_that_pairs_delete_guard on public.this_or_that_pairs;
create trigger this_or_that_pairs_delete_guard before delete on public.this_or_that_pairs
  for each row execute function public.this_or_that_pairs_delete_guard();

-- ---------------------------------------------------------------------------
-- 4. (S2) Daily Surprise memory source tracking, delete scrubbing & undo restore
-- ---------------------------------------------------------------------------
create or replace function public.pick_daily_surprise_memory(
  p_day date,
  p_tz text default 'UTC'
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_tz text := coalesce(nullif(btrim(p_tz), ''), 'UTC');
  v_out jsonb;
begin
  select jsonb_build_object(
    'title', pool.title,
    'body', pool.body,
    'emoji', pool.emoji,
    'source', pool.source,
    'source_table', pool.source_table,
    'source_id', pool.id::text,
    'source_date', pool.source_date
  ) into v_out
    from (
      select
        n.id,
        'A sweet note from us'::text as title,
        left(btrim(n.body), 240) as body,
        '💗'::text as emoji,
        'note'::text as source,
        'notes'::text as source_table,
        ((n.created_at at time zone v_tz)::date)::text as source_date
      from public.notes n
      where n.kind = 'sweet'
        and n.is_draft = false
        and n.deleted_at is null
        and char_length(btrim(n.body)) > 0

      union all

      select
        g.id,
        case when g.kind = 'love' then 'A love note from our jar' else 'A heart from our gratitude jar' end as title,
        left(btrim(g.body), 240) as body,
        case when g.kind = 'love' then '💗' else '💛' end as emoji,
        'gratitude'::text as source,
        'gratitude_items'::text as source_table,
        ((g.created_at at time zone v_tz)::date)::text as source_date
      from public.gratitude_items g
      where char_length(btrim(g.body)) > 0

      union all

      select
        te.id,
        te.title,
        coalesce(nullif(btrim(te.description), ''), te.title) as body,
        coalesce(nullif(btrim(te.emoji), ''), '✨') as emoji,
        'timeline'::text as source,
        'timeline_events'::text as source_table,
        te.event_date::text as source_date
      from public.timeline_events te
      where te.deleted_at is null

      union all

      select
        w.id,
        w.title,
        coalesce(nullif(btrim(w.note), ''), 'A revealed wish from our wishlist') as body,
        '🎁'::text as emoji,
        'wishlist'::text as source,
        'wishlist_items'::text as source_table,
        ((w.created_at at time zone v_tz)::date)::text as source_date
      from public.wishlist_items w
      where w.revealed = true

      union all

      select
        bp.id,
        bp.title,
        coalesce(nullif(btrim(bp.note), ''), 'A place we stamped as visited together') as body,
        '📍'::text as emoji,
        'bucket'::text as source,
        'bucket_places'::text as source_table,
        coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date)::text as source_date
      from public.bucket_places bp
      where bp.status = 'visited'
    ) pool
   order by md5(p_day::text || ':' || pool.id::text)
   limit 1;

  return v_out;
end $$;

-- Best-effort backfill of source_table & source_id on existing memory surprises
do $$
declare
  r record;
  v_id uuid;
  v_table text;
begin
  for r in
    select id, content
      from public.daily_surprises
     where kind = 'memory'
       and coalesce(content->>'source_id', '') = ''
       and coalesce((content->>'removed')::boolean, false) = false
  loop
    v_id := null;
    v_table := null;
    case r.content->>'source'
      when 'note' then
        v_table := 'notes';
        select n.id into v_id
          from public.notes n
         where n.kind = 'sweet' and n.is_draft = false and n.deleted_at is null
           and left(btrim(n.body), 240) = r.content->>'body'
         order by n.created_at asc
         limit 1;
      when 'gratitude' then
        v_table := 'gratitude_items';
        select g.id into v_id
          from public.gratitude_items g
         where left(btrim(g.body), 240) = r.content->>'body'
         order by g.created_at asc
         limit 1;
      when 'timeline' then
        v_table := 'timeline_events';
        select te.id into v_id
          from public.timeline_events te
         where te.deleted_at is null
           and te.title = r.content->>'title'
           and coalesce(nullif(btrim(te.description), ''), te.title) = r.content->>'body'
         order by te.created_at asc
         limit 1;
      when 'wishlist' then
        v_table := 'wishlist_items';
        select w.id into v_id
          from public.wishlist_items w
         where w.revealed = true
           and w.title = r.content->>'title'
           and coalesce(nullif(btrim(w.note), ''), 'A revealed wish from our wishlist') = r.content->>'body'
         order by w.created_at asc
         limit 1;
      when 'bucket' then
        v_table := 'bucket_places';
        select bp.id into v_id
          from public.bucket_places bp
         where bp.status = 'visited'
           and bp.title = r.content->>'title'
           and coalesce(nullif(btrim(bp.note), ''), 'A place we stamped as visited together') = r.content->>'body'
         order by bp.created_at asc
         limit 1;
      else
        null;
    end case;

    if v_id is not null and v_table is not null then
      update public.daily_surprises
         set content = content || jsonb_build_object('source_table', v_table, 'source_id', v_id::text)
       where id = r.id;
    elsif v_table is not null then
      -- Source is already gone: scrub its text gently
      update public.daily_surprises
         set content = (content - 'body' - 'title' - 'emoji') || jsonb_build_object(
           'source_table', v_table,
           'title', 'A tucked-away memory',
           'body', 'This memory was tucked away ☁️',
           'emoji', '☁️',
           'removed', true
         )
       where id = r.id;
    end if;
  end loop;
end $$;

create or replace function public.sync_daily_surprise_memory_source() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_id text;
  v_shareable boolean := false;
  v_title text;
  v_body text;
  v_emoji text;
begin
  if tg_op = 'DELETE' then
    v_id := old.id::text;
    v_shareable := false;
  else
    v_id := new.id::text;
    if tg_table_name = 'notes' then
      v_shareable := (new.kind = 'sweet' and new.is_draft = false and new.deleted_at is null and char_length(btrim(new.body)) > 0);
      v_title := 'A sweet note from us';
      v_body := left(btrim(new.body), 240);
      v_emoji := '💗';
    elsif tg_table_name = 'gratitude_items' then
      v_shareable := (char_length(btrim(new.body)) > 0);
      v_title := case when new.kind = 'love' then 'A love note from our jar' else 'A heart from our gratitude jar' end;
      v_body := left(btrim(new.body), 240);
      v_emoji := case when new.kind = 'love' then '💗' else '💛' end;
    elsif tg_table_name = 'timeline_events' then
      v_shareable := (new.deleted_at is null);
      v_title := new.title;
      v_body := coalesce(nullif(btrim(new.description), ''), new.title);
      v_emoji := coalesce(nullif(btrim(new.emoji), ''), '✨');
    elsif tg_table_name = 'wishlist_items' then
      v_shareable := (new.revealed = true);
      v_title := new.title;
      v_body := coalesce(nullif(btrim(new.note), ''), 'A revealed wish from our wishlist');
      v_emoji := '🎁';
    elsif tg_table_name = 'bucket_places' then
      v_shareable := (new.status = 'visited');
      v_title := new.title;
      v_body := coalesce(nullif(btrim(new.note), ''), 'A place we stamped as visited together');
      v_emoji := '📍';
    end if;
  end if;

  if not v_shareable then
    update public.daily_surprises
       set content = (content - 'body' - 'title' - 'emoji') || jsonb_build_object(
         'title', 'A tucked-away memory',
         'body', 'This memory was tucked away ☁️',
         'emoji', '☁️',
         'removed', true
       )
     where kind = 'memory'
       and content->>'source_table' = tg_table_name
       and content->>'source_id' = v_id;
  else
    update public.daily_surprises
       set content = (content - 'removed') || jsonb_build_object(
         'title', v_title,
         'body', v_body,
         'emoji', v_emoji
       )
     where kind = 'memory'
       and content->>'source_table' = tg_table_name
       and content->>'source_id' = v_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists notes_sync_surprise_trg on public.notes;
create trigger notes_sync_surprise_trg after delete or update on public.notes
  for each row execute function public.sync_daily_surprise_memory_source();

drop trigger if exists gratitude_items_sync_surprise_trg on public.gratitude_items;
create trigger gratitude_items_sync_surprise_trg after delete or update on public.gratitude_items
  for each row execute function public.sync_daily_surprise_memory_source();

drop trigger if exists timeline_events_sync_surprise_trg on public.timeline_events;
create trigger timeline_events_sync_surprise_trg after delete or update on public.timeline_events
  for each row execute function public.sync_daily_surprise_memory_source();

drop trigger if exists wishlist_items_sync_surprise_trg on public.wishlist_items;
create trigger wishlist_items_sync_surprise_trg after delete or update on public.wishlist_items
  for each row execute function public.sync_daily_surprise_memory_source();

drop trigger if exists bucket_places_sync_surprise_trg on public.bucket_places;
create trigger bucket_places_sync_surprise_trg after delete or update on public.bucket_places
  for each row execute function public.sync_daily_surprise_memory_source();

-- ---------------------------------------------------------------------------
-- 5. (S11) Internal quiet-hours push queue (counts only — zero private text)
-- ---------------------------------------------------------------------------
create table if not exists public.quiet_push_queue (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  notif_type text not null,
  created_at timestamptz not null default now(),
  flushed_at timestamptz
);

create index if not exists quiet_push_queue_pending_idx
  on public.quiet_push_queue (recipient_id, created_at)
  where flushed_at is null;

alter table public.quiet_push_queue enable row level security;
revoke all on table public.quiet_push_queue from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. (S18 + S10) wishlist_items.revealed_at, owner-only module_seen (Realtime),
--    and updated get_corner_snapshot()
-- ---------------------------------------------------------------------------
alter table public.wishlist_items
  add column if not exists revealed_at timestamptz;

update public.wishlist_items
   set revealed_at = created_at
 where revealed = true
   and revealed_at is null;

create or replace function public.wishlist_revealed_at_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.revealed then
      new.revealed_at := coalesce(new.revealed_at, now());
    else
      new.revealed_at := null;
    end if;
  else
    if not old.revealed and new.revealed then
      new.revealed_at := now();
    elsif not new.revealed then
      new.revealed_at := null;
    else
      new.revealed_at := coalesce(old.revealed_at, old.created_at);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists wishlist_revealed_at_guard on public.wishlist_items;
create trigger wishlist_revealed_at_guard before insert or update on public.wishlist_items
  for each row execute function public.wishlist_revealed_at_guard();

create table if not exists public.module_seen (
  user_id uuid not null references public.profiles(id) on delete cascade,
  module_key text not null check (module_key in ('daily_notes', 'promises', 'wishlist')),
  seen_at timestamptz not null default now(),
  primary key (user_id, module_key)
);

alter table public.module_seen enable row level security;

drop policy if exists "module_seen: read own" on public.module_seen;
create policy "module_seen: read own" on public.module_seen for select to authenticated
  using (public.is_member() and auth.uid() = user_id);

drop policy if exists "module_seen: insert own" on public.module_seen;
create policy "module_seen: insert own" on public.module_seen for insert to authenticated
  with check (public.is_member() and auth.uid() = user_id);

drop policy if exists "module_seen: update own" on public.module_seen;
create policy "module_seen: update own" on public.module_seen for update to authenticated
  using (public.is_member() and auth.uid() = user_id)
  with check (public.is_member() and auth.uid() = user_id);

revoke all on table public.module_seen from public, anon;
grant select, insert, update on table public.module_seen to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'module_seen'
     ) then
    execute 'alter publication supabase_realtime add table public.module_seen';
  end if;
end $$;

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
  v_wl_seen timestamptz;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  v_me := coalesce(auth.uid(), p_me);
  if v_me is null then
    raise exception 'not a member';
  end if;

  select seen_at into v_wl_seen
    from public.module_seen
   where user_id = v_me and module_key = 'wishlist';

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
     and w.got_it = false
     and coalesce(w.revealed_at, w.created_at) > coalesce(v_wl_seen, to_timestamp(0));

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
  v_promises_seen timestamptz;
begin
  select seen_at into v_promises_seen
    from public.module_seen
   where user_id = p_me and module_key = 'promises';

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
         and (expires_at is null or expires_at > p_now)
         and created_at > coalesce(v_promises_seen, to_timestamp(0))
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
  ) || v_reach_out || v_memories || v_play_adventures || v_surprises;
end $$;

-- ---------------------------------------------------------------------------
-- 7. (M3) profiles.timezone IANA validation against pg_timezone_names
-- ---------------------------------------------------------------------------
update public.profiles p
   set timezone = 'UTC'
 where p.timezone is null
    or not exists (select 1 from pg_timezone_names tz where tz.name = p.timezone);

create or replace function public.profiles_timezone_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if new.timezone is null or not exists (
    select 1 from pg_timezone_names tz where tz.name = new.timezone
  ) then
    raise exception 'Please choose a valid timezone.';
  end if;
  return new;
end $$;

drop trigger if exists profiles_timezone_guard on public.profiles;
create trigger profiles_timezone_guard before insert or update on public.profiles
  for each row execute function public.profiles_timezone_guard();

-- ---------------------------------------------------------------------------
-- 8. (M8) O(n) single-pass show_up_streak_summary()
--    Matches exact 0008 semantics (1 grace day per ISO week, incl. Sun->Mon boundary)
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
  v_current int := 0;
  v_best int := 0;
  v_n int;
  v_left int := 1;
  v_last_wk int := null;
  v_last_gap_idx int := 0;
  v_prev_d date;
  v_curr_d date;
  v_gap int;
  v_wk1 int;
  v_wk2 int;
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

  select coalesce(array_agg(g order by g asc), '{}') into v_grace_days from unnest(v_grace_days) as g;

  -- O(n) single-pass sliding window for all-time best streak
  v_n := coalesce(array_length(all_both_days, 1), 0);
  v_best := greatest(v_current, case when v_n > 0 then 1 else 0 end);
  v_left := 1;
  v_last_wk := null;
  v_last_gap_idx := 0;

  for i in 2..v_n loop
    v_prev_d := all_both_days[i - 1];
    v_curr_d := all_both_days[i];
    v_gap := (v_curr_d - v_prev_d) - 1;

    if v_gap = 0 then
      null; -- consecutive confirmed day
    elsif v_gap = 1 then
      v_wk1 := extract(isoyear from (v_prev_d + 1))::int * 100 + extract(week from (v_prev_d + 1))::int;
      if v_last_wk is not null and v_last_wk = v_wk1 then
        v_left := greatest(v_left, v_last_gap_idx);
      end if;
      v_last_wk := v_wk1;
      v_last_gap_idx := i;
    elsif v_gap = 2 then
      v_wk1 := extract(isoyear from (v_prev_d + 1))::int * 100 + extract(week from (v_prev_d + 1))::int;
      v_wk2 := extract(isoyear from (v_prev_d + 2))::int * 100 + extract(week from (v_prev_d + 2))::int;
      if v_wk1 = v_wk2 then
        -- Two missed days in the same ISO week: hard break
        v_left := i;
        v_last_wk := null;
        v_last_gap_idx := 0;
      else
        -- Straddles Sun->Mon ISO week boundary (distinct weeks)
        if v_last_wk is not null and v_last_wk = v_wk1 then
          v_left := greatest(v_left, v_last_gap_idx);
        end if;
        v_last_wk := v_wk2;
        v_last_gap_idx := i;
      end if;
    else
      -- Gap of 3+ days guarantees at least 2 missed days in one ISO week
      v_left := i;
      v_last_wk := null;
      v_last_gap_idx := 0;
    end if;

    if (i - v_left + 1) > v_best then
      v_best := i - v_left + 1;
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
    'totalBothDays', v_n,
    'activeCutoff', cutoff::text,
    'recentDays', v_recent
  );
end $$;

-- ---------------------------------------------------------------------------
-- 9. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.notes_guard(),
  public.goals_delete_guard(),
  public.quiz_questions_delete_guard(),
  public.this_or_that_pairs_delete_guard(),
  public.pick_daily_surprise_memory(date, text),
  public.sync_daily_surprise_memory_source(),
  public.wishlist_revealed_at_guard(),
  public.profiles_timezone_guard()
from public, anon, authenticated;

revoke execute on function
  public.water_goal(uuid, uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz),
  public.snapshot_reach_out(uuid, timestamptz, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz),
  public.show_up_streak_summary()
from public, anon;

grant execute on function
  public.water_goal(uuid, uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz),
  public.snapshot_reach_out(uuid, timestamptz, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz),
  public.show_up_streak_summary()
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
