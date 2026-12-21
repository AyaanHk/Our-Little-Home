-- =============================================================================
-- 0018: 30-minute edit & delete window for newly sealed capsules
-- Run ONCE in a new SQL query after 0001-0017 (choose "Run with RLS").
-- =============================================================================
begin;

grant update ("to", title, body, photo_path, voice_path, unlock_at) on public.capsules to authenticated;

drop policy if exists "delete own capsules before unlock" on public.capsules;
create policy "delete own capsules before unlock" on public.capsules for delete to authenticated
  using (
    author_id = auth.uid()
    and unlock_at > now()
    and created_at >= now() - interval '30 minutes'
  );

create or replace function public.capsules_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_editing_content boolean;
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    if auth.uid() is not null then
      new.notified_at := null;
      if new."to" <> 'self' and (new.unlock_at is null or new.unlock_at < now() - interval '5 minutes') then
        raise exception 'Unlock time cannot be in the past.';
      end if;
    end if;
    if new.photo_path is not null and new.photo_path not like 'capsules/' || new.author_id::text || '/%' then
      raise exception 'A capsule photo must be uploaded to your own folder.';
    end if;
    if new.voice_path is not null and new.voice_path not like 'capsules/' || new.author_id::text || '/%' then
      raise exception 'A capsule voice note must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.author_id := old.author_id;
    new.created_at := old.created_at;
    new.notified_at := old.notified_at;

    v_editing_content := (
      new."to" is distinct from old."to"
      or new.title is distinct from old.title
      or new.body is distinct from old.body
      or new.photo_path is distinct from old.photo_path
      or new.voice_path is distinct from old.voice_path
      or new.unlock_at is distinct from old.unlock_at
    );

    if v_editing_content then
      if old.author_id is distinct from auth.uid() then
        raise exception 'Only the sender can edit a sealed capsule.';
      end if;
      if old.opened_at is not null or old.unlock_at <= now() then
        raise exception 'Unlocked capsules can no longer be edited.';
      end if;
      if old.created_at < now() - interval '30 minutes' then
        raise exception 'The 30-minute edit window has closed.';
      end if;
      if new."to" <> 'self' and (new.unlock_at is null or new.unlock_at < now() - interval '5 minutes') then
        raise exception 'Unlock time cannot be in the past.';
      end if;
      if new.photo_path is not null and new.photo_path not like 'capsules/' || old.author_id::text || '/%' then
        raise exception 'A capsule photo must be uploaded to your own folder.';
      end if;
      if new.voice_path is not null and new.voice_path not like 'capsules/' || old.author_id::text || '/%' then
        raise exception 'A capsule voice note must be uploaded to your own folder.';
      end if;
      new.opened_at := old.opened_at;
      return new;
    end if;

    if old.unlock_at > now() then
      raise exception 'That capsule is still sealed.';
    end if;
    if old.opened_at is not null and new.opened_at is null then
      raise exception 'An opened capsule cannot be sealed again.';
    end if;
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif new.opened_at is not null then
      new.opened_at := now();
    end if;
  end if;
  return new;
end $$;

revoke execute on function public.capsules_guard() from public, anon, authenticated;
grant execute on function public.capsules_guard() to service_role;

notify pgrst, 'reload schema';
commit;
