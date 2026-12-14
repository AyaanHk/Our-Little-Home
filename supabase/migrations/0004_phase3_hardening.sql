-- =============================================================================
-- 0004: Phase 3 hardening (version 0.3.4)
-- Run ONCE in a new SQL query after 0001, 0002 and 0003. Nothing is deleted.
-- (SQL Editor > New query > paste > Run > choose "Run with RLS".)
-- If anything fails, nothing is changed (the whole file is one transaction).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. gratitude_items: proper kind column ('gratitude' | 'love') + backfill
-- ---------------------------------------------------------------------------
alter table public.gratitude_items
  add column kind text not null default 'gratitude';
alter table public.gratitude_items
  add constraint gratitude_items_kind check (kind in ('gratitude', 'love'));

update public.gratitude_items
   set kind = 'love',
       body = btrim(substring(body from 11), E' \t\r\n')
 where left(body, 10) = 'Love you: '
   and char_length(btrim(substring(body from 11), E' \t\r\n')) >= 1;

-- ---------------------------------------------------------------------------
-- 2. Final answers & weekly reviews: revoke DELETE so rows cannot be rewritten
-- ---------------------------------------------------------------------------
drop policy if exists "write own delete" on public.question_answers;
revoke delete on public.question_answers from authenticated;

drop policy if exists "write own delete" on public.weekly_reviews;
revoke delete on public.weekly_reviews from authenticated;

-- ---------------------------------------------------------------------------
-- 3. notes: hide soft-deleted notes from the other member (author keeps undo)
-- ---------------------------------------------------------------------------
drop policy if exists "read notes" on public.notes;
create policy "read notes" on public.notes for select to authenticated
  using (
    public.is_member()
    and (
      author_id = auth.uid()
      or (not is_draft and deleted_at is null)
    )
  );

-- ---------------------------------------------------------------------------
-- 4. storage.objects: protect draft and soft-deleted note photos in memories
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in ('capsules', 'letters', 'notes')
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
    )
  );

drop policy if exists "memories+voice: upload" on storage.objects;
create policy "memories+voice: upload" on storage.objects for insert to authenticated
  with check (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') <> 'notes'
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Tighten loose rules before Phase 4/5 rewards
-- ---------------------------------------------------------------------------
-- 5a. weekly_reviews: enforce a lower bound on week_start (table floor + 21-day insert window)
alter table public.weekly_reviews
  add constraint weekly_reviews_week_min check (week_start >= date '2025-01-06');

create or replace function public.review_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null then
      raise exception 'Reviews are final once submitted.';
    end if;
    return new;
  end if;
  if extract(isodow from new.week_start) <> 1 then
    raise exception 'A week starts on a Monday.';
  end if;
  if new.week_start > (now() at time zone 'utc')::date + 1 then
    raise exception 'That week has not started yet.';
  end if;
  if new.week_start < (now() at time zone 'utc')::date - 21 then
    raise exception 'That week is too far in the past.';
  end if;
  new.submitted_at := now();
  return new;
end $$;
revoke execute on function public.review_guard() from public, anon, authenticated;

-- 5b. feelings.type: allow only known feeling types.
-- Phase 5 (Reach Out) prep: extend this CHECK constraint in lockstep with FEELINGS in src/lib/feed.ts
-- (and RightNow.tsx) so new feeling types are never silently skipped.
alter table public.feelings
  add constraint feelings_type_valid check (
    type in ('care-package', 'hug', 'thinking-of-you', 'good-luck', 'proud-of-you')
  );

-- 5c. feelings.seen_at: once marked seen, cannot be reset back to NULL or altered
drop policy if exists "see feelings" on public.feelings;
create policy "see feelings" on public.feelings for update to authenticated
  using (to_id = auth.uid())
  with check (to_id = auth.uid() and seen_at is not null);

create function public.feelings_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null then
    if old.seen_at is not null and new.seen_at is null then
      raise exception 'A seen feeling cannot be marked unseen again.';
    end if;
    if old.seen_at is not null then
      new.seen_at := old.seen_at;
    end if;
  end if;
  return new;
end $$;
create trigger feelings_guard before update on public.feelings
  for each row execute function public.feelings_guard();
revoke execute on function public.feelings_guard() from public, anon, authenticated;

grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
