-- =============================================================================
-- 0032: Progressive long-term unlocks, 2 default themes (blush & berry_milk),
--       Cotton Candy & Pawprint Cozy (Pet Level 15) themes
-- Run ONCE in a new SQL query after 0001-0031 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0031.
--
-- Includes:
--   1. Updated profiles.accent_theme CHECK (8 full themes: blush, berry_milk,
--      lavender, mint, buttercup, cotton_candy, pet_paws, rose_gold).
--   2. Removes obsolete theme_berry_milk unlock row (berry_milk is now default).
--   3. Scales shared pet XP formula from 50 -> 250 XP per level in award_stars()
--      and recalculates existing pet_state.level (~1.2-1.5 months to Level 15).
--   4. Progressive long-term thresholds in evaluate_room_unlocks() (all 10
--      ROOM_ITEMS, 4 hidden pet notes, 6 locked themes including pet_paws at
--      Pet Level 15 ONLY).
--   5. Progressive long-term thresholds in sync_rewards() for the 16 badges.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Profiles theme CHECK (8 themes; blush & berry_milk unlocked by default)
-- ---------------------------------------------------------------------------
update public.profiles
   set accent_theme = 'blush'
 where accent_theme is null
    or accent_theme not in (
      'blush', 'berry_milk', 'lavender', 'mint', 'buttercup', 'cotton_candy', 'pet_paws', 'rose_gold'
    );

alter table public.profiles
  drop constraint if exists profiles_accent_theme_valid,
  add constraint profiles_accent_theme_valid
    check (accent_theme in (
      'blush', 'berry_milk', 'lavender', 'mint', 'buttercup', 'cotton_candy', 'pet_paws', 'rose_gold'
    ));

-- berry_milk is now unlocked by default alongside blush.
delete from public.room_unlocks
 where item_key = 'theme_berry_milk';

-- ---------------------------------------------------------------------------
-- 2. Scale shared pet leveling: 250 XP per level (was 50)
-- ---------------------------------------------------------------------------
create or replace function public.award_stars(
  p_user uuid,
  p_amount int,
  p_reason text,
  p_ref_table text,
  p_ref_id uuid
) returns boolean
  language plpgsql security definer set search_path = public as
$$
begin
  if p_user is null or p_amount is null or p_amount <= 0 or p_reason is null then
    return false;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return false;
  end if;

  insert into public.star_ledger (user_id, amount, reason, ref_table, ref_id)
  values (p_user, p_amount, p_reason, p_ref_table, p_ref_id)
  on conflict (user_id, reason, ref_table, ref_id) do nothing;
  if not found then
    return false;
  end if;

  -- Stars grow the shared pet: 250 XP per level, and a little happiness boost.
  update public.pet_state
     set xp = xp + p_amount,
         level = 1 + ((xp + p_amount) / 250),
         happiness = least(100, happiness + 2)
   where id is not null;

  perform public.evaluate_room_unlocks();
  return true;
end $$;

-- Recalculate existing pet level safely to match 250 XP/level.
update public.pet_state
   set level = 1 + (greatest(0, xp) / 250)
 where id is not null;

-- ---------------------------------------------------------------------------
-- 3. Progressive evaluate_room_unlocks() (easy start -> long-term goals)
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
           else greatest(0, (select max((now() at time zone p.timezone)::date) from public.profiles p) - s.start_date + 1)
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

-- ---------------------------------------------------------------------------
-- 4. Progressive sync_rewards() -- 16 romantic & cozy badges
-- ---------------------------------------------------------------------------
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
  select count(*)::int into v_capsules from public.capsules;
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
           else greatest(0, (select max((now() at time zone p.timezone)::date) from public.profiles p) - s.start_date + 1)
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
-- 5. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.award_stars(uuid, int, text, text, uuid),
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
