-- =============================================================================
-- 0037: v0.9.1 Cozy Extras — Shared Playlist, Year in Review, Evening Nudge
-- Run ONCE in a new SQL query after 0001-0036 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0036.
--
-- Includes:
--   1. public.playlist_items (strict https:// links only, zero embeds, Realtime,
--      creator-only edit, either-member delete to tidy the shared shelf)
--   2. public.year_in_review(p_year int default null) & advisory-locked
--      public.save_year_in_review_to_timeline(p_year int default null)
--   3. profiles.evening_nudge_notified_day (service_role-only stamp for optional
--      gentle evening nudge push in notify-due)
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Shared Playlist Shelf (strict https:// links only, zero embeds)
-- ---------------------------------------------------------------------------
create table if not exists public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  artist text check (artist is null or char_length(btrim(artist)) <= 100),
  url text not null check (url ~* '^https://[^\s<>"''`]+$' and char_length(url) <= 500),
  vibe text not null default 'romantic' check (vibe in ('romantic', 'cozy', 'late_night', 'road_trip', 'happy', 'nostalgic', 'other')),
  note text check (note is null or char_length(btrim(note)) <= 240)
);

create index if not exists playlist_items_created_at_idx
  on public.playlist_items (created_at desc);

create or replace function public.playlist_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  new.title := btrim(coalesce(new.title, ''));
  new.artist := nullif(btrim(coalesce(new.artist, '')), '');
  new.url := btrim(coalesce(new.url, ''));
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.vibe := coalesce(nullif(btrim(coalesce(new.vibe, '')), ''), 'romantic');

  if char_length(new.title) < 1 or char_length(new.title) > 120 then
    raise exception 'Song title must be between 1 and 120 characters.';
  end if;

  if new.url !~* '^https://[^\s<>"''`]+$' or new.url ~* '^https://[^/]*@' then
    raise exception 'Please share a safe https:// link without login credentials.';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;

  return new;
end $$;

drop trigger if exists playlist_items_guard on public.playlist_items;
create trigger playlist_items_guard before insert or update on public.playlist_items
  for each row execute function public.playlist_items_guard();

alter table public.playlist_items enable row level security;

drop policy if exists "playlist_items: members read" on public.playlist_items;
create policy "playlist_items: members read" on public.playlist_items
  for select to authenticated using (public.is_member());

drop policy if exists "playlist_items: members insert own" on public.playlist_items;
create policy "playlist_items: members insert own" on public.playlist_items
  for insert to authenticated with check (public.is_member() and created_by = auth.uid());

drop policy if exists "playlist_items: edit own" on public.playlist_items;
create policy "playlist_items: edit own" on public.playlist_items
  for update to authenticated
  using (public.is_member() and created_by = auth.uid())
  with check (public.is_member() and created_by = auth.uid());

drop policy if exists "playlist_items: members delete" on public.playlist_items;
create policy "playlist_items: members delete" on public.playlist_items
  for delete to authenticated using (public.is_member());

revoke all on table public.playlist_items from public, anon;
grant select, insert, update, delete on table public.playlist_items to authenticated;

alter table public.playlist_items replica identity full;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'playlist_items'
     ) then
    execute 'alter publication supabase_realtime add table public.playlist_items';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Our Year in Review (DB-side aggregate, strictly unlocked & published rows)
-- ---------------------------------------------------------------------------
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

  select count(distinct s.day)::int into v_selfie_days
    from public.selfies s
   where s.status = 'confirmed'
     and s.day >= v_day_start
     and s.day < v_day_end;

  select m.orb_color into v_top_mood
    from public.moods m
   where m.day >= v_day_start
     and m.day < v_day_end
     and m.orb_color is not null
     and char_length(btrim(m.orb_color)) > 0
   group by m.orb_color
   order by count(*) desc, m.orb_color asc
   limit 1;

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
  ),
  grouped as (
    select d, d - (row_number() over (order by d))::int as grp
      from active_days
  )
  select coalesce(max(cnt), 0)::int into v_best_streak
    from (select count(*)::int as cnt from grouped group by grp) g;

  -- Strictly opened/unlocked letters & capsules — never leaks sealed future items.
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

create or replace function public.save_year_in_review_to_timeline(
  p_year int default null
) returns public.timeline_events
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_year int;
  v_title text;
  v_existing public.timeline_events%rowtype;
  v_recap jsonb;
  v_event_date date;
  v_desc text;
  v_inserted public.timeline_events%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_year := coalesce(p_year, extract(year from (now() at time zone v_tz))::int);
  if v_year < 2000 or v_year > 2100 then
    raise exception 'Year must be between 2000 and 2100.';
  end if;

  v_title := 'Our ' || v_year::text || ' in Review';
  perform pg_advisory_xact_lock(hashtext('our-little-home:year-review:' || v_year::text));

  select * into v_existing
    from public.timeline_events
   where title = v_title
     and deleted_at is null
   order by created_at asc
   limit 1;

  if found then
    return v_existing;
  end if;

  v_recap := public.year_in_review(v_year);
  v_event_date := least(make_date(v_year, 12, 31), (now() at time zone v_tz)::date);
  v_desc := format(
    '%s sweet notes, %s feelings sent, %s selfie days, best streak %sd, and %s stars gathered together in %s 💗',
    coalesce((v_recap->>'sweet_notes_count')::int, 0),
    coalesce((v_recap->>'feelings_count')::int, 0),
    coalesce((v_recap->>'selfie_days')::int, 0),
    coalesce((v_recap->>'best_streak')::int, 0),
    coalesce((v_recap->>'stars_earned')::bigint, 0),
    v_year
  );

  insert into public.timeline_events (created_by, title, event_date, description)
    values (v_me, v_title, v_event_date, v_desc)
    returning * into v_inserted;

  return v_inserted;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Service-role-only stamp for optional gentle evening nudge push
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists evening_nudge_notified_day date;

-- ---------------------------------------------------------------------------
-- 4. Explicit function privileges & schema reload (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function public.playlist_items_guard() from public, anon, authenticated;
revoke execute on function public.year_in_review(int), public.save_year_in_review_to_timeline(int) from public, anon;
grant execute on function public.year_in_review(int), public.save_year_in_review_to_timeline(int) to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';

commit;
