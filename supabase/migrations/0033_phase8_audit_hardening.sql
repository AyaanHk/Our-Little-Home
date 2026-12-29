-- =============================================================================
-- 0033: Phase 8 Audit Hardening
-- Run ONCE in a new SQL query after 0001-0032 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0032.
--
-- Includes:
--   1. Server-side BEFORE UPDATE trigger on public.profiles enforcing that locked
--      custom themes exist in public.room_unlocks ('theme_' || new.accent_theme),
--      plus one-time cleanup resetting any locked theme (including prior lavender)
--      back to 'blush'.
--   2. Safe joyful public.pick_daily_surprise_memory(): filters notes to
--      kind = 'sweet' (NEVER surfaces unresolved 'wish' rows) and unions
--      public.gratitude_items.
--   3. Null/empty timezone guard on v_days in evaluate_room_unlocks() and
--      sync_rewards(), plus sealed-capsule timing-hint protection in
--      sync_rewards() (counts only unlocked capsules or caller's own).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Enforce unlocked custom themes server-side + reset stale locked themes
-- ---------------------------------------------------------------------------
create or replace function public.profiles_accent_theme_guard() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null
     and new.accent_theme is distinct from old.accent_theme
     and new.accent_theme not in ('blush', 'berry_milk') then
    if not exists (
      select 1 from public.room_unlocks
       where item_key = 'theme_' || new.accent_theme
    ) then
      raise exception 'That theme is still locked.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_accent_theme_guard on public.profiles;
create trigger profiles_accent_theme_guard before update on public.profiles
  for each row execute function public.profiles_accent_theme_guard();

-- One-time cleanup: reset any profile holding a locked theme not yet earned
-- (e.g. profiles left on 'lavender' from v0.8.0-v0.8.2 before 0032 relocked it).
update public.profiles p
   set accent_theme = 'blush'
 where p.accent_theme not in ('blush', 'berry_milk')
   and not exists (
     select 1 from public.room_unlocks ru
      where ru.item_key = 'theme_' || p.accent_theme
   );

-- ---------------------------------------------------------------------------
-- 2. Joyful-only Daily Surprise memory picker (sweet notes + gratitude jar)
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
    'source_date', pool.source_date
  ) into v_out
    from (
      select
        n.id,
        'A sweet note from us'::text as title,
        left(btrim(n.body), 240) as body,
        '💗'::text as emoji,
        'note'::text as source,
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
        coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date)::text as source_date
      from public.bucket_places bp
      where bp.status = 'visited'
    ) pool
   order by md5(p_day::text || ':' || pool.id::text)
   limit 1;

  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Null/empty timezone guard in evaluate_room_unlocks() & sync_rewards()
--    + sealed-capsule timing-hint protection in sync_rewards()
-- ---------------------------------------------------------------------------
create or replace function public.evaluate_room_unlocks() returns void
  language plpgsql security definer set search_path = public as
$$
declare
  v_selfies int;
  v_streak int;
  v_stars bigint;
  v_level int;
  v_days int;
  k text;
  earned text[] := '{}';
begin
  select count(*) into v_selfies from public.selfies where status = 'confirmed';
  v_streak := public.show_up_streak_days();
  select coalesce(sum(amount), 0) into v_stars from public.star_ledger;
  select coalesce(max(level), 1) into v_level from public.pet_state;
  select case
           when s.start_date is null then 0
           else greatest(
             0,
             (select max((now() at time zone coalesce(nullif(btrim(p.timezone), ''), 'UTC'))::date)
                from public.profiles p) - s.start_date + 1
           )
         end
    into v_days
    from public.app_settings s
   limit 1;
  v_days := coalesce(v_days, 0);

  -- Existing 10 ROOM_ITEMS (top 3 easy early wins, progressively harder)
  if v_selfies >= 1 then earned := array_append(earned, 'cozy_rug'); end if;
  if v_streak >= 3 or v_stars >= 200 then earned := array_append(earned, 'fairy_lights'); end if;
  if v_level >= 2 then earned := array_append(earned, 'star_pillow'); end if;
  if v_level >= 4 or v_streak >= 7 then earned := array_append(earned, 'ribbon_collar'); end if;
  if v_stars >= 1000 then earned := array_append(earned, 'window_plant'); end if;
  if v_streak >= 14 then earned := array_append(earned, 'teacup_set'); end if;
  if v_level >= 10 or v_streak >= 21 then earned := array_append(earned, 'flower_crown'); end if;
  if v_days >= 45 or v_stars >= 3500 then earned := array_append(earned, 'cloud_mobile'); end if;
  if v_streak >= 45 or v_stars >= 6000 then earned := array_append(earned, 'tiny_scarf'); end if;
  if v_days >= 120 or v_stars >= 10000 then earned := array_append(earned, 'moon_lamp'); end if;

  -- Hidden notes from the pet
  if v_stars >= 200 or v_selfies >= 4 then earned := array_append(earned, 'love_note_1'); end if;
  if v_stars >= 1000 or v_streak >= 14 then earned := array_append(earned, 'love_note_2'); end if;
  if v_stars >= 3000 or v_days >= 45 then earned := array_append(earned, 'love_note_3'); end if;
  if v_stars >= 8000 or v_days >= 120 then earned := array_append(earned, 'love_note_4'); end if;

  -- Full custom themes ('blush' and 'berry_milk' are unlocked by default)
  -- Evenly spaced progression ending at 100 days (pet theme strictly Pet Level 15)
  if v_stars >= 750 or v_streak >= 10 then earned := array_append(earned, 'theme_rose_gold'); end if;
  if v_stars >= 2000 or v_streak >= 25 then earned := array_append(earned, 'theme_mint'); end if;
  if v_stars >= 3500 or v_streak >= 45 then earned := array_append(earned, 'theme_cotton_candy'); end if;
  if v_stars >= 5500 or v_streak >= 70 then earned := array_append(earned, 'theme_buttercup'); end if;
  if v_stars >= 7500 or v_days >= 100 then earned := array_append(earned, 'theme_lavender'); end if;
  -- Cozy Paws is strictly Pet Level 15 ONLY (~1.2-1.5 months of daily shared use)
  if v_level >= 15 then earned := array_append(earned, 'theme_pet_paws'); end if;

  foreach k in array earned loop
    insert into public.room_unlocks (item_key) values (k) on conflict (item_key) do nothing;
    if found then
      perform public.emit_event('room_unlock', auth.uid(), jsonb_build_object('item_key', k));
    end if;
  end loop;
end $$;

create or replace function public.sync_rewards() returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_selfies int := 0;
  v_best_streak int := 0;
  v_night_owl int := 0;
  v_letters int := 0;
  v_voice int := 0;
  v_capsules int := 0;
  v_goals_done int := 0;
  v_quiz_both int := 0;
  v_tot_matches int := 0;
  v_visited int := 0;
  v_wishes_done int := 0;
  v_stars bigint := 0;
  v_days int := 0;
  v_feelings int := 0;
  v_notes_and_grat int := 0;
  v_earned text[] := '{}';
  b text;
  v_badges_json jsonb := '[]'::jsonb;
  v_unlocks_json jsonb := '[]'::jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  perform public.evaluate_room_unlocks();

  select count(*)::int into v_selfies from public.selfies where status = 'confirmed';
  v_best_streak := coalesce((public.show_up_streak_summary()->>'best')::int, 0);

  select (
    (select count(*)::int
       from public.feelings f
       join public.profiles p on p.id = f.from_id
      where extract(hour from (f.created_at at time zone coalesce(nullif(btrim(p.timezone), ''), 'UTC')))::int in (23, 0, 1, 2, 3))
    +
    (select count(*)::int
       from public.notes n
       join public.profiles p on p.id = n.author_id
      where n.is_draft = false
        and n.deleted_at is null
        and extract(hour from (n.created_at at time zone coalesce(nullif(btrim(p.timezone), ''), 'UTC')))::int in (23, 0, 1, 2, 3))
  ) into v_night_owl;

  select count(*)::int into v_letters from public.letters;
  select count(*)::int into v_voice from public.voice_notes;
  -- Only count unlocked capsules or capsules created by the caller (no timing hint on partner's secret future capsules).
  select count(*)::int into v_capsules
    from public.capsules
   where unlock_at <= now() or author_id = v_me;
  select count(*)::int into v_goals_done from public.goals where completed_at is not null;

  select count(*)::int into v_quiz_both
    from (
      select qa.question_id, qa.about_id
        from public.quiz_answers qa
       group by qa.question_id, qa.about_id
      having count(distinct qa.answered_by) = 2
    ) qx;

  select count(*)::int into v_tot_matches
    from (
      select tc.pair_id
        from public.this_or_that_choices tc
       group by tc.pair_id
      having count(distinct tc.user_id) = 2
         and count(distinct tc.choice) = 1
    ) tx;

  select count(*)::int into v_visited from public.bucket_places where status = 'visited';
  select count(*)::int into v_wishes_done from public.wishlist_items where got_it = true;
  v_stars := coalesce(public.star_total(), 0);

  select case
           when s.start_date is null then 0
           else greatest(
             0,
             (select max((now() at time zone coalesce(nullif(btrim(p.timezone), ''), 'UTC'))::date)
                from public.profiles p) - s.start_date + 1
           )
         end
    into v_days
    from public.app_settings s
   limit 1;
  v_days := coalesce(v_days, 0);

  select count(*)::int into v_feelings from public.feelings;
  select (
    (select count(*)::int from public.notes where is_draft = false and deleted_at is null)
    +
    (select count(*)::int from public.gratitude_items)
  ) into v_notes_and_grat;

  if v_selfies >= 1 then v_earned := array_append(v_earned, 'first_selfie'); end if;
  if v_best_streak >= 7 then v_earned := array_append(v_earned, 'streak_7'); end if;
  if v_best_streak >= 30 then v_earned := array_append(v_earned, 'streak_30'); end if;
  if v_night_owl >= 10 then v_earned := array_append(v_earned, 'night_owl_duo'); end if;
  if v_letters >= 5 then v_earned := array_append(v_earned, 'love_letter_writer'); end if;
  if v_voice >= 15 then v_earned := array_append(v_earned, 'voice_keeper'); end if;
  if v_capsules >= 5 then v_earned := array_append(v_earned, 'capsule_dreamer'); end if;
  if v_goals_done >= 5 then v_earned := array_append(v_earned, 'garden_keepers'); end if;
  if v_quiz_both >= 15 then v_earned := array_append(v_earned, 'quiz_soulmates'); end if;
  if v_tot_matches >= 20 then v_earned := array_append(v_earned, 'this_or_that_sync'); end if;
  if v_visited >= 5 then v_earned := array_append(v_earned, 'world_travelers'); end if;
  if v_wishes_done >= 3 then v_earned := array_append(v_earned, 'wish_granters'); end if;
  if v_stars >= 2500 then v_earned := array_append(v_earned, 'star_collectors_250'); end if;
  if v_days >= 100 then v_earned := array_append(v_earned, 'day_100_together'); end if;
  if v_feelings >= 50 then v_earned := array_append(v_earned, 'cuddle_keepers'); end if;
  if v_notes_and_grat >= 30 then v_earned := array_append(v_earned, 'sweet_scribes'); end if;

  foreach b in array v_earned loop
    insert into public.badges_earned (badge_key) values (b) on conflict (badge_key) do nothing;
    if found then
      perform public.emit_event('badge_earned', v_me, jsonb_build_object('badge_key', b));
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', be.id,
    'badge_key', be.badge_key,
    'earned_at', be.earned_at
  ) order by be.earned_at asc), '[]'::jsonb)
    into v_badges_json
    from public.badges_earned be;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ru.id,
    'item_key', ru.item_key,
    'unlocked_at', ru.unlocked_at
  ) order by ru.unlocked_at asc), '[]'::jsonb)
    into v_unlocks_json
    from public.room_unlocks ru;

  return jsonb_build_object(
    'badges', v_badges_json,
    'unlocks', v_unlocks_json
  );
end $$;

-- ---------------------------------------------------------------------------
-- 4. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.profiles_accent_theme_guard(),
  public.pick_daily_surprise_memory(date, text),
  public.evaluate_room_unlocks()
from public, anon, authenticated;

revoke execute on function
  public.sync_rewards()
from public, anon;

grant execute on function
  public.sync_rewards()
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
