-- =============================================================================
-- 0030: Surprises & Rewards + Accent Themes & Polish (Phase 8, v0.8.0)
-- Run ONCE in a new SQL query after 0001-0029 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0029.
--
-- Includes:
--   1. public.profiles.accent_theme (+ safe avatar/timezone checks & own-row grant)
--   2. public.get_star_breakdown() -- server-side totals, per-reason, local today, recent 30
--   3. public.pick_daily_surprise_memory() -- strictly safe real memory selector (internal)
--   4. public.open_daily_surprise(date) -- warm romantic daily box + opened_by + 5 capped stars
--   5. public.evaluate_room_unlocks() -- preserves all 10 ROOM_ITEMS + love notes + accent themes
--   6. public.sync_rewards() -- idempotent romantic/cozy badges & unlocks sync
--   7. public.snapshot_surprises() + updated public.get_corner_snapshot() (same 6 params)
--   8. Realtime publication additions for daily_surprises & badges_earned
--   9. Explicit SELECT-only client privileges on rewards tables + function grants
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. profiles.accent_theme + safe column checks
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists accent_theme text not null default 'blush';

alter table public.profiles
  drop constraint if exists profiles_accent_theme_valid,
  add constraint profiles_accent_theme_valid
    check (accent_theme in ('blush', 'lavender', 'mint', 'peach', 'sky', 'rose_gold'));

alter table public.profiles
  drop constraint if exists profiles_avatar_len,
  add constraint profiles_avatar_len
    check (avatar is null or char_length(avatar) <= 32);

alter table public.profiles
  drop constraint if exists profiles_timezone_len,
  add constraint profiles_timezone_len
    check (char_length(btrim(timezone)) between 1 and 80);

grant update (accent_theme) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 2. public.get_star_breakdown() -- avoids PostgREST 1,000-row cap
-- ---------------------------------------------------------------------------
create or replace function public.get_star_breakdown() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_total bigint := 0;
  v_my_total bigint := 0;
  v_other_total bigint := 0;
  v_today_earned bigint := 0;
  v_my_today_earned bigint := 0;
  v_by_reason jsonb := '[]'::jsonb;
  v_recent jsonb := '[]'::jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  v_total := coalesce(public.star_total(), 0);

  select coalesce(sum(amount)::bigint, 0) into v_my_total
    from public.star_ledger
   where user_id = v_me;

  select coalesce(sum(amount)::bigint, 0) into v_other_total
    from public.star_ledger
   where user_id <> v_me;

  select coalesce(sum(amount)::bigint, 0) into v_today_earned
    from public.star_ledger
   where created_at >= v_day_start
     and created_at < v_day_end;

  select coalesce(sum(amount)::bigint, 0) into v_my_today_earned
    from public.star_ledger
   where user_id = v_me
     and created_at >= v_day_start
     and created_at < v_day_end;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('reason', r.reason, 'total', r.total, 'count', r.cnt)
      order by r.total desc, r.reason asc
    ),
    '[]'::jsonb
  ) into v_by_reason
    from (
      select reason, sum(amount)::bigint as total, count(*)::int as cnt
        from public.star_ledger
       group by reason
    ) r;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rec.id,
        'user_id', rec.user_id,
        'amount', rec.amount,
        'reason', rec.reason,
        'created_at', rec.created_at
      )
      order by rec.created_at desc, rec.id desc
    ),
    '[]'::jsonb
  ) into v_recent
    from (
      select id, user_id, amount, reason, created_at
        from public.star_ledger
       order by created_at desc, id desc
       limit 30
    ) rec;

  return jsonb_build_object(
    'total', v_total,
    'myTotal', v_my_total,
    'otherTotal', v_other_total,
    'todayEarned', v_today_earned,
    'myTodayEarned', v_my_today_earned,
    'byReason', v_by_reason,
    'recent', v_recent
  );
end $$;

-- ---------------------------------------------------------------------------
-- 3. Internal safe memory picker for Daily Surprise Box
--    STRICTLY excludes drafts, soft-deleted rows, unrevealed wishlist items,
--    quiz/question answers, and locked future capsules/letters.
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
        case when n.kind = 'sweet' then '💗' else '🌱' end as emoji,
        'note'::text as source,
        ((n.created_at at time zone v_tz)::date)::text as source_date
      from public.notes n
      where n.is_draft = false
        and n.deleted_at is null
        and char_length(btrim(n.body)) > 0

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
-- 4. public.open_daily_surprise(p_day date default null)
-- ---------------------------------------------------------------------------
create or replace function public.open_daily_surprise(
  p_day date default null
) returns public.daily_surprises
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_day date;
  v_slot int;
  v_idx int;
  v_kind text;
  v_content jsonb;
  v_mem jsonb;
  v_row public.daily_surprises%rowtype;
  v_opened jsonb;
  v_already_opened boolean := false;

  v_compliments text[] := array[
    'You make even the sleepiest, most ordinary days feel like my favorite love story.',
    'If I could bottle the sound of your laugh, I would keep it right beside my heart forever.',
    'Loving you is the softest, easiest, happiest home I have ever known.',
    'Every time my phone lights up with your name, my whole heart does a little happy dance.',
    'You are my favorite hello, my warmest hug, and the sweetest part of every tomorrow.',
    'I still get butterflies thinking about how lucky I am that our paths found each other.',
    'Your kindness wraps around my day like a warm blanket fresh out of the dryer.',
    'Thank you for being my safe place, my favorite daydream, and my sweetest obsession.',
    'Even on busy days, a tiny thought of you turns the whole sky pastel pink.',
    'You have the prettiest way of making little moments feel like forever keepsakes.',
    'If you ever forget how adored you are, come back here—you are loved beyond words.',
    'My heart picks you in every morning sunrise, every rainy afternoon, and every starry night.'
  ];
  v_challenges text[] := array[
    'Send a sleepy selfie blowing a kiss—bonus giggles if your hair is messy.',
    'Leave a 15-second voice note saying one tiny thing you love about us today.',
    'Drop a sweet one-liner in Daily Notes describing a hug you want right now.',
    'Send your favorite photo or emoji that matches how deeply you miss your favorite person.',
    'Give the other person a tiny Promise coupon they can cash in this week.',
    'Pick a flower in Reach Out and tuck in one extra cheesy compliment with it.',
    'Write down one dreamy place you want to hold hands in and pin it to our Bucket List.',
    'Send a "good luck" or "proud of you" tap just to brighten the next five minutes.',
    'Share one song lyric that instantly reminds you of us.',
    'Draw a quick imaginary scene of our next cozy evening and describe it in two sentences.',
    'Answer today''s Question of the Day with the most lovey-dovey honesty you have.',
    'Tell the other person one cute thing they do that melts your heart every single time.'
  ];
  v_facts text[] := array[
    'Sea otters hold hands while they sleep so they never drift apart in the tide—just like us.',
    'Penguins search the whole beach for the single smoothest pebble to gift their favorite penguin.',
    'Swans and albatrosses mate for life and greet each other with little dancing rituals every season.',
    'Cuddling and hearing a loved one''s voice naturally slows your heartbeat and warms your mood.',
    'Tiny daily check-ins build stronger, happier love than rare grand gestures ever could.',
    'Wolves travel side by side through winter storms so the pack always stays warm and close.',
    'Smiling at someone you adore triggers mirror smiles—even through a tiny phone screen.',
    'Sweet little rituals like morning hellos become the golden memories you cherish years later.',
    'Beavers build cozy little lodges together and spend quiet winters sharing warm company inside.',
    'Writing down one gratitude a day trains your heart to notice twice as many soft moments.',
    'The warmth of a favorite memory can literally feel cozy, just like stepping into afternoon sunlight.',
    'Two hearts checking in from any timezone still beat under the very same moon tonight.'
  ];
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_day := coalesce(p_day, (now() at time zone v_tz)::date);
  if abs(v_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  if not exists (select 1 from public.daily_surprises where day = v_day) then
    v_slot := ((abs(v_day - date '2026-01-01')) % 4)::int;
    v_idx := (((abs(v_day - date '2026-01-01')) / 4) % 12)::int + 1;

    if v_slot = 0 then
      v_kind := 'compliment';
      v_content := jsonb_build_object(
        'title', 'A tiny love note for today',
        'body', v_compliments[v_idx],
        'emoji', '💗',
        'opened_by', '[]'::jsonb
      );
    elsif v_slot = 1 then
      v_mem := public.pick_daily_surprise_memory(v_day, v_tz);
      if v_mem is not null then
        v_kind := 'memory';
        v_content := v_mem || jsonb_build_object('opened_by', '[]'::jsonb);
      else
        v_kind := 'compliment';
        v_content := jsonb_build_object(
          'title', 'A tiny love note for today',
          'body', v_compliments[v_idx],
          'emoji', '💗',
          'opened_by', '[]'::jsonb
        );
      end if;
    elsif v_slot = 2 then
      v_kind := 'challenge';
      v_content := jsonb_build_object(
        'title', 'Today''s tiny sweet dare',
        'body', v_challenges[v_idx],
        'emoji', '💌',
        'opened_by', '[]'::jsonb
      );
    else
      v_kind := 'fact';
      v_content := jsonb_build_object(
        'title', 'A cozy little love fact',
        'body', v_facts[v_idx],
        'emoji', '✨',
        'opened_by', '[]'::jsonb
      );
    end if;

    insert into public.daily_surprises (day, kind, content)
    values (v_day, v_kind, v_content)
    on conflict (day) do nothing;
  end if;

  select * into v_row
    from public.daily_surprises
   where day = v_day
   for update;

  if jsonb_typeof(v_row.content->'opened_by') = 'array' then
    v_opened := v_row.content->'opened_by';
  else
    v_opened := '[]'::jsonb;
  end if;

  v_already_opened := v_opened ? v_me::text;

  if not v_already_opened then
    v_opened := v_opened || to_jsonb(v_me::text);
    update public.daily_surprises
       set content = jsonb_set(coalesce(content, '{}'::jsonb), '{opened_by}', v_opened, true)
     where id = v_row.id
     returning * into v_row;

    perform public.award_stars_capped(v_me, 5, 'daily_surprise', 'daily_surprises', v_row.id, 1);
    perform public.emit_event(
      'surprise_opened',
      v_me,
      jsonb_build_object('surprise_id', v_row.id, 'day', v_row.day, 'kind', v_row.kind)
    );
  end if;

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Update evaluate_room_unlocks() (preserves all 10 ROOM_ITEMS + adds Phase 8)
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

  -- Existing 10 ROOM_ITEMS (preserved verbatim from 0005)
  if v_selfies >= 1 then earned := array_append(earned, 'cozy_rug'); end if;
  if v_streak >= 3 or v_stars >= 50 then earned := array_append(earned, 'fairy_lights'); end if;
  if v_level >= 2 then earned := array_append(earned, 'star_pillow'); end if;
  if v_level >= 3 or v_streak >= 7 then earned := array_append(earned, 'ribbon_collar'); end if;
  if v_stars >= 100 then earned := array_append(earned, 'window_plant'); end if;
  if v_streak >= 7 then earned := array_append(earned, 'teacup_set'); end if;
  if v_level >= 5 or v_streak >= 14 then earned := array_append(earned, 'flower_crown'); end if;
  if v_days >= 30 or v_stars >= 250 then earned := array_append(earned, 'cloud_mobile'); end if;
  if v_streak >= 30 or v_stars >= 500 then earned := array_append(earned, 'tiny_scarf'); end if;
  if v_days >= 100 or v_stars >= 1000 then earned := array_append(earned, 'moon_lamp'); end if;

  -- Phase 8: Hidden romantic love notes
  if v_stars >= 50 or v_selfies >= 2 then earned := array_append(earned, 'love_note_1'); end if;
  if v_stars >= 150 or v_streak >= 7 then earned := array_append(earned, 'love_note_2'); end if;
  if v_stars >= 350 or v_days >= 30 then earned := array_append(earned, 'love_note_3'); end if;
  if v_stars >= 750 or v_days >= 100 then earned := array_append(earned, 'love_note_4'); end if;

  -- Phase 8: Bonus accent palettes ('blush' is unlocked by default)
  if v_stars >= 50 or v_level >= 2 then earned := array_append(earned, 'theme_lavender'); end if;
  if v_stars >= 100 or v_streak >= 3 then earned := array_append(earned, 'theme_mint'); end if;
  if v_stars >= 200 or v_level >= 4 then earned := array_append(earned, 'theme_peach'); end if;
  if v_stars >= 350 or v_streak >= 7 then earned := array_append(earned, 'theme_sky'); end if;
  if v_stars >= 600 or v_days >= 100 then earned := array_append(earned, 'theme_rose_gold'); end if;

  foreach k in array earned loop
    insert into public.room_unlocks (item_key) values (k) on conflict (item_key) do nothing;
    if found then
      perform public.emit_event('room_unlock', auth.uid(), jsonb_build_object('item_key', k));
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. public.sync_rewards() -- idempotent badges + unlocks engine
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
  if v_night_owl >= 3 then v_earned := array_append(v_earned, 'night_owl_duo'); end if;
  if v_letters >= 3 then v_earned := array_append(v_earned, 'love_letter_writer'); end if;
  if v_voice >= 5 then v_earned := array_append(v_earned, 'voice_keeper'); end if;
  if v_capsules >= 3 then v_earned := array_append(v_earned, 'capsule_dreamer'); end if;
  if v_goals_done >= 3 then v_earned := array_append(v_earned, 'garden_keepers'); end if;
  if v_quiz_both >= 5 then v_earned := array_append(v_earned, 'quiz_soulmates'); end if;
  if v_tot_matches >= 5 then v_earned := array_append(v_earned, 'this_or_that_sync'); end if;
  if v_visited >= 3 then v_earned := array_append(v_earned, 'world_travelers'); end if;
  if v_wishes_done >= 1 then v_earned := array_append(v_earned, 'wish_granters'); end if;
  if v_stars >= 250 then v_earned := array_append(v_earned, 'star_collectors_250'); end if;
  if v_days >= 100 then v_earned := array_append(v_earned, 'day_100_together'); end if;
  if v_feelings >= 10 then v_earned := array_append(v_earned, 'cuddle_keepers'); end if;
  if v_notes_and_grat >= 10 then v_earned := array_append(v_earned, 'sweet_scribes'); end if;

  foreach b in array v_earned loop
    insert into public.badges_earned (badge_key) values (b) on conflict (badge_key) do nothing;
    if found then
      perform public.emit_event('badge_earned', v_me, jsonb_build_object('badge_key', b));
    end if;
  end loop;

  select coalesce(jsonb_agg(to_jsonb(be) order by be.earned_at asc, be.badge_key asc), '[]'::jsonb)
    into v_badges_json
    from public.badges_earned be;

  select coalesce(jsonb_agg(to_jsonb(ru) order by ru.unlocked_at asc, ru.item_key asc), '[]'::jsonb)
    into v_unlocks_json
    from public.room_unlocks ru;

  return jsonb_build_object(
    'badges', v_badges_json,
    'unlocks', v_unlocks_json
  );
end $$;

-- ---------------------------------------------------------------------------
-- 7. Modular snapshot_surprises() + updated get_corner_snapshot() (exact 6 params)
-- ---------------------------------------------------------------------------
create or replace function public.snapshot_surprises(
  p_me uuid,
  p_day date,
  p_now timestamptz
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid;
  v_badges_count int := 0;
  v_unlockables_count int := 0;
  v_opened_by_me boolean := false;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  v_me := coalesce(auth.uid(), p_me);
  if v_me is null then
    raise exception 'not a member';
  end if;

  select count(*)::int into v_badges_count from public.badges_earned;
  select count(*)::int into v_unlockables_count from public.room_unlocks;

  select coalesce(
    case
      when jsonb_typeof(ds.content->'opened_by') = 'array' then (ds.content->'opened_by') ? v_me::text
      else false
    end,
    false
  ) into v_opened_by_me
    from public.daily_surprises ds
   where ds.day = p_day
   limit 1;
  v_opened_by_me := coalesce(v_opened_by_me, false);

  return jsonb_build_object(
    'badgesCount', v_badges_count,
    'unlockablesCount', v_unlockables_count,
    'dailySurpriseOpenedByMe', v_opened_by_me,
    'unreadSurprise', not v_opened_by_me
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
    'events', v_events
  ) || v_reach_out || v_memories || v_play_adventures || v_surprises;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Supabase Realtime publication for daily_surprises & badges_earned
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['daily_surprises', 'badges_earned'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
-- Rewards tables remain strictly SELECT-only for authenticated clients.
revoke insert, update, delete, truncate on
  public.daily_surprises,
  public.badges_earned,
  public.room_unlocks,
  public.star_ledger
from public, anon, authenticated;

grant select on
  public.daily_surprises,
  public.badges_earned,
  public.room_unlocks,
  public.star_ledger
to authenticated;

-- Internal helpers stay non-callable by clients.
revoke execute on function
  public.evaluate_room_unlocks(),
  public.pick_daily_surprise_memory(date, text)
from public, anon, authenticated;

-- Client-facing Phase 8 RPCs (members only; each checks is_member()).
revoke execute on function
  public.get_star_breakdown(),
  public.open_daily_surprise(date),
  public.sync_rewards(),
  public.snapshot_surprises(uuid, date, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
from public, anon;

grant execute on function
  public.get_star_breakdown(),
  public.open_daily_surprise(date),
  public.sync_rewards(),
  public.snapshot_surprises(uuid, date, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
