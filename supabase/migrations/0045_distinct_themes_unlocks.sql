-- =============================================================================
-- 0045_distinct_themes_unlocks.sql
-- Locks the 5 redesigned distinct themes (keeping DB keys for compatibility):
--   - spring_blossom  -> Matcha Latte        (300 stars or 5 confirmed selfies)
--   - summer_dusk     -> Peach Sherbet       (1,500 stars or 10 sweet notes)
--   - cozy_winter     -> Ocean Pearl         (2,500 stars or 5 letters)
--   - valentines      -> Cherry Mocha        (4,500 stars or 30 feelings sent)
--   - new_year        -> Midnight Starlight  (6,500 stars or 50 days of us)
-- Only 'blush' and 'berry_milk' remain unlocked by default.
-- Safe to run twice, never deletes user memories.
-- =============================================================================

begin;

create or replace function public.profiles_accent_theme_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated'
     and auth.uid() is not null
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

create or replace function public.evaluate_room_unlocks() returns void
  language plpgsql security definer set search_path = public as
$$
declare
  v_selfies int;
  v_streak int;
  v_stars bigint;
  v_level int;
  v_days int;
  v_notes int;
  v_letters int;
  v_feelings int;
  k text;
  earned text[] := '{}';
begin
  select count(*) into v_selfies from public.selfies where status = 'confirmed';
  v_streak := public.show_up_streak_days();
  select coalesce(sum(amount), 0) into v_stars from public.star_ledger;
  select coalesce(max(level), 1) into v_level from public.pet_state;
  select count(*) into v_notes from public.notes where is_draft = false and deleted_at is null and kind = 'sweet';
  select count(*) into v_letters from public.letters;
  select count(*) into v_feelings from public.feelings;
  select case
           when s.start_date is null then 0
           else greatest(0, (select max((now() at time zone p.timezone)::date) from public.profiles p) - s.start_date + 1)
         end
    into v_days
    from public.app_settings s
   limit 1;
  v_days := coalesce(v_days, 0);

  -- Existing 10 ROOM_ITEMS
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

  -- Original 6 unlockable themes ('blush' & 'berry_milk' unlocked by default)
  if v_stars >= 750 or v_streak >= 10 then earned := array_append(earned, 'theme_rose_gold'); end if;
  if v_stars >= 2000 or v_streak >= 25 then earned := array_append(earned, 'theme_mint'); end if;
  if v_stars >= 3500 or v_streak >= 45 then earned := array_append(earned, 'theme_cotton_candy'); end if;
  if v_stars >= 5500 or v_streak >= 70 then earned := array_append(earned, 'theme_buttercup'); end if;
  if v_stars >= 7500 or v_days >= 100 then earned := array_append(earned, 'theme_lavender'); end if;
  if v_level >= 15 then earned := array_append(earned, 'theme_pet_paws'); end if;

  -- 5 distinct new locked themes
  if v_stars >= 300 or v_selfies >= 5 then earned := array_append(earned, 'theme_spring_blossom'); end if;
  if v_stars >= 1500 or v_notes >= 10 then earned := array_append(earned, 'theme_summer_dusk'); end if;
  if v_stars >= 2500 or v_letters >= 5 then earned := array_append(earned, 'theme_cozy_winter'); end if;
  if v_stars >= 4500 or v_feelings >= 30 then earned := array_append(earned, 'theme_valentines'); end if;
  if v_stars >= 6500 or v_days >= 50 then earned := array_append(earned, 'theme_new_year'); end if;

  foreach k in array earned loop
    insert into public.room_unlocks (item_key) values (k) on conflict (item_key) do nothing;
    if found then
      perform public.emit_event('room_unlock', auth.uid(), jsonb_build_object('item_key', k));
    end if;
  end loop;
end $$;

-- Safely evaluate any already-earned themes, then reset locked active themes to 'blush'.
select public.evaluate_room_unlocks();

update public.profiles p
   set accent_theme = 'blush'
 where p.accent_theme not in ('blush', 'berry_milk')
   and not exists (
     select 1 from public.room_unlocks ru
      where ru.item_key = 'theme_' || p.accent_theme
   );

revoke execute on function public.profiles_accent_theme_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
