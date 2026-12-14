-- =============================================================================
-- 0006: Daily Notes edit (15 min), delete (48 h) & post-delete purge (24 h)
-- Run ONCE in a new SQL query after 0001–0005. Nothing active is deleted.
-- (SQL Editor > New query > paste > Run > choose "Run with RLS".)
-- If anything fails, nothing is changed (the whole file is one transaction).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. notes_guard(): enforce 15-minute edit window & 48-hour deletion window
-- ---------------------------------------------------------------------------
create or replace function public.notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare prefix text;
begin
  if tg_op = 'INSERT' then
    -- The app cannot choose these: a wish always starts "open", sweet things have no status.
    new.resolved_at := null;
    new.deleted_at := null;
    new.status := case when new.kind = 'wish' then 'open' else null end;
  else
    if auth.uid() is not null then
      new.author_id := old.author_id;
      new.kind := old.kind;

      -- Status changes only go through set_wish_status() (allowed anytime for shared wishes).
      if coalesce(current_setting('olc.status_change', true), '0') <> '1' then
        new.status := old.status;
        new.resolved_at := old.resolved_at;
      end if;

      -- Sending a private draft starts the 15-min edit & 48-hour delete windows from send time.
      if old.is_draft and not new.is_draft then
        new.created_at := now();
      else
        new.created_at := old.created_at;
      end if;

      -- Once a wish is shared it can never go back to being a draft.
      if not old.is_draft then
        new.is_draft := false;
      end if;

      -- Editing window: shared notes/wishes can only be edited within 15 minutes of sending.
      if not old.is_draft
         and (new.body is distinct from old.body
              or new.tag is distinct from old.tag
              or new.photo_path is distinct from old.photo_path) then
        if old.deleted_at is not null then
          raise exception 'Deleted notes cannot be edited.';
        end if;
        if now() > old.created_at + interval '15 minutes' then
          raise exception 'Notes can only be edited within 15 minutes of sending.';
        end if;
      end if;

      -- Deletion window: shared notes/wishes can only be deleted within 48 hours (2 days) of sending.
      if old.deleted_at is null and new.deleted_at is not null then
        if not old.is_draft and now() > old.created_at + interval '48 hours' then
          raise exception 'Notes can only be deleted within 2 days of sending.';
        end if;
        -- Server sets deleted_at so the 24-hour database purge countdown cannot be spoofed.
        new.deleted_at := now();
      elsif old.deleted_at is not null and new.deleted_at is not null then
        new.deleted_at := old.deleted_at;
      elsif old.deleted_at is not null and new.deleted_at is null then
        if now() > old.deleted_at + interval '24 hours' then
          raise exception 'That deleted note has expired.';
        end if;
      end if;
    end if;
  end if;

  -- Always: sweet things never carry a tag, status or draft flag.
  if new.kind = 'sweet' then
    new.tag := null;
    new.status := null;
    new.resolved_at := null;
    new.is_draft := false;
  end if;

  if new.photo_path is not null then
    prefix := 'notes/' || new.author_id::text || '/';
    if left(new.photo_path, char_length(prefix)) <> prefix or char_length(new.photo_path) <= char_length(prefix) then
      raise exception 'A photo must be uploaded to your own folder.';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Prevent signed-in hard DELETE past the 48-hour deletion window
-- ---------------------------------------------------------------------------
create or replace function public.notes_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null then
    if not old.is_draft and now() > old.created_at + interval '48 hours' then
      raise exception 'Notes can only be deleted within 2 days of sending.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists notes_delete_guard on public.notes;
create trigger notes_delete_guard before delete on public.notes
  for each row execute function public.notes_delete_guard();

-- ---------------------------------------------------------------------------
-- 3. Permanently purge soft-deleted notes 24 hours after deletion
-- ---------------------------------------------------------------------------
create index if not exists notes_deleted_at_idx
  on public.notes (deleted_at)
  where deleted_at is not null;

create or replace function public.purge_deleted_notes() returns integer
  language plpgsql security definer set search_path = public as
$$
declare removed integer;
begin
  delete from public.notes
   where deleted_at is not null
     and deleted_at <= now() - interval '24 hours';
  get diagnostics removed = row_count;
  return removed;
end $$;

revoke execute on function public.notes_guard(), public.notes_delete_guard(), public.purge_deleted_notes()
  from public, anon, authenticated;
grant execute on function public.purge_deleted_notes() to service_role;

-- Schedule hourly cleanup automatically when pg_cron is installed (Supabase production).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid)
       from cron.job
      where jobname = 'purge-deleted-notes-hourly';
    perform cron.schedule(
      'purge-deleted-notes-hourly',
      '15 * * * *',
      'select public.purge_deleted_notes();'
    );
  end if;
end $$;

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
