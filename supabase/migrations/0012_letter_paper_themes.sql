-- =============================================================================
-- 0012: Extend letter paper themes to include Mint garden ('mint') and Pet paper ('pet')
-- Run ONCE in Supabase SQL Editor -> New query -> Run (safe & idempotent).
-- =============================================================================
begin;

alter table public.letters
  drop constraint if exists letters_stationery_valid,
  add constraint letters_stationery_valid
    check (stationery in ('cream', 'blush', 'lavender', 'butter', 'sky', 'mint', 'pet'));

notify pgrst, 'reload schema';
commit;
