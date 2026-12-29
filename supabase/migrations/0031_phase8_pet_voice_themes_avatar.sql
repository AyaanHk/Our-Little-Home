-- =============================================================================
-- 0031: Pet-voiced surprises, full custom themes & avatar photos (Phase 8 Polish)
-- Run ONCE in a new SQL query after 0001-0030 (choose "Run with RLS").
-- Single atomic transaction, idempotent, Mode A & Mode B safe explicit privileges.
-- Does NOT touch migrations 0001-0030.
--
-- Includes:
--   1. Updated profiles.accent_theme CHECK (blush, lavender, mint, buttercup, berry_milk, rose_gold)
--      with Blush Rose & Lavender Dream unlocked by default (2 default themes).
--   2. Widened profiles.avatar CHECK (<= 160 chars) for compressed storage paths avatars/<uid>/<id>.webp.
--   3. Storage RLS policies on storage.objects for memories/avatars/<uid>/* (preserving all existing folders).
--   4. Pet-voiced public.open_daily_surprise(date) using live pet name (e.g. Junie).
--   5. Updated public.evaluate_room_unlocks() preserving all 10 ROOM_ITEMS + 4 love_note_* + 4 locked themes.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Custom themes (2 default: blush & lavender) + avatar path length check
-- ---------------------------------------------------------------------------
update public.profiles
   set accent_theme = 'blush'
 where accent_theme is null
    or accent_theme not in ('blush', 'lavender', 'mint', 'buttercup', 'berry_milk', 'rose_gold');

alter table public.profiles
  drop constraint if exists profiles_accent_theme_valid,
  add constraint profiles_accent_theme_valid
    check (accent_theme in ('blush', 'lavender', 'mint', 'buttercup', 'berry_milk', 'rose_gold'));

alter table public.profiles
  drop constraint if exists profiles_avatar_len,
  add constraint profiles_avatar_len
    check (avatar is null or char_length(avatar) <= 160);

-- Remove obsolete theme unlock keys from 0030 (lavender is now unlocked by default; peach/sky replaced).
delete from public.room_unlocks
 where item_key in ('theme_peach', 'theme_sky', 'theme_lavender');

-- ---------------------------------------------------------------------------
-- 2. Storage policies for memories/avatars/<uid>/* (preserves 0023 + 0029 rules)
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in (
        'capsules', 'letters', 'notes', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars'
      )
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
      or (
        coalesce((storage.foldername(name))[1], '') = 'bucket'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.bucket_places bp
             where bp.photo_path = name
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'adventures'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.adventure_ideas ai
             where ai.photo_path = name
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'avatars'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.profiles pr
             where pr.avatar = name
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
          coalesce((storage.foldername(name))[1], '') not in (
            'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars'
          )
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
        and coalesce((storage.foldername(name))[1], '') in (
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars'
        )
        and (storage.foldername(name))[2] = auth.uid()::text
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'adventures'
        and public.is_member()
        and not exists (
          select 1 from public.adventure_ideas ai where ai.photo_path = name
        )
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'bucket'
        and public.is_member()
        and not exists (
          select 1 from public.bucket_places bp where bp.photo_path = name
        )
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
-- 3. Pet-voiced public.open_daily_surprise(p_day date default null)
--    All pre-written lines are written by the shared pet (e.g. Junie) to both!
-- ---------------------------------------------------------------------------
create or replace function public.open_daily_surprise(
  p_day date default null
) returns public.daily_surprises
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_pet_name text := 'Biscuit';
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
    'Woof! Even from my cozy rug I can tell you two make the sweetest, happiest team in the whole world.',
    'If I could stash every giggle you two share in my treat jar, it would overflow onto the porch!',
    'My tail does a double wiggle every time either of you opens our little home to say hi.',
    'I chewed on zero slippers today just to tell you: the way you love each other is my favorite story.',
    'Watching you two leave tiny notes for each other makes my floppy ears perk straight up with joy.',
    'You two are my favorite cozy humans—warm blankets, sunny windows, and extra belly rubs rolled into one.',
    'Big pawprint promise: I am guarding every sweet memory you keep right here until I am an old sleepy pup.',
    'Sometimes I curl up by the window and wonder how two hearts got lucky enough to find each other like this.',
    'You both turn sleepy ordinary days into pastel-pink keepsakes, and I am so proud to live in your corner!',
    'Sending one nose boop to each of you for being so gentle, silly, and deeply in love.',
    'Whenever one of you misses the other, I quietly save an extra cuddle spot on the couch for both of you.',
    'Out of all the corners on the whole internet, yours smells like warm sunshine, kindness, and forever.'
  ];
  v_challenges text[] := array[
    'Paws up! Send a sleepy selfie blowing a kiss—I approve messy hair and goofy smiles.',
    'Drop a 15-second voice note saying one tiny thing you adore about the other human. My ears are ready!',
    'Leave a sweet one-liner in Daily Notes describing the hug you want right now. Bonus imaginary treats!',
    'Send your favorite feeling tap or flower right now—I will pretend I helped pick it from the yard.',
    'Tuck a tiny Promise coupon into Reach Out so your favorite person has a surprise to cash in soon.',
    'Pin one dreamy place you two want to stroll past (and maybe bring a puppy!) onto our Bucket List.',
    'Send a "good luck" or "proud of you" tap just to make the other phone buzz with happy wiggles.',
    'Share one song lyric that reminds you of your favorite person while I hum along in puppy squeaks.',
    'Describe your next cozy evening together in two sentences—snacks included, obviously.',
    'Answer today''s Question of the Day with your softest, most lovey-dovey honesty!',
    'Tell the other human one tiny habit of theirs that always melts your heart. I promise not to bark.',
    'Take one slow deep breath, smile at a memory of the two of you, and send a little hug button.'
  ];
  v_facts text[] := array[
    'I learned this one by the window: sea otters hold hands while they sleep so they never drift apart—just like you two!',
    'Did you know penguins hunt the whole beach for the smoothest pebble to gift their favorite penguin? Better than my best stick.',
    'Swans mate for life and greet each other with little dancing rituals—kind of like my zoomies when you both check in!',
    'Hearing your favorite person''s voice really does slow your heartbeat and make everything feel warm and safe.',
    'Tiny daily check-ins build way stronger, happier love than rare big gestures. I am basically a wise puppy now.',
    'Wolves travel side by side through chilly storms so everyone stays warm and close—pack goals right there.',
    'Smiling at someone you adore triggers mirror smiles, even right through a tiny glowing phone screen.',
    'Sweet little rituals like morning hellos turn into the golden keepsakes you two will smile at years from now.',
    'Beavers build cozy little wooden homes together and spend quiet winters curled up inside—just like our treehouse!',
    'Dropping one thank-you into our Gratitude Jar helps your heart spot twice as many soft little moments.',
    'Thinking of a happy shared memory can actually make you feel physically warmer, like napping in a sunbeam.',
    'Two hearts checking in from any timezone still nap under the exact same moon tonight. Sweet dreams from your pup!'
  ];
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  select coalesce(
    (select nullif(btrim(name), '') from public.pet_state limit 1),
    (select nullif(btrim(pet_name), '') from public.app_settings limit 1),
    'Biscuit'
  ) into v_pet_name;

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
        'title', 'A pawprint note from ' || v_pet_name,
        'body', v_compliments[v_idx],
        'emoji', '🐾',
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
          'title', 'A pawprint note from ' || v_pet_name,
          'body', v_compliments[v_idx],
          'emoji', '🐾',
          'opened_by', '[]'::jsonb
        );
      end if;
    elsif v_slot = 2 then
      v_kind := 'challenge';
      v_content := jsonb_build_object(
        'title', v_pet_name || '''s tiny dare for you two',
        'body', v_challenges[v_idx],
        'emoji', '💌',
        'opened_by', '[]'::jsonb
      );
    else
      v_kind := 'fact';
      v_content := jsonb_build_object(
        'title', 'A cozy fact from ' || v_pet_name,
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
-- 4. Update evaluate_room_unlocks() (2 default themes: blush & lavender)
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

  -- Hidden notes from the pet
  if v_stars >= 50 or v_selfies >= 2 then earned := array_append(earned, 'love_note_1'); end if;
  if v_stars >= 150 or v_streak >= 7 then earned := array_append(earned, 'love_note_2'); end if;
  if v_stars >= 350 or v_days >= 30 then earned := array_append(earned, 'love_note_3'); end if;
  if v_stars >= 750 or v_days >= 100 then earned := array_append(earned, 'love_note_4'); end if;

  -- Full custom themes ('blush' and 'lavender' are unlocked by default)
  if v_stars >= 50 or v_streak >= 3 then earned := array_append(earned, 'theme_mint'); end if;
  if v_stars >= 100 or v_level >= 3 then earned := array_append(earned, 'theme_buttercup'); end if;
  if v_stars >= 250 or v_streak >= 7 then earned := array_append(earned, 'theme_berry_milk'); end if;
  if v_stars >= 500 or v_days >= 100 then earned := array_append(earned, 'theme_rose_gold'); end if;

  foreach k in array earned loop
    insert into public.room_unlocks (item_key) values (k) on conflict (item_key) do nothing;
    if found then
      perform public.emit_event('room_unlock', auth.uid(), jsonb_build_object('item_key', k));
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.evaluate_room_unlocks()
from public, anon, authenticated;

revoke execute on function
  public.open_daily_surprise(date)
from public, anon;

grant execute on function
  public.open_daily_surprise(date)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
