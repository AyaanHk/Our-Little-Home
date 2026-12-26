-- =============================================================================
-- 0019: Timeline 24h edit / 48h delete windows, corkboard max 2 stickers,
--       and On This Day daily push tracking
-- Run ONCE in a new SQL query after 0001-0018 (choose "Run with RLS").
-- Single atomic transaction, safe and idempotent.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Timeline Path: 24-hour edit window & 48-hour delete window
-- ---------------------------------------------------------------------------
create or replace function public.timeline_events_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.deleted_at := null;
    if new.photo_path is not null and new.photo_path not like 'timeline/' || new.created_by::text || '/%' then
      raise exception 'A timeline photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;

    -- Content edits allowed within 24 hours of adding (and never on deleted items).
    if new.title is distinct from old.title
       or new.event_date is distinct from old.event_date
       or new.emoji is distinct from old.emoji
       or new.description is distinct from old.description
       or new.photo_path is distinct from old.photo_path then
      if old.deleted_at is not null then
        raise exception 'Deleted milestones cannot be edited.';
      end if;
      if now() > old.created_at + interval '24 hours' then
        raise exception 'Timeline milestones can only be edited within 24 hours of adding.';
      end if;
      if new.photo_path is distinct from old.photo_path
         and new.photo_path is not null
         and new.photo_path not like 'timeline/' || auth.uid()::text || '/%' then
        raise exception 'A timeline photo must be uploaded to your own folder.';
      end if;
    end if;

    -- Deletion & Undo allowed only by creator within 48 hours of adding.
    if new.deleted_at is distinct from old.deleted_at then
      if old.created_by is distinct from auth.uid() then
        raise exception 'Only the person who added this milestone can remove it.';
      end if;
      if old.deleted_at is null and new.deleted_at is not null then
        if now() > old.created_at + interval '48 hours' then
          raise exception 'Timeline milestones can only be deleted within 2 days of adding.';
        end if;
        new.deleted_at := now();
      elsif old.deleted_at is not null and new.deleted_at is null then
        if now() > old.deleted_at + interval '24 hours' then
          raise exception 'That deleted milestone has expired.';
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.timeline_events_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null then
    if now() > old.created_at + interval '48 hours'
       and not (old.deleted_at is not null and old.deleted_at <= old.created_at + interval '48 hours') then
      raise exception 'Timeline milestones can only be deleted within 2 days of adding.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists timeline_events_delete_guard on public.timeline_events;
create trigger timeline_events_delete_guard before delete on public.timeline_events
  for each row execute function public.timeline_events_delete_guard();

-- ---------------------------------------------------------------------------
-- 2. Photo Corkboard: strip legacy 'pushpin' sticker and cap at 2 stickers
-- ---------------------------------------------------------------------------
update public.corkboard_items ci
   set stickers = coalesce(
     (
       select jsonb_agg(sub.val order by sub.first_ord)
         from (
           select elem.val, min(elem.ord) as first_ord
             from jsonb_array_elements_text(ci.stickers) with ordinality as elem(val, ord)
            where elem.val <> 'pushpin'
            group by elem.val
            order by min(elem.ord)
            limit 2
         ) sub
     ),
     '[]'::jsonb
   )
 where jsonb_typeof(ci.stickers) = 'array'
   and (
     ci.stickers @> '["pushpin"]'::jsonb
     or jsonb_array_length(ci.stickers) > 2
   );

alter table public.corkboard_items
  drop constraint if exists corkboard_stickers_max,
  add constraint corkboard_stickers_max check (jsonb_array_length(stickers) <= 2);

-- ---------------------------------------------------------------------------
-- 3. On This Day daily push tracking (server/service_role only)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists on_this_day_notified_day date;

-- Ensure clients cannot spoof this column.
revoke update (on_this_day_notified_day) on public.profiles from authenticated;

-- ---------------------------------------------------------------------------
-- 4. Explicit privileges & PostgREST schema reload
-- ---------------------------------------------------------------------------
revoke execute on function
  public.timeline_events_guard(),
  public.timeline_events_delete_guard()
from public, anon, authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
