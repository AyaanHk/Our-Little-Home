-- =============================================================================
-- 0016: Add 'flower' feeling type + include feelings.item in events_feed payload
-- Run ONCE in Supabase SQL Editor -> New query -> Run (safe & idempotent).
-- =============================================================================
begin;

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
      'call-me',
      'flower'
    )
  );

create or replace function public.feeling_event_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.type <> 'care-package' then
    perform public.emit_event(
      'feeling',
      new.from_id,
      jsonb_build_object('type', new.type, 'feeling_id', new.id, 'item', new.item)
    );
  end if;
  return null;
end $$;

notify pgrst, 'reload schema';
commit;
