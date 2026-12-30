-- 0046: Raise public.letters body character limit from 4000 to 4500.
-- Safe to run twice; preserves all existing letters.
begin;

alter table public.letters
  drop constraint if exists letters_body_len,
  add constraint letters_body_len check (char_length(btrim(body)) between 1 and 4500);

commit;
