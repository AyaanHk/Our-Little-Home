-- =============================================================================
-- 0009: Reach Out, Notifications & Realtime (Phase 5, version 0.5.0)
-- Run ONCE in a new SQL query after 0001-0008 (choose "Run with RLS").
-- Nothing active is deleted. If anything fails, nothing is changed (single transaction).
--
-- Includes:
--   1. feelings.type CHECK extended ('miss-you', 'kiss', 'call-me') in lockstep with feed.ts
--   2. promises hardening, redemption guard, events & timezone-aware daily star cap (3/day)
--   3. letters stationery, delivery/open guard, sealed photo path rules & star cap (2/day)
--   4. voice_notes caption/duration/path guard, events & timezone-aware daily star cap (3/day)
--   5. storage.objects upload/remove tightening for letters/ and voice bucket
--   6. profiles.notification_prefs per-person preferences column
--   7. supabase_realtime publication entries (safely guarded)
--   8. explicit REVOKE/GRANT privileges + PostgREST schema reload
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Extend feelings.type CHECK (lockstep with FEELINGS in src/lib/feed.ts)
-- ---------------------------------------------------------------------------
alter table public.feelings drop constraint if exists feelings_type_valid;
alter table public.feelings
  add constraint feelings_type_valid check (
    type in (
      'care-package',
      'hug',
      'thinking-of-you',
      'good-luck',
      'proud-of-you',
      'miss-you',
      'kiss',
      'call-me'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Hardening promises: constraints, redemption guard, events & daily star cap
-- ---------------------------------------------------------------------------
alter table public.promises
  drop constraint if exists promises_title_len,
  add constraint promises_title_len check (char_length(btrim(title)) between 1 and 80),
  drop constraint if exists promises_desc_len,
  add constraint promises_desc_len check (description is null or char_length(description) <= 280);

drop policy if exists "redeem promises" on public.promises;
create policy "redeem promises" on public.promises for update to authenticated
  using (to_id = auth.uid())
  with check (to_id = auth.uid() and redeemed_at is not null);

create or replace function public.promises_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.redeemed_at := null;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.title := old.title;
    new.description := old.description;
    new.expires_at := old.expires_at;
    new.created_at := old.created_at;

    if old.redeemed_at is not null then
      if new.redeemed_at is null then
        raise exception 'A redeemed promise cannot be un-redeemed.';
      end if;
      new.redeemed_at := old.redeemed_at;
    elsif new.redeemed_at is not null then
      if old.expires_at is not null and old.expires_at < now() then
        raise exception 'That promise has already expired.';
      end if;
      new.redeemed_at := now();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists promises_guard on public.promises;
create trigger promises_guard before insert or update on public.promises
  for each row execute function public.promises_guard();

create or replace function public.promises_events_trg() returns trigger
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
    perform public.emit_event('promise_given', new.from_id, jsonb_build_object('title', new.title));

    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.from_id;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.from_id
       and reason = 'promise_given'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 3 then
      perform public.award_stars(new.from_id, 5, 'promise_given', 'promises', new.id);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.redeemed_at is null and new.redeemed_at is not null then
      perform public.emit_event('promise_redeemed', new.to_id, jsonb_build_object('title', new.title));
    end if;
  end if;
  return null;
end $$;

drop trigger if exists promises_events on public.promises;
create trigger promises_events after insert or update on public.promises
  for each row execute function public.promises_events_trg();

-- ---------------------------------------------------------------------------
-- 3. Hardening letters (Mailbox): stationery, delivery/open guard & star cap
-- ---------------------------------------------------------------------------
alter table public.letters
  add column if not exists stationery text not null default 'cream';

alter table public.letters
  drop constraint if exists letters_stationery_valid,
  add constraint letters_stationery_valid check (stationery in ('cream', 'blush', 'lavender', 'butter', 'sky')),
  drop constraint if exists letters_body_len,
  add constraint letters_body_len check (char_length(btrim(body)) between 1 and 4000);

create index if not exists letters_deliver_idx on public.letters (to_id, deliver_at desc);

drop policy if exists "open letters" on public.letters;
create policy "open letters" on public.letters for update to authenticated
  using (to_id = auth.uid() and deliver_at <= now())
  with check (to_id = auth.uid() and opened_at is not null);

create or replace function public.letters_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    if auth.uid() is not null and (new.deliver_at is null or new.deliver_at < now() - interval '5 minutes') then
      raise exception 'Delivery time cannot be in the past.';
    end if;
    if new.photo_path is not null and new.photo_path not like 'letters/' || new.from_id::text || '/%' then
      raise exception 'A letter photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.body := old.body;
    new.photo_path := old.photo_path;
    new.stationery := old.stationery;
    new.deliver_at := old.deliver_at;
    new.created_at := old.created_at;

    if old.deliver_at > now() then
      raise exception 'That letter has not arrived yet.';
    end if;
    if old.opened_at is not null and new.opened_at is null then
      raise exception 'An opened letter cannot be sealed again.';
    end if;
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif new.opened_at is not null then
      new.opened_at := now();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists letters_guard on public.letters;
create trigger letters_guard before insert or update on public.letters
  for each row execute function public.letters_guard();

-- Letters never emit body or photo_path into events_feed; sealed countdowns come from upcoming_letters().
create or replace function public.letters_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.from_id;
  v_tz := coalesce(v_tz, 'UTC');
  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*) into v_today_count
    from public.star_ledger
   where user_id = new.from_id
     and reason = 'letter_sent'
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < 2 then
    perform public.award_stars(new.from_id, 10, 'letter_sent', 'letters', new.id);
  end if;
  return null;
end $$;

drop trigger if exists letters_events on public.letters;
create trigger letters_events after insert on public.letters
  for each row execute function public.letters_events_trg();

-- ---------------------------------------------------------------------------
-- 4. Hardening voice_notes: caption length, path/duration guard, events & cap
-- ---------------------------------------------------------------------------
alter table public.voice_notes
  drop constraint if exists voice_notes_caption_len,
  add constraint voice_notes_caption_len check (caption is null or char_length(caption) <= 140);

create or replace function public.voice_notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.storage_path is null or new.storage_path not like new.from_id::text || '/%' then
      raise exception 'A voice note must be uploaded to your own folder.';
    end if;
    if new.duration_s is null or new.duration_s < 1 or new.duration_s > 60 then
      raise exception 'Voice notes can be between 1 and 60 seconds.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.storage_path := old.storage_path;
    new.duration_s := old.duration_s;
    new.caption := old.caption;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists voice_notes_guard on public.voice_notes;
create trigger voice_notes_guard before insert or update on public.voice_notes
  for each row execute function public.voice_notes_guard();

create or replace function public.voice_notes_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  perform public.emit_event('voice_note', new.from_id, jsonb_build_object('duration_s', new.duration_s));

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.from_id;
  v_tz := coalesce(v_tz, 'UTC');
  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*) into v_today_count
    from public.star_ledger
   where user_id = new.from_id
     and reason = 'voice_note'
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < 3 then
    perform public.award_stars(new.from_id, 5, 'voice_note', 'voice_notes', new.id);
  end if;
  return null;
end $$;

drop trigger if exists voice_notes_events on public.voice_notes;
create trigger voice_notes_events after insert on public.voice_notes
  for each row execute function public.voice_notes_events_trg();

-- ---------------------------------------------------------------------------
-- 5. Storage policy tightening for letters/ and voice bucket
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: upload" on storage.objects;
create policy "memories+voice: upload" on storage.objects for insert to authenticated
  with check (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      (
        bucket_id = 'memories'
        and (
          coalesce((storage.foldername(name))[1], '') not in ('notes', 'letters')
          or (storage.foldername(name))[2] = auth.uid()::text
        )
      )
      or (
        bucket_id = 'voice'
        and (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

drop policy if exists "memories+voice: remove own" on storage.objects;
create policy "memories+voice: remove own" on storage.objects for delete to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and (
      owner_id = auth.uid()::text
      or (bucket_id = 'voice' and (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Per-person notification preferences (profiles.notification_prefs)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists notification_prefs jsonb not null default '{}'::jsonb;

alter table public.profiles
  drop constraint if exists profiles_notification_prefs_object,
  add constraint profiles_notification_prefs_object check (jsonb_typeof(notification_prefs) = 'object');

grant update (notification_prefs) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Supabase Realtime publication (safely guarded for local scratch Postgres)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'feelings', 'selfies', 'moods', 'pet_state', 'room_unlocks',
      'promises', 'letters', 'voice_notes', 'events_feed'
    ] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Explicit privileges & PostgREST schema reload
-- ---------------------------------------------------------------------------
revoke execute on function
  public.promises_guard(),
  public.promises_events_trg(),
  public.letters_guard(),
  public.letters_events_trg(),
  public.voice_notes_guard(),
  public.voice_notes_events_trg()
from public, anon, authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
