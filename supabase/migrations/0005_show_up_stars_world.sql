-- =============================================================================
-- 0005: Show Up + Stars engine + Our Little World (Phase 4, version 0.4.0)
-- Run ONCE in a new SQL query after 0001-0004 (choose Run with RLS). Nothing is deleted.
-- (SQL Editor > New query > paste > Run > choose "Run with RLS".)
-- If anything fails, nothing is changed (the whole file is one transaction).
--
-- Stars, streaks, pet feeding and room/accessory unlocks are all decided HERE, in the
-- database, never in the app. Every star award is idempotent thanks to star_ledger's
-- unique (user_id, reason, ref_table, ref_id) rule (nulls not distinct).
-- No shop of any kind: decorations and accessories unlock automatically via milestones.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. profiles: optional "skip the daily pose prompt" setting
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column skip_pose_prompt boolean not null default false;
grant update (skip_pose_prompt) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 2. pet_state: exactly one pet, sensible ranges, read-only for signed-in people
-- ---------------------------------------------------------------------------
insert into public.pet_state (species)
select 'puppy' where not exists (select 1 from public.pet_state);

create unique index pet_state_single_row on public.pet_state ((true));

alter table public.pet_state
  add column last_pet_at timestamptz,
  add column last_played_at timestamptz;

alter table public.pet_state
  add constraint pet_state_fullness_range check (fullness between 0 and 100),
  add constraint pet_state_happiness_range check (happiness between 0 and 100),
  add constraint pet_state_sleepiness_range check (sleepiness between 0 and 100),
  add constraint pet_state_level_min check (level >= 1),
  add constraint pet_state_xp_min check (xp >= 0),
  add constraint pet_state_accessories_array check (jsonb_typeof(accessories) = 'array');

-- The pet's name follows app_settings.pet_name (kept in sync by a trigger in section 7).
update public.pet_state p
   set name = s.pet_name
  from public.app_settings s
 where p.name is distinct from s.pet_name;

-- Members may only READ these; every change goes through the functions below.
revoke insert, update, delete, truncate on public.pet_state, public.room_unlocks,
  public.star_ledger, public.events_feed, public.badges_earned from anon, authenticated;
grant select on public.pet_state, public.room_unlocks, public.star_ledger,
  public.events_feed, public.badges_earned to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Central engine: emit_event, award_stars, show_up_streak_days, evaluate_room_unlocks
-- ---------------------------------------------------------------------------
-- One place that writes the "Right now" feed.
create function public.emit_event(p_type text, p_actor uuid, p_payload jsonb default '{}'::jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if p_type is null or btrim(p_type) = '' then
    return;
  end if;
  insert into public.events_feed (type, actor_id, payload)
  values (p_type, p_actor, coalesce(p_payload, '{}'::jsonb));
end $$;

-- One place that gives stars. Returns true only when the stars are NEW (never double-awards).
create function public.award_stars(p_user uuid, p_amount int, p_reason text, p_ref_table text, p_ref_id uuid) returns boolean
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

  -- Stars grow the shared pet: 50 XP per level, and a little happiness boost.
  update public.pet_state
     set xp = xp + p_amount,
         level = 1 + ((xp + p_amount) / 50),
         happiness = least(100, happiness + 2)
   where id is not null;

  perform public.evaluate_room_unlocks();
  return true;
end $$;

-- Shared Show Up streak: days where BOTH people have a confirmed selfie.
-- * "Today" is the EARLIER of the two people's local dates (the later time zone decides the rollover).
-- * Today is skipped (never counted as a miss) until both are confirmed, so a streak never drops mid-day.
-- * One automatic grace day per ISO week keeps the streak glowing over a single missed day.
create function public.show_up_streak_days() returns int
  language plpgsql stable security definer set search_path = public as
$$
declare
  cutoff date;
  both_days date[];
  first_day date;
  d date;
  streak int := 0;
  wk text;
  used_weeks text[] := '{}';
  pending_weeks text[] := '{}';
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  if (select count(*) from public.profiles) < 2 then
    return 0;
  end if;

  select min((now() at time zone p.timezone)::date) into cutoff from public.profiles p;

  select array_agg(x.day order by x.day desc) into both_days
    from (
      select s.day
        from public.selfies s
        join public.profiles p on p.id = s.author_id
       where s.status = 'confirmed' and s.day <= cutoff
       group by s.day
      having count(distinct s.author_id) = 2
    ) x;
  if both_days is null then
    return 0;
  end if;
  first_day := both_days[array_length(both_days, 1)];

  d := cutoff;
  if not (d = any (both_days)) then
    d := d - 1;  -- today is still open: not a miss
  end if;

  while d >= first_day loop
    if d = any (both_days) then
      streak := streak + 1;
      used_weeks := used_weeks || pending_weeks;
      pending_weeks := '{}';
    else
      wk := to_char(d, 'IYYY-IW');
      if wk = any (used_weeks) or wk = any (pending_weeks) then
        exit;  -- second miss in the same week: the chain rests here
      end if;
      pending_weeks := array_append(pending_weeks, wk);
    end if;
    d := d - 1;
  end loop;

  return streak;
end $$;

-- Automatic milestone unlocks (NO shop). Newly earned items also appear in the "Right now" feed.
create function public.evaluate_room_unlocks() returns void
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

  foreach k in array earned loop
    insert into public.room_unlocks (item_key) values (k) on conflict (item_key) do nothing;
    if found then
      perform public.emit_event('room_unlock', auth.uid(), jsonb_build_object('item_key', k));
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Idempotent star triggers for Phase 3 actions (+ feelings in the feed)
-- ---------------------------------------------------------------------------
create function public.mood_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.orb_color is not null and (tg_op = 'INSERT' or old.orb_color is null) then
    perform public.award_stars(new.author_id, 5, 'mood_orb', 'moods', new.id);
  end if;
  return null;
end $$;
create trigger mood_stars after insert or update on public.moods
  for each row execute function public.mood_stars_trg();

create function public.answer_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  perform public.award_stars(new.author_id, 10, 'question_answer', 'question_answers', new.id);
  return null;
end $$;
create trigger answer_stars after insert on public.question_answers
  for each row execute function public.answer_stars_trg();

create function public.note_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.deleted_at is null and not new.is_draft and (tg_op = 'INSERT' or old.is_draft) then
    perform public.award_stars(new.author_id, 5, 'note', 'notes', new.id);
  end if;
  return null;
end $$;
create trigger note_stars after insert or update on public.notes
  for each row execute function public.note_stars_trg();

create function public.gratitude_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  perform public.award_stars(new.author_id, 5, 'gratitude', 'gratitude_items', new.id);
  return null;
end $$;
create trigger gratitude_stars after insert on public.gratitude_items
  for each row execute function public.gratitude_stars_trg();

create function public.review_stars_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  perform public.award_stars(new.author_id, 15, 'weekly_review', 'weekly_reviews', new.id);
  return null;
end $$;
create trigger review_stars after insert on public.weekly_reviews
  for each row execute function public.review_stars_trg();

-- Care packages already show in the feed from the feelings table itself; other feelings are mirrored here.
create function public.feeling_event_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.type <> 'care-package' then
    perform public.emit_event('feeling', new.from_id, jsonb_build_object('type', new.type));
  end if;
  return null;
end $$;
create trigger feeling_event after insert on public.feelings
  for each row execute function public.feeling_event_trg();

-- ---------------------------------------------------------------------------
-- 5. Show Up (selfies): tighter rules + what a confirmation triggers
-- ---------------------------------------------------------------------------
alter table public.selfies
  add constraint selfies_pose_prompt_len check (pose_prompt is null or char_length(pose_prompt) <= 140),
  add constraint selfies_reaction_len check (reaction is null or char_length(reaction) <= 32),
  add constraint selfies_comment_len check (comment is null or char_length(comment) <= 140);
create index selfies_day_idx on public.selfies (day desc);

create or replace function public.selfie_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    -- Only today (give or take a day for time zones) can get a selfie.
    if new.day is null or abs(new.day - (now() at time zone 'utc')::date) > 1 then
      raise exception 'That day is out of range.';
    end if;
    -- The server decides the 24 hours; the app cannot choose a longer life.
    new.status := 'pending';
    new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;
    new.image_expires_at := now() + interval '24 hours';
    new.image_deleted_at := null;
    if new.storage_path is null or new.storage_path not like new.author_id::text || '/%' then
      raise exception 'A selfie must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  -- Signed-in people only. The cleanup job (no signed-in person) is trusted.
  if auth.uid() is not null then
    new.author_id := old.author_id; new.day := old.day; new.created_at := old.created_at;

    if old.author_id = auth.uid() and new.status = 'pending'
       and (old.status = 'retry'
            or (old.status = 'pending' and new.storage_path is distinct from old.storage_path)) then
      -- Re-take (after "try again", or a fresh photo while still pending): a fresh photo gets a fresh 24 hours.
      if new.storage_path is null or new.storage_path not like old.author_id::text || '/%' then
        raise exception 'A selfie must be uploaded to your own folder.';
      end if;
      new.image_expires_at := now() + interval '24 hours';
      new.image_deleted_at := null;
      new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;

    elsif old.status = 'pending' and new.status in ('confirmed', 'retry') then
      if old.author_id = auth.uid() then
        raise exception 'Only the other person can confirm this selfie.';
      end if;
      if new.status = 'confirmed' and old.storage_path is null then
        raise exception 'That photo has already floated away. Ask for a new one.';
      end if;
      new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := case when new.status = 'confirmed' then auth.uid() else null end;
      new.confirmed_at := case when new.status = 'confirmed' then now() else null end;

    else
      -- Everything else: photo, status and expiry are frozen. Only the other person adds a reaction or comment.
      new.status := old.status; new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
      if old.author_id = auth.uid() then new.reaction := old.reaction; new.comment := old.comment; end if;
    end if;
  end if;
  return new;
end $$;

-- Gently "settles" the pet's time-based drift into the stored numbers right before a timestamp moves.
-- Fullness drifts from last_fed_at (2 per hour, never below 15). Happiness (1 per hour, never below 25)
-- and sleepiness (rises 1 per hour, never above 85) drift from the latest of fed / petted / played.
-- The pet never dies or suffers.
create function public.pet_settle(p_feed boolean) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  update public.pet_state
     set fullness = case
           when not p_feed or last_fed_at is null or fullness <= 15 then fullness
           else greatest(15, fullness - floor(2 * greatest(0, extract(epoch from (now() - last_fed_at)) / 3600))::int)
         end,
         happiness = case
           when greatest(last_fed_at, last_pet_at, last_played_at) is null or happiness <= 25 then happiness
           else greatest(25, happiness - floor(greatest(0, extract(epoch from (now() - greatest(last_fed_at, last_pet_at, last_played_at))) / 3600))::int)
         end,
         sleepiness = case
           when greatest(last_fed_at, last_pet_at, last_played_at) is null or sleepiness >= 85 then sleepiness
           else least(85, sleepiness + floor(greatest(0, extract(epoch from (now() - greatest(last_fed_at, last_pet_at, last_played_at))) / 3600))::int)
         end
   where id is not null;
end $$;

create function public.selfie_after_change() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  p record;
  newly_both boolean := false;
begin
  if old.status <> 'confirmed' and new.status = 'confirmed' then
    perform public.award_stars(new.author_id, 15, 'selfie_confirmed', 'selfies', new.id);
    perform public.award_stars(new.confirmed_by, 5, 'selfie_confirm_review', 'selfies', new.id);
    perform public.emit_event('selfie_confirmed', new.confirmed_by,
      jsonb_build_object('day', new.day, 'author_id', new.author_id, 'reaction', new.reaction));

    -- Both people confirmed today: bonus stars, the pet's daily meal, and a water drop for the garden.
    if (select count(distinct s.author_id)
          from public.selfies s
          join public.profiles pr on pr.id = s.author_id
         where s.day = new.day and s.status = 'confirmed') = 2 then
      for p in select id from public.profiles loop
        if public.award_stars(p.id, 10, 'show_up_both', 'selfies_day:' || new.day::text, null) then
          newly_both := true;
        end if;
      end loop;

      if newly_both then
        perform public.pet_settle(true);
        update public.pet_state
           set fullness = least(100, fullness + 35),
               happiness = least(100, happiness + 15),
               sleepiness = greatest(0, sleepiness - 10),
               last_fed_at = now()
         where id is not null;
        perform public.emit_event('pet_fed', new.confirmed_by,
          jsonb_build_object('source', 'selfies', 'day', new.day));

        -- Goals Garden (safe when there are no goals yet).
        update public.goals
           set progress = least(target, progress + 1),
               stage = least(4, floor((least(target, progress + 1)::numeric / greatest(1, target)) * 4)::int),
               completed_at = case when progress + 1 >= target then coalesce(completed_at, now()) else completed_at end
         where completed_at is null;
      end if;
    end if;

    perform public.evaluate_room_unlocks();

  elsif old.status <> 'retry' and new.status = 'retry' and auth.uid() is not null then
    perform public.emit_event('selfie_retry', auth.uid(),
      jsonb_build_object('day', new.day, 'author_id', new.author_id));
  end if;
  return null;
end $$;
create trigger selfie_after_change after update on public.selfies
  for each row execute function public.selfie_after_change();

-- ---------------------------------------------------------------------------
-- 6. Our Little World: pet actions and accessories (members only)
-- ---------------------------------------------------------------------------
create function public.interact_pet(p_action text) returns public.pet_state
  language plpgsql security definer set search_path = public as
$$
declare
  me uuid := auth.uid();
  utc_day text := ((now() at time zone 'utc')::date)::text;
  result public.pet_state;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_action is null or p_action not in ('feed_snack', 'pet', 'play', 'tuck_in') then
    raise exception 'That is not something we can do with the pet.';
  end if;

  if p_action = 'feed_snack' then
    perform public.pet_settle(true);
    update public.pet_state
       set fullness = least(100, fullness + 25),
           happiness = least(100, happiness + 6),
           last_fed_at = now()
     where id is not null;
    -- Stars (and the feed item) once per person per day, so the feed never gets spammy.
    if public.award_stars(me, 5, 'pet_fed_snack', 'day:' || utc_day, null) then
      perform public.emit_event('pet_fed', me, jsonb_build_object('source', 'snack'));
    end if;

  elsif p_action = 'pet' then
    perform public.pet_settle(false);
    update public.pet_state
       set happiness = least(100, happiness + 8),
           last_pet_at = now()
     where id is not null;
    perform public.award_stars(me, 2, 'pet_cuddle', 'day:' || utc_day, null);

  elsif p_action = 'play' then
    perform public.pet_settle(false);
    update public.pet_state
       set happiness = least(100, happiness + 12),
           sleepiness = least(100, sleepiness + 8),
           last_played_at = now()
     where id is not null;
    perform public.award_stars(me, 5, 'pet_play', 'day:' || utc_day, null);

  else  -- tuck_in
    update public.pet_state
       set sleepiness = greatest(0, sleepiness - 20),
           happiness = least(100, happiness + 5)
     where id is not null;
  end if;

  perform public.evaluate_room_unlocks();
  select * into result from public.pet_state limit 1;
  return result;
end $$;

create function public.toggle_pet_accessory(p_accessory text) returns public.pet_state
  language plpgsql security definer set search_path = public as
$$
declare
  result public.pet_state;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_accessory is null or p_accessory not in ('ribbon_collar', 'flower_crown', 'tiny_scarf') then
    raise exception 'That accessory is not one we know.';
  end if;
  if not exists (select 1 from public.room_unlocks where item_key = p_accessory) then
    raise exception 'Unlock that accessory first.';
  end if;

  update public.pet_state
     set accessories = case
           when accessories ? p_accessory then accessories - p_accessory
           else accessories || to_jsonb(p_accessory)
         end
   where id is not null;

  select * into result from public.pet_state limit 1;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Renaming the pet in app_settings also renames pet_state (always in sync)
-- ---------------------------------------------------------------------------
create function public.sync_pet_name() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.pet_name is distinct from old.pet_name then
    update public.pet_state set name = new.pet_name where id is not null;
  end if;
  return null;
end $$;
create trigger app_settings_sync_pet_name after update of pet_name on public.app_settings
  for each row execute function public.sync_pet_name();

-- ---------------------------------------------------------------------------
-- 8. Privileges (automatic grants are OFF on this project, so everything is explicit)
-- ---------------------------------------------------------------------------
-- Internal helpers and triggers: nobody calls these directly.
revoke execute on function
  public.emit_event(text, uuid, jsonb),
  public.award_stars(uuid, int, text, text, uuid),
  public.evaluate_room_unlocks(),
  public.pet_settle(boolean),
  public.selfie_guard(),
  public.selfie_after_change(),
  public.sync_pet_name(),
  public.mood_stars_trg(),
  public.answer_stars_trg(),
  public.note_stars_trg(),
  public.gratitude_stars_trg(),
  public.review_stars_trg(),
  public.feeling_event_trg()
from public, anon, authenticated;

-- What the app may call (members only; each function checks is_member()).
revoke execute on function public.show_up_streak_days(), public.interact_pet(text), public.toggle_pet_accessory(text) from public, anon;
grant execute on function public.show_up_streak_days(), public.interact_pet(text), public.toggle_pet_accessory(text) to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
