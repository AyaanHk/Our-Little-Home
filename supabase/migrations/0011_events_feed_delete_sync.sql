-- =============================================================================
-- 0011: Keep "right now" (public.events_feed) in sync when items are deleted or reset
-- Run ONCE in Supabase SQL Editor -> New query -> Run (safe & idempotent).
--
-- What this does:
--   1. Enables REPLICA IDENTITY FULL on public.events_feed so DELETEs broadcast live.
--   2. Stores exact source IDs in events_feed.payload for feelings, promises, and voice notes.
--   3. Adds AFTER DELETE / AFTER UPDATE cleanup triggers on promises, voice_notes,
--      feelings, selfies, room_unlocks, and pet_state (when last_fed_at is reset to NULL).
--   4. Sweeps any already-orphaned events_feed rows left over from earlier deletes/resets.
-- =============================================================================
begin;

-- 1. Ensure DELETE events on events_feed propagate cleanly over Supabase Realtime
alter table public.events_feed replica identity full;

-- 2. Include exact source IDs in new events_feed payloads (keeping existing keys intact)
create or replace function public.feeling_event_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.type <> 'care-package' then
    perform public.emit_event(
      'feeling',
      new.from_id,
      jsonb_build_object('type', new.type, 'feeling_id', new.id)
    );
  end if;
  return null;
end $$;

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
    perform public.emit_event(
      'promise_given',
      new.from_id,
      jsonb_build_object('title', new.title, 'promise_id', new.id)
    );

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
      perform public.emit_event(
        'promise_redeemed',
        new.to_id,
        jsonb_build_object('title', new.title, 'promise_id', new.id)
      );
    end if;
  end if;
  return null;
end $$;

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
  perform public.emit_event(
    'voice_note',
    new.from_id,
    jsonb_build_object('duration_s', new.duration_s, 'voice_note_id', new.id)
  );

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

-- 3. Automatic cleanup triggers so deleted/reset items vanish from events_feed too
create or replace function public.promises_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type in ('promise_given', 'promise_redeemed')
     and (
       payload->>'promise_id' = old.id::text
       or (
         payload->>'promise_id' is null
         and actor_id in (old.from_id, old.to_id)
         and payload->>'title' = old.title
       )
     );
  return null;
end $$;

drop trigger if exists promises_cleanup_events on public.promises;
create trigger promises_cleanup_events after delete on public.promises
  for each row execute function public.promises_cleanup_events_trg();

create or replace function public.voice_notes_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'voice_note'
     and (
       payload->>'voice_note_id' = old.id::text
       or (
         payload->>'voice_note_id' is null
         and actor_id = old.from_id
         and abs(extract(epoch from (created_at - old.created_at))) <= 5
       )
     );
  return null;
end $$;

drop trigger if exists voice_notes_cleanup_events on public.voice_notes;
create trigger voice_notes_cleanup_events after delete on public.voice_notes
  for each row execute function public.voice_notes_cleanup_events_trg();

create or replace function public.feelings_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'feeling'
     and (
       payload->>'feeling_id' = old.id::text
       or (
         payload->>'feeling_id' is null
         and actor_id = old.from_id
         and payload->>'type' = old.type
         and abs(extract(epoch from (created_at - old.created_at))) <= 5
       )
     );
  return null;
end $$;

drop trigger if exists feelings_cleanup_events on public.feelings;
create trigger feelings_cleanup_events after delete on public.feelings
  for each row execute function public.feelings_cleanup_events_trg();

create or replace function public.selfies_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where (
     type in ('selfie_confirmed', 'selfie_retry')
     and payload->>'author_id' = old.author_id::text
     and payload->>'day' = old.day::text
   ) or (
     type = 'pet_fed'
     and payload->>'source' = 'selfies'
     and payload->>'day' = old.day::text
   );
  return null;
end $$;

drop trigger if exists selfies_cleanup_events on public.selfies;
create trigger selfies_cleanup_events after delete on public.selfies
  for each row execute function public.selfies_cleanup_events_trg();

create or replace function public.room_unlocks_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'room_unlock'
     and payload->>'item_key' = old.item_key;
  return null;
end $$;

drop trigger if exists room_unlocks_cleanup_events on public.room_unlocks;
create trigger room_unlocks_cleanup_events after delete on public.room_unlocks
  for each row execute function public.room_unlocks_cleanup_events_trg();

create or replace function public.pet_state_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if old.last_fed_at is not null and new.last_fed_at is null then
    delete from public.events_feed where type = 'pet_fed';
  end if;
  return null;
end $$;

drop trigger if exists pet_state_cleanup_events on public.pet_state;
create trigger pet_state_cleanup_events after update on public.pet_state
  for each row execute function public.pet_state_cleanup_events_trg();

-- 4. One-time sweep of any already-orphaned events_feed rows from earlier tests/resets
delete from public.events_feed
 where type = 'pet_fed'
   and not exists (select 1 from public.pet_state where last_fed_at is not null);

delete from public.events_feed e
 where e.type = 'room_unlock'
   and not exists (
     select 1 from public.room_unlocks r where r.item_key = e.payload->>'item_key'
   );

delete from public.events_feed e
 where e.type in ('selfie_confirmed', 'selfie_retry')
   and not exists (
     select 1 from public.selfies s
      where s.author_id::text = e.payload->>'author_id'
        and s.day::text = e.payload->>'day'
   );

delete from public.events_feed e
 where e.type in ('promise_given', 'promise_redeemed')
   and not exists (
     select 1 from public.promises p
      where (e.payload->>'promise_id' is not null and p.id::text = e.payload->>'promise_id')
         or (e.payload->>'promise_id' is null and p.title = e.payload->>'title')
   );

delete from public.events_feed e
 where e.type = 'voice_note'
   and not exists (
     select 1 from public.voice_notes v
      where (e.payload->>'voice_note_id' is not null and v.id::text = e.payload->>'voice_note_id')
         or (
           e.payload->>'voice_note_id' is null
           and v.from_id = e.actor_id
           and abs(extract(epoch from (e.created_at - v.created_at))) <= 5
         )
   );

delete from public.events_feed e
 where e.type = 'feeling'
   and not exists (
     select 1 from public.feelings f
      where (e.payload->>'feeling_id' is not null and f.id::text = e.payload->>'feeling_id')
         or (
           e.payload->>'feeling_id' is null
           and f.from_id = e.actor_id
           and f.type = e.payload->>'type'
           and abs(extract(epoch from (e.created_at - f.created_at))) <= 5
         )
   );

-- 5. Lock down internal trigger function privileges & reload PostgREST schema
revoke execute on function
  public.feeling_event_trg(),
  public.promises_events_trg(),
  public.voice_notes_events_trg(),
  public.promises_cleanup_events_trg(),
  public.voice_notes_cleanup_events_trg(),
  public.feelings_cleanup_events_trg(),
  public.selfies_cleanup_events_trg(),
  public.room_unlocks_cleanup_events_trg(),
  public.pet_state_cleanup_events_trg()
from public, anon, authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
