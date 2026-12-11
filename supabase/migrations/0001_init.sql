-- =============================================================================
-- Our Little Corner: 0001_init.sql
-- Tables, privacy rules (Row Level Security), storage buckets and the 24-hour
-- selfie rules. Run this ONCE in Supabase: SQL Editor > New query > paste > Run.
-- =============================================================================

begin;  -- all or nothing: if anything fails, nothing is half-created

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Core: profiles (exactly two rows) and app settings (exactly one row)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  display_name text not null,
  nickname text,
  timezone text not null default 'UTC',
  avatar text,
  push_subscriptions jsonb not null default '[]'::jsonb,
  role text not null unique check (role in ('a', 'b')),
  first_login_at timestamptz,
  names_chosen boolean not null default false
);

create table public.app_settings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  site_name text not null default 'Our Little Corner',
  start_date date,                     -- set automatically when both people have first signed in
  pet_species text not null default 'puppy' check (pet_species in ('puppy', 'bunny', 'cat', 'bear', 'cloud')),
  pet_name text not null default 'Biscuit',
  theme_defaults jsonb not null default '{}'::jsonb
);
create unique index app_settings_single_row on public.app_settings ((true));
insert into public.app_settings default values;

-- Only two people may ever exist in profiles.
create function public.limit_profiles() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.profiles) >= 2 then
    raise exception 'This corner only has room for two people.';
  end if;
  return new;
end $$;
create trigger profiles_max_two before insert on public.profiles
  for each row execute function public.limit_profiles();

-- Who is allowed in? Anyone who has a profile row. Everything below uses this.
create function public.is_member() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.profiles where id = auth.uid()) $$;

create function public.my_role() returns text
  language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

-- ---------------------------------------------------------------------------
-- 2. Content tables
-- ---------------------------------------------------------------------------
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null default auth.uid() references auth.users,
  kind text not null check (kind in ('sweet', 'wish')),
  body text not null,
  tag text check (tag in ('tiny', 'medium', 'lets_talk')),
  status text check (status in ('open', 'talked_about', 'resolved')),
  is_draft boolean not null default false,
  photo_path text,
  resolved_at timestamptz,
  deleted_at timestamptz
);
create table public.gratitude_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null default auth.uid() references auth.users,
  body text not null,
  source_note_id uuid references public.notes on delete set null
);
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  text text not null,
  category text
);
create table public.daily_question_assignments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  date date not null unique,
  question_id uuid not null references public.questions
);
create table public.question_answers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  question_id uuid not null references public.questions,
  author_id uuid not null default auth.uid() references auth.users,
  body text not null,
  unique (question_id, author_id)
);
create table public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  week_start date not null,
  author_id uuid not null default auth.uid() references auth.users,
  high text, low text, next_week text,
  submitted_at timestamptz,
  unique (week_start, author_id)
);

-- Selfies. The IMAGE lives for 24 hours; the ROW (day, status, reaction) stays forever
-- so streaks, stars and the pet keep working.
create table public.selfies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null default auth.uid() references auth.users,
  day date not null,
  storage_path text,
  pose_prompt text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'retry')),
  confirmed_by uuid references auth.users,
  confirmed_at timestamptz,
  reaction text,
  comment text,
  image_expires_at timestamptz not null default (now() + interval '24 hours'),
  image_deleted_at timestamptz,
  unique (author_id, day)
);
create index selfies_expiry_idx on public.selfies (image_expires_at) where storage_path is not null;

create table public.pet_state (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  species text not null default 'puppy', name text not null default 'Biscuit',
  fullness int not null default 60, happiness int not null default 60, sleepiness int not null default 20,
  level int not null default 1, xp int not null default 0,
  last_fed_at timestamptz, accessories jsonb not null default '[]'::jsonb
);
insert into public.pet_state default values;
create table public.room_unlocks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  item_key text not null unique, unlocked_at timestamptz not null default now()
);
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  title text not null, target int not null default 1, progress int not null default 0,
  plant_type text, stage int not null default 0, completed_at timestamptz
);
create table public.bucket_places (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  title text not null, lat double precision, lng double precision,
  status text not null default 'dreaming', visited_on date, note text, photo_path text
);
create table public.adventure_ideas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  title text not null, category text, long_distance_ok boolean not null default false,
  status text not null default 'idea', done_on date,
  rating_a int check (rating_a between 1 and 5), rating_b int check (rating_b between 1 and 5), photo_path text
);
create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid not null default auth.uid() references auth.users,
  title text not null, link text, note text,
  revealed boolean not null default false, got_it boolean not null default false
);
create table public.feelings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users,
  to_id uuid not null references auth.users,
  type text not null, seen_at timestamptz
);
create table public.promises (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users,
  to_id uuid not null references auth.users,
  title text not null, description text, expires_at timestamptz, redeemed_at timestamptz
);
create table public.letters (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users,
  to_id uuid not null references auth.users,
  body text not null, photo_path text,
  deliver_at timestamptz not null, opened_at timestamptz
);
create table public.voice_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users,
  to_id uuid not null references auth.users,
  storage_path text not null, duration_s int not null check (duration_s between 1 and 60),
  caption text, favorited boolean not null default false
);
create table public.capsules (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null default auth.uid() references auth.users,
  "to" text not null check ("to" in ('a', 'b', 'both', 'self')),
  body text, photo_path text, voice_path text,
  unlock_at timestamptz not null, opened_at timestamptz
);
create table public.timeline_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  title text not null, event_date date not null, emoji text, description text, photo_path text,
  deleted_at timestamptz
);
create table public.corkboard_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  photo_path text not null, caption text,
  x double precision not null default 0, y double precision not null default 0,
  rotation double precision not null default 0, z int not null default 0,
  stickers jsonb not null default '[]'::jsonb, deleted_at timestamptz
);
create table public.moods (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null default auth.uid() references auth.users,
  day date not null, orb_color text, orb_shape text, note text,
  weather text, battery int check (battery between 0 and 100), battery_note text,
  unique (author_id, day)
);
create table public.comfort_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid not null default auth.uid() references auth.users,
  text text not null
);
create table public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  text text not null, category text
);
create table public.quiz_answers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  question_id uuid not null references public.quiz_questions,
  about_id uuid not null references auth.users,
  answered_by uuid not null default auth.uid() references auth.users,
  answer text, guess text
);
create table public.this_or_that_pairs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  option_a text not null, option_b text not null
);
create table public.this_or_that_choices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  pair_id uuid not null references public.this_or_that_pairs,
  user_id uuid not null default auth.uid() references auth.users,
  choice text not null check (choice in ('a', 'b')),
  unique (pair_id, user_id)
);
create table public.puzzles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users,
  title text not null, data jsonb, half_a jsonb, half_b jsonb
);
create table public.badges_earned (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  badge_key text not null unique, earned_at timestamptz not null default now()
);
create table public.star_ledger (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users,
  amount int not null, reason text not null, ref_table text, ref_id uuid,
  unique nulls not distinct (user_id, reason, ref_table, ref_id)
);
create table public.events_feed (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  type text not null, actor_id uuid references auth.users, payload jsonb not null default '{}'::jsonb
);
create table public.daily_surprises (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  day date not null unique, kind text not null, content jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- 3. Privacy: Row Level Security on EVERY table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Start from zero: nobody can touch anything until a grant below says so (whatever the project's defaults were).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, public;

-- Helpers that look at "the other person's" rows without tripping over RLS themselves.
create function public.i_answered_question(q uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.question_answers where question_id = q and author_id = auth.uid()) $$;
create function public.i_submitted_review(w date) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.weekly_reviews where week_start = w and author_id = auth.uid() and submitted_at is not null) $$;
create function public.i_answered_quiz(q uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.quiz_answers where question_id = q and answered_by = auth.uid()) $$;
create function public.i_posted_selfie(d date) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.selfies where day = d and author_id = auth.uid()) $$;

grant execute on function public.is_member(), public.my_role(), public.i_answered_question(uuid),
  public.i_submitted_review(date), public.i_answered_quiz(uuid), public.i_posted_selfie(date) to authenticated;

-- 3a. Plain "members can read" tables
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','app_settings','gratitude_items','questions','daily_question_assignments','pet_state','room_unlocks',
    'goals','bucket_places','adventure_ideas','feelings','promises','voice_notes','timeline_events',
    'corkboard_items','moods','comfort_items','quiz_questions','this_or_that_pairs','this_or_that_choices',
    'puzzles','badges_earned','star_ledger','events_feed','daily_surprises']
  loop
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_member())', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- 3b. Tables where each person writes their own rows (insert / update / delete own)
do $$
declare r record;
begin
  for r in select * from (values
    ('gratitude_items','author_id'),('notes','author_id'),('question_answers','author_id'),
    ('weekly_reviews','author_id'),('wishlist_items','owner_id'),('moods','author_id'),
    ('comfort_items','owner_id'),('quiz_answers','answered_by'),('this_or_that_choices','user_id')
  ) as x(tbl, col) loop
    execute format('create policy "write own insert" on public.%I for insert to authenticated with check (public.is_member() and %I = auth.uid())', r.tbl, r.col);
    execute format('create policy "write own update" on public.%I for update to authenticated using (%I = auth.uid()) with check (%I = auth.uid())', r.tbl, r.col, r.col);
    execute format('create policy "write own delete" on public.%I for delete to authenticated using (%I = auth.uid())', r.tbl, r.col);
    execute format('grant select, insert, update, delete on public.%I to authenticated', r.tbl);
  end loop;
end $$;

-- 3c. Shared tables: either person adds and edits; you can only delete what you made
do $$
declare t text;
begin
  foreach t in array array['questions','goals','bucket_places','adventure_ideas','timeline_events','corkboard_items','quiz_questions','this_or_that_pairs','puzzles']
  loop
    execute format('create policy "members insert" on public.%I for insert to authenticated with check (public.is_member())', t);
    execute format('create policy "members update" on public.%I for update to authenticated using (public.is_member()) with check (public.is_member())', t);
    execute format('create policy "delete own" on public.%I for delete to authenticated using (created_by = auth.uid())', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- 3d. Profiles: change only your own, and only the friendly columns
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant update (display_name, nickname, timezone, avatar, push_subscriptions, names_chosen) on public.profiles to authenticated;
-- app_settings: either person may rename the site or change the pet's name
create policy "members update settings" on public.app_settings for update to authenticated using (public.is_member()) with check (public.is_member());
grant update (site_name, pet_name, theme_defaults) on public.app_settings to authenticated;

-- 3e. Special rules ----------------------------------------------------------
-- Draft wishes are readable only by their author until shared.
create policy "read notes" on public.notes for select to authenticated
  using (public.is_member() and (not is_draft or author_id = auth.uid()));

-- Hidden until both: you see the other person's answer only after you have given yours.
create policy "read answers" on public.question_answers for select to authenticated
  using (author_id = auth.uid() or public.i_answered_question(question_id));
create policy "read reviews" on public.weekly_reviews for select to authenticated
  using (author_id = auth.uid() or public.i_submitted_review(week_start));
create policy "read quiz answers" on public.quiz_answers for select to authenticated
  using (answered_by = auth.uid() or public.i_answered_quiz(question_id));

-- Secret wishlist: unrevealed items are readable only by their owner.
create policy "read wishlist" on public.wishlist_items for select to authenticated
  using (owner_id = auth.uid() or (public.is_member() and revealed));

-- Letters: unreadable by the receiver until delivery time.
create policy "read letters" on public.letters for select to authenticated
  using (from_id = auth.uid() or (to_id = auth.uid() and deliver_at <= now()));
create policy "send letters" on public.letters for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and to_id <> auth.uid());
create policy "open letters" on public.letters for update to authenticated
  using (to_id = auth.uid() and deliver_at <= now()) with check (to_id = auth.uid());
grant select, insert on public.letters to authenticated;
grant update (opened_at) on public.letters to authenticated;

-- Capsules: content unreadable until unlock_at (the database enforces it, not the screen).
create policy "read capsules" on public.capsules for select to authenticated
  using (author_id = auth.uid() or (unlock_at <= now() and ("to" = 'both' or "to" = public.my_role())));
create policy "write capsules" on public.capsules for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());
create policy "open capsules" on public.capsules for update to authenticated
  using (author_id = auth.uid() or (unlock_at <= now() and ("to" = 'both' or "to" = public.my_role())));
create policy "delete own capsules before unlock" on public.capsules for delete to authenticated
  using (author_id = auth.uid() and unlock_at > now());
grant select, insert, delete on public.capsules to authenticated;
grant update (opened_at) on public.capsules to authenticated;

-- Countdowns without secrets: lets the app show "unlocks in 3 days" for locked capsules/letters.
create function public.upcoming_capsules()
  returns table (id uuid, author_id uuid, "to" text, unlock_at timestamptz)
  language sql stable security definer set search_path = public as
$$ select c.id, c.author_id, c."to", c.unlock_at from public.capsules c
   where public.is_member() and c.unlock_at > now() and (c."to" = 'both' or c."to" = public.my_role()) $$;
create function public.upcoming_letters()
  returns table (id uuid, from_id uuid, deliver_at timestamptz)
  language sql stable security definer set search_path = public as
$$ select l.id, l.from_id, l.deliver_at from public.letters l
   where l.to_id = auth.uid() and l.deliver_at > now() $$;
grant execute on function public.upcoming_capsules(), public.upcoming_letters() to authenticated;

-- Feelings, promises, voice notes: the sender writes, the receiver can mark seen / redeemed / favourite.
create policy "send feelings" on public.feelings for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and to_id <> auth.uid());
create policy "see feelings" on public.feelings for update to authenticated using (to_id = auth.uid());
grant insert on public.feelings to authenticated;
grant update (seen_at) on public.feelings to authenticated;

create policy "give promises" on public.promises for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and to_id <> auth.uid());
create policy "redeem promises" on public.promises for update to authenticated using (to_id = auth.uid());
create policy "delete own promises" on public.promises for delete to authenticated using (from_id = auth.uid() and redeemed_at is null);
grant insert, delete on public.promises to authenticated;
grant update (redeemed_at) on public.promises to authenticated;

create policy "leave voice notes" on public.voice_notes for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and to_id <> auth.uid());
create policy "favourite voice notes" on public.voice_notes for update to authenticated using (public.is_member());
create policy "delete own voice notes" on public.voice_notes for delete to authenticated using (from_id = auth.uid());
grant insert, delete on public.voice_notes to authenticated;
grant update (favorited) on public.voice_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Selfies: two-sided reveal and the 24-hour rule
-- ---------------------------------------------------------------------------
-- You can see the other person's selfie row only after posting your own that day.
create policy "read selfies" on public.selfies for select to authenticated
  using (author_id = auth.uid() or public.i_posted_selfie(day));
create policy "post selfie" on public.selfies for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());
create policy "confirm or retake selfie" on public.selfies for update to authenticated
  using (public.is_member() and (author_id = auth.uid() or public.i_posted_selfie(day)));
grant select, insert, update on public.selfies to authenticated;

create function public.selfie_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    -- The server decides the 24 hours; the app cannot choose a longer life.
    new.status := 'pending';
    new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;
    new.image_expires_at := now() + interval '24 hours';
    new.image_deleted_at := null;
    if new.storage_path is null or new.storage_path not like new.author_id::text || '/%' then
      raise exception 'A selfie must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  -- Signed-in people only. The cleanup job (no signed-in person) is trusted.
  if auth.uid() is not null then
    new.author_id := old.author_id; new.day := old.day; new.created_at := old.created_at;

    if old.status = 'retry' and new.status = 'pending' and old.author_id = auth.uid() then
      -- Re-take after "try again": a fresh photo gets a fresh 24 hours.
      if new.storage_path is null or new.storage_path not like old.author_id::text || '/%' then
        raise exception 'A selfie must be uploaded to your own folder.';
      end if;
      new.image_expires_at := now() + interval '24 hours';
      new.image_deleted_at := null;
      new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;

    elsif old.status = 'pending' and new.status in ('confirmed', 'retry') then
      if old.author_id = auth.uid() then
        raise exception 'Only the other person can confirm this selfie.';
      end if;
      if new.status = 'confirmed' and old.storage_path is null then
        raise exception 'That photo has already floated away. Ask for a new one.';
      end if;
      new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := case when new.status = 'confirmed' then auth.uid() else null end;
      new.confirmed_at := case when new.status = 'confirmed' then now() else null end;

    else
      -- Everything else: photo, status and expiry are frozen. Only the other person adds a reaction or comment.
      new.status := old.status; new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
      if old.author_id = auth.uid() then new.reaction := old.reaction; new.comment := old.comment; end if;
    end if;
  end if;
  return new;
end $$;
create trigger selfie_guard_ins before insert on public.selfies for each row execute function public.selfie_guard();
create trigger selfie_guard_upd before update on public.selfies for each row execute function public.selfie_guard();

-- ---------------------------------------------------------------------------
-- 5. Storage buckets (all private) and their rules
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('selfies',  'selfies',  false, 26214400, array['image/jpeg','image/png','image/webp']),
  ('memories', 'memories', false,  5242880, array['image/jpeg','image/png','image/webp']),
  ('voice',    'voice',    false, 10485760, array['audio/*'])
on conflict (id) do nothing;

-- A selfie file can be opened only while it is still within its 24 hours, and only by its owner
-- or by the other person once they have posted their own selfie for that day.
create function public.can_view_selfie(p text) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.selfies s
     where s.storage_path = p and s.image_expires_at > now()
       and (s.author_id = auth.uid()
            or exists (select 1 from public.selfies m where m.author_id = auth.uid() and m.day = s.day))) $$;
grant execute on function public.can_view_selfie(text) to authenticated;

create policy "selfies: open" on storage.objects for select to authenticated
  using (bucket_id = 'selfies' and public.is_member() and public.can_view_selfie(name));
create policy "selfies: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'selfies' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
create policy "selfies: remove own" on storage.objects for delete to authenticated
  using (bucket_id = 'selfies' and (storage.foldername(name))[1] = auth.uid()::text);

-- memories + voice: members only. Anything under capsules/ or letters/ follows the locking rules of its row.
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (bucket_id in ('memories', 'voice') and public.is_member() and (
    coalesce((storage.foldername(name))[1], '') not in ('capsules', 'letters')
    or exists (select 1 from public.capsules c where c.photo_path = name or c.voice_path = name)
    or exists (select 1 from public.letters l where l.photo_path = name)));
create policy "memories+voice: upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('memories', 'voice') and public.is_member());
create policy "memories+voice: remove own" on storage.objects for delete to authenticated
  using (bucket_id in ('memories', 'voice') and owner_id = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- 6. Setup helpers
-- ---------------------------------------------------------------------------
-- Run ONCE, after creating the two accounts: select public.setup_two_profiles();
create function public.setup_two_profiles() returns text language plpgsql as $$
declare n int; u record; i int := 0;
begin
  select count(*) into n from auth.users;
  if n <> 2 then
    raise exception 'Expected exactly 2 accounts in Authentication > Users, found %.', n;
  end if;
  for u in select id from auth.users order by created_at loop
    i := i + 1;
    insert into public.profiles (id, role, display_name)
    values (u.id, case when i = 1 then 'a' else 'b' end, case when i = 1 then 'Sunny' else 'Moonie' end)
    on conflict (id) do nothing;
  end loop;
  return 'Done: both profiles are ready.';
end $$;
revoke execute on function public.setup_two_profiles() from public, anon, authenticated;

-- Called by the app after every sign-in. The first time each person signs in, their time zone is saved.
-- When BOTH people have signed in, "days of us" starts counting from that day.
create function public.claim_first_login(tz text default 'UTC') returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); zone text; local_day date;
begin
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'not a member';
  end if;
  zone := case when exists (select 1 from pg_timezone_names where name = tz) then tz else null end;
  update public.profiles
     set timezone = case when first_login_at is null then coalesce(zone, timezone) else timezone end,
         first_login_at = coalesce(first_login_at, now())
   where id = me;
  if (select count(*) from public.profiles where first_login_at is not null) = 2 then
    select (now() at time zone timezone)::date into local_day from public.profiles where id = me;
    update public.app_settings set start_date = local_day where start_date is null;
  end if;
end $$;
grant execute on function public.claim_first_login(text) to authenticated;

-- Used by the optional keep-alive (a harmless "are you awake?" with no data in it).
create function public.ping() returns text language sql stable as $$ select 'ok' $$;
grant execute on function public.ping() to anon, authenticated;

-- Final sweep: the signed-out world may only call the harmless ping().
revoke execute on all functions in schema public from anon;
grant execute on function public.ping() to anon;

-- The hourly cleanup job and other server-side code use the service_role key. Grant it access explicitly,
-- so it works whether or not "grant API access to new tables automatically" is switched on.
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tell the API to pick up the new tables and functions straight away.
notify pgrst, 'reload schema';

commit;
