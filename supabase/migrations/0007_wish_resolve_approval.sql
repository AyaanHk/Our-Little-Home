-- =============================================================================
-- 0007: Little Wish resolution ownership, immutability & approval flow
-- Run ONCE in a new SQL query after 0001–0006. Nothing is deleted.
-- (SQL Editor > New query > paste > Run > choose "Run with RLS".)
-- If anything fails, nothing is changed (the whole file is one transaction).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Track pending resolve requests from the non-author
-- ---------------------------------------------------------------------------
alter table public.notes
  add column if not exists resolve_requested_by uuid references auth.users,
  add column if not exists resolve_requested_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. notes_guard(): freeze resolve_requested_* alongside status/resolved_at
--    while preserving every 0006 time-window and privacy rule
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
    new.resolve_requested_by := null;
    new.resolve_requested_at := null;
    new.status := case when new.kind = 'wish' then 'open' else null end;
  else
    if auth.uid() is not null then
      new.author_id := old.author_id;
      new.kind := old.kind;

      -- Status and resolve-request fields only change through the dedicated wish RPCs.
      if coalesce(current_setting('olc.status_change', true), '0') <> '1' then
        new.status := old.status;
        new.resolved_at := old.resolved_at;
        new.resolve_requested_by := old.resolve_requested_by;
        new.resolve_requested_at := old.resolve_requested_at;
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

  -- Always: sweet things never carry a tag, status, resolve request or draft flag.
  if new.kind = 'sweet' then
    new.tag := null;
    new.status := null;
    new.resolved_at := null;
    new.resolve_requested_by := null;
    new.resolve_requested_at := null;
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
-- 3. set_wish_status(): both may toggle open <-> talked_about;
--    only the wish author may mark resolved; resolved is final
-- ---------------------------------------------------------------------------
create or replace function public.set_wish_status(p_note uuid, p_status text) returns void
  language plpgsql security definer set search_path = public as
$$
declare n record;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_status is null or p_status not in ('open', 'talked_about', 'resolved') then
    raise exception 'That status is not one we know.';
  end if;
  select id, kind, is_draft, author_id, deleted_at, status into n from public.notes where id = p_note;
  if not found or n.deleted_at is not null or (n.is_draft and n.author_id <> auth.uid()) then
    raise exception 'That note could not be found.';
  end if;
  if n.kind <> 'wish' then
    raise exception 'Only little wishes have a status.';
  end if;
  if n.is_draft then
    raise exception 'Share this wish first.';
  end if;
  if n.status = 'resolved' and p_status <> 'resolved' then
    raise exception 'A resolved wish cannot be changed back.';
  end if;
  if p_status = 'resolved' and n.author_id <> auth.uid() then
    raise exception 'Only the person who made this wish can mark it resolved.';
  end if;

  perform set_config('olc.status_change', '1', true);
  update public.notes
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then coalesce(resolved_at, now()) else null end,
         resolve_requested_by = case when p_status = 'resolved' then null else resolve_requested_by end,
         resolve_requested_at = case when p_status = 'resolved' then null else resolve_requested_at end
   where id = p_note;
  perform set_config('olc.status_change', '0', true);
end $$;

-- ---------------------------------------------------------------------------
-- 4. request_wish_resolve(): non-author sends a resolve request for approval
-- ---------------------------------------------------------------------------
create or replace function public.request_wish_resolve(p_note uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare n record;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  select id, kind, is_draft, author_id, deleted_at, status into n from public.notes where id = p_note;
  if not found or n.deleted_at is not null or (n.is_draft and n.author_id <> auth.uid()) then
    raise exception 'That note could not be found.';
  end if;
  if n.kind <> 'wish' then
    raise exception 'Only little wishes can be resolved.';
  end if;
  if n.is_draft then
    raise exception 'Share this wish first.';
  end if;
  if n.status = 'resolved' then
    raise exception 'This wish is already resolved.';
  end if;
  if n.author_id = auth.uid() then
    raise exception 'You made this wish and can mark it resolved directly.';
  end if;

  perform set_config('olc.status_change', '1', true);
  update public.notes
     set resolve_requested_by = auth.uid(),
         resolve_requested_at = now()
   where id = p_note;
  perform set_config('olc.status_change', '0', true);
end $$;

-- ---------------------------------------------------------------------------
-- 5. respond_wish_resolve(): author approves/declines; requester can cancel
-- ---------------------------------------------------------------------------
create or replace function public.respond_wish_resolve(p_note uuid, p_approve boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare n record;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_approve is null then
    raise exception 'Please choose approve or cancel.';
  end if;
  select id, kind, is_draft, author_id, deleted_at, status, resolve_requested_by into n from public.notes where id = p_note;
  if not found or n.deleted_at is not null or (n.is_draft and n.author_id <> auth.uid()) then
    raise exception 'That note could not be found.';
  end if;
  if n.kind <> 'wish' then
    raise exception 'Only little wishes can be resolved.';
  end if;
  if n.is_draft then
    raise exception 'Share this wish first.';
  end if;
  if n.status = 'resolved' then
    raise exception 'This wish is already resolved.';
  end if;

  if p_approve then
    if n.author_id <> auth.uid() then
      raise exception 'Only the person who made this wish can approve resolving it.';
    end if;
    perform set_config('olc.status_change', '1', true);
    update public.notes
       set status = 'resolved',
           resolved_at = now(),
           resolve_requested_by = null,
           resolve_requested_at = null
     where id = p_note;
    perform set_config('olc.status_change', '0', true);
  else
    if n.author_id <> auth.uid() and n.resolve_requested_by is distinct from auth.uid() then
      raise exception 'Not allowed.';
    end if;
    perform set_config('olc.status_change', '1', true);
    update public.notes
       set resolve_requested_by = null,
           resolve_requested_at = null
     where id = p_note;
    perform set_config('olc.status_change', '0', true);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.notes_guard() from public, anon, authenticated;
revoke execute on function public.set_wish_status(uuid, text), public.request_wish_resolve(uuid), public.respond_wish_resolve(uuid, boolean)
  from public, anon;
grant execute on function public.set_wish_status(uuid, text), public.request_wish_resolve(uuid), public.respond_wish_resolve(uuid, boolean)
  to authenticated, service_role;

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
