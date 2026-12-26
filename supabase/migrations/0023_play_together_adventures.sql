-- =============================================================================
-- 0023: Play Together & Adventures & Dreams (Phase 7)
-- Hardens quiz_questions, quiz_answers, puzzles (+ new puzzle_messages),
-- this_or_that_pairs, this_or_that_choices, goals, bucket_places,
-- adventure_ideas, and wishlist_items.
-- Adds curated warm seeds, storage folder rules for bucket/ & adventures/,
-- modular snapshot_play_adventures(), Realtime coverage, and Mode A & B safe
-- explicit privileges.
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0022.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. quiz_questions & quiz_answers (scoped hidden-until-both + finality)
-- ---------------------------------------------------------------------------
alter table public.quiz_questions
  drop constraint if exists quiz_questions_text_len,
  add constraint quiz_questions_text_len check (
    char_length(btrim(text)) between 1 and 200
  );

alter table public.quiz_questions
  drop constraint if exists quiz_questions_category_valid,
  add constraint quiz_questions_category_valid check (
    category is null or category in ('favorites', 'memories', 'what_would_i_do', 'silly')
  );

create or replace function public.quiz_questions_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.text := btrim(coalesce(new.text, ''));
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.text := btrim(coalesce(new.text, ''));
  return new;
end $$;

drop trigger if exists quiz_questions_guard on public.quiz_questions;
create trigger quiz_questions_guard before insert or update on public.quiz_questions
  for each row execute function public.quiz_questions_guard();

-- Ensure cascading delete from quiz_questions -> quiz_answers
alter table public.quiz_answers
  drop constraint if exists quiz_answers_question_id_fkey,
  add constraint quiz_answers_question_id_fkey
    foreign key (question_id) references public.quiz_questions(id) on delete cascade;

alter table public.quiz_answers
  drop constraint if exists quiz_answers_answer_len,
  add constraint quiz_answers_answer_len check (
    answer is null or char_length(btrim(answer)) between 1 and 300
  );

alter table public.quiz_answers
  drop constraint if exists quiz_answers_guess_len,
  add constraint quiz_answers_guess_len check (
    guess is null or char_length(btrim(guess)) between 1 and 300
  );

alter table public.quiz_answers
  drop constraint if exists quiz_answers_unique_triplet,
  add constraint quiz_answers_unique_triplet unique (question_id, about_id, answered_by);

create index if not exists quiz_answers_question_about_idx
  on public.quiz_answers (question_id, about_id);

-- Scoped hidden-until-both helper: only true once auth.uid() submitted for this EXACT (question_id, about_id).
create or replace function public.i_answered_quiz_about(q uuid, target uuid) returns boolean
  language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.quiz_answers
     where question_id = q
       and about_id = target
       and answered_by = auth.uid()
  );
$$;

drop policy if exists "read quiz answers" on public.quiz_answers;
create policy "read quiz answers" on public.quiz_answers for select to authenticated
  using (answered_by = auth.uid() or public.i_answered_quiz_about(question_id, about_id));

create or replace function public.quiz_answers_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.answered_by := coalesce(auth.uid(), new.answered_by);
    if not exists (select 1 from public.profiles where id = new.about_id) then
      raise exception 'Quiz subject must be one of the two members.';
    end if;

    if new.about_id = new.answered_by then
      new.answer := btrim(coalesce(new.answer, ''));
      if char_length(new.answer) = 0 then
        raise exception 'Please write your answer before submitting.';
      end if;
      new.guess := null;
    else
      new.guess := btrim(coalesce(new.guess, ''));
      if char_length(new.guess) = 0 then
        raise exception 'Please write your guess before submitting.';
      end if;
      new.answer := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    raise exception 'Quiz answers are locked once submitted.';
  end if;
  return new;
end $$;

drop trigger if exists quiz_answers_guard on public.quiz_answers;
create trigger quiz_answers_guard before insert or update on public.quiz_answers
  for each row execute function public.quiz_answers_guard();

create or replace function public.quiz_answers_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  -- Content-free feed signal so answers are never leaked before both submit.
  perform public.emit_event(
    'quiz_answered',
    new.answered_by,
    jsonb_build_object(
      'answer_id', new.id,
      'question_id', new.question_id,
      'about_id', new.about_id
    )
  );

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles where id = new.answered_by;
  v_tz := coalesce(v_tz, 'UTC');
  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*) into v_today_count
    from public.star_ledger
   where user_id = new.answered_by
     and reason = 'quiz_answer'
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < 5 then
    perform public.award_stars(new.answered_by, 5, 'quiz_answer', 'quiz_answers', new.id);
  end if;
  return null;
end $$;

drop trigger if exists quiz_answers_events on public.quiz_answers;
create trigger quiz_answers_events after insert on public.quiz_answers
  for each row execute function public.quiz_answers_events_trg();

create or replace function public.quiz_answers_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'quiz_answered'
     and payload->>'answer_id' = old.id::text;
  return null;
end $$;

drop trigger if exists quiz_answers_cleanup_events on public.quiz_answers;
create trigger quiz_answers_cleanup_events after delete on public.quiz_answers
  for each row execute function public.quiz_answers_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 2. puzzles (sealed halves + answer) & puzzle_messages (clue chat)
-- ---------------------------------------------------------------------------
alter table public.puzzles
  add column if not exists answer text,
  add column if not exists solved_at timestamptz,
  add column if not exists solved_by uuid references auth.users;

alter table public.puzzles
  drop constraint if exists puzzles_title_len,
  add constraint puzzles_title_len check (
    char_length(btrim(title)) between 1 and 80
  );

alter table public.puzzles
  drop constraint if exists puzzles_answer_len,
  add constraint puzzles_answer_len check (
    answer is null or char_length(btrim(answer)) between 1 and 120
  );

-- Column-level security: authenticated members CANNOT directly SELECT half_a, half_b, or answer.
revoke select on public.puzzles from public, anon, authenticated;
grant select (id, created_at, created_by, title, data, solved_at, solved_by) on public.puzzles to authenticated;
grant insert, update, delete on public.puzzles to authenticated;

create or replace function public.puzzles_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.title := btrim(coalesce(new.title, ''));
    new.answer := btrim(coalesce(new.answer, ''));
    if char_length(new.answer) = 0 then
      raise exception 'Please provide the puzzle answer.';
    end if;
    if new.half_a is null or new.half_b is null then
      raise exception 'Both halves of the puzzle are required.';
    end if;
    new.created_by := coalesce(auth.uid(), new.created_by);
    if current_user = 'authenticated' then
      new.solved_at := null;
      new.solved_by := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    if old.solved_at is not null then
      raise exception 'Solved puzzles cannot be edited.';
    end if;
    if old.created_by is distinct from auth.uid() then
      raise exception 'Only the creator can edit an unsolved puzzle.';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.solved_at := old.solved_at;
    new.solved_by := old.solved_by;
    new.title := btrim(coalesce(new.title, ''));
    new.answer := btrim(coalesce(new.answer, ''));
    if char_length(new.answer) = 0 then
      raise exception 'Please provide the puzzle answer.';
    end if;
    if new.half_a is null or new.half_b is null then
      raise exception 'Both halves of the puzzle are required.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists puzzles_guard on public.puzzles;
create trigger puzzles_guard before insert or update on public.puzzles
  for each row execute function public.puzzles_guard();

create or replace function public.get_coop_puzzles()
returns table (
  id uuid,
  created_at timestamptz,
  created_by uuid,
  title text,
  data jsonb,
  my_half jsonb,
  other_half jsonb,
  solved_at timestamptz,
  solved_by uuid
)
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_role text;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  v_role := public.my_role();

  return query
    select
      p.id,
      p.created_at,
      p.created_by,
      p.title,
      p.data,
      case when v_role = 'a' then p.half_a else p.half_b end as my_half,
      case
        when p.solved_at is null then null::jsonb
        when v_role = 'a' then p.half_b
        else p.half_a
      end as other_half,
      p.solved_at,
      p.solved_by
    from public.puzzles p
    order by p.solved_at is not null asc, p.created_at asc;
end $$;

create or replace function public.solve_coop_puzzle(p_puzzle_id uuid, p_guess text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_row public.puzzles%rowtype;
  v_guess text;
  v_answer text;
  v_p record;
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_row from public.puzzles where id = p_puzzle_id for update;
  if not found then
    return jsonb_build_object('solved', false, 'alreadySolved', false);
  end if;
  if v_row.solved_at is not null then
    return jsonb_build_object('solved', true, 'alreadySolved', true);
  end if;

  v_guess := regexp_replace(btrim(lower(coalesce(p_guess, ''))), '\s+', ' ', 'g');
  v_answer := regexp_replace(btrim(lower(coalesce(v_row.answer, ''))), '\s+', ' ', 'g');

  if v_answer = '' or v_guess <> v_answer then
    return jsonb_build_object('solved', false, 'alreadySolved', false);
  end if;

  update public.puzzles
     set solved_at = now(),
         solved_by = v_me
   where id = v_row.id;

  -- Award 15 stars to both profiles (each capped at 3/local day).
  for v_p in select id, coalesce(nullif(btrim(timezone), ''), 'UTC') as tz from public.profiles loop
    v_tz := v_p.tz;
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = v_p.id
       and reason = 'puzzle_solved'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 3 then
      perform public.award_stars(v_p.id, 15, 'puzzle_solved', 'puzzles', v_row.id);
    end if;
  end loop;

  perform public.emit_event(
    'puzzle_solved',
    v_me,
    jsonb_build_object('puzzle_id', v_row.id, 'title', v_row.title)
  );

  return jsonb_build_object('solved', true, 'alreadySolved', false);
end $$;

create or replace function public.puzzles_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'puzzle_solved'
     and payload->>'puzzle_id' = old.id::text;
  return null;
end $$;

drop trigger if exists puzzles_cleanup_events on public.puzzles;
create trigger puzzles_cleanup_events after delete on public.puzzles
  for each row execute function public.puzzles_cleanup_events_trg();

-- Clue chat messages for Co-op Puzzles
create table if not exists public.puzzle_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  puzzle_id uuid not null references public.puzzles(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users,
  body text not null check (char_length(btrim(body)) between 1 and 400)
);

create index if not exists puzzle_messages_puzzle_created_idx
  on public.puzzle_messages (puzzle_id, created_at asc);

alter table public.puzzle_messages enable row level security;
revoke all on public.puzzle_messages from public, anon, authenticated;
grant select, insert, delete on public.puzzle_messages to authenticated;

drop policy if exists "members read" on public.puzzle_messages;
create policy "members read" on public.puzzle_messages for select to authenticated
  using (public.is_member());

drop policy if exists "write own insert" on public.puzzle_messages;
create policy "write own insert" on public.puzzle_messages for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());

drop policy if exists "write own delete" on public.puzzle_messages;
create policy "write own delete" on public.puzzle_messages for delete to authenticated
  using (author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. this_or_that_pairs & this_or_that_choices (hidden-until-both + finality)
-- ---------------------------------------------------------------------------
alter table public.this_or_that_pairs
  drop constraint if exists tot_option_a_len,
  add constraint tot_option_a_len check (
    char_length(btrim(option_a)) between 1 and 80
  );

alter table public.this_or_that_pairs
  drop constraint if exists tot_option_b_len,
  add constraint tot_option_b_len check (
    char_length(btrim(option_b)) between 1 and 80
  );

alter table public.this_or_that_choices
  drop constraint if exists this_or_that_choices_pair_id_fkey,
  add constraint this_or_that_choices_pair_id_fkey
    foreign key (pair_id) references public.this_or_that_pairs(id) on delete cascade;

create or replace function public.i_chose_this_or_that(p_pair uuid) returns boolean
  language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.this_or_that_choices
     where pair_id = p_pair
       and user_id = auth.uid()
  );
$$;

drop policy if exists "members read" on public.this_or_that_choices;
drop policy if exists "read this or that choices" on public.this_or_that_choices;
create policy "read this or that choices" on public.this_or_that_choices for select to authenticated
  using (user_id = auth.uid() or public.i_chose_this_or_that(pair_id));

create or replace function public.this_or_that_choices_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(auth.uid(), new.user_id);
    return new;
  end if;

  if current_user = 'authenticated' then
    raise exception 'Choices are locked once picked.';
  end if;
  return new;
end $$;

drop trigger if exists this_or_that_choices_guard on public.this_or_that_choices;
create trigger this_or_that_choices_guard before insert or update on public.this_or_that_choices
  for each row execute function public.this_or_that_choices_guard();

create or replace function public.this_or_that_choices_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
  v_other_choice text;
  v_picked text;
begin
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles where id = new.user_id;
  v_tz := coalesce(v_tz, 'UTC');
  v_local_day := (now() at time zone v_tz)::date;
  v_day_start := (v_local_day::timestamp at time zone v_tz);
  v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

  select count(*) into v_today_count
    from public.star_ledger
   where user_id = new.user_id
     and reason = 'this_or_that'
     and created_at >= v_day_start
     and created_at < v_day_end;

  if v_today_count < 5 then
    perform public.award_stars(new.user_id, 5, 'this_or_that', 'this_or_that_choices', new.id);
  end if;

  select choice into v_other_choice
    from public.this_or_that_choices
   where pair_id = new.pair_id
     and user_id <> new.user_id
   limit 1;

  if v_other_choice is not null and v_other_choice = new.choice then
    select case when new.choice = 'a' then option_a else option_b end into v_picked
      from public.this_or_that_pairs
     where id = new.pair_id;
    perform public.emit_event(
      'this_or_that_match',
      new.user_id,
      jsonb_build_object('pair_id', new.pair_id, 'choice', new.choice, 'label', v_picked)
    );
  end if;
  return null;
end $$;

drop trigger if exists this_or_that_choices_events on public.this_or_that_choices;
create trigger this_or_that_choices_events after insert on public.this_or_that_choices
  for each row execute function public.this_or_that_choices_events_trg();

create or replace function public.this_or_that_pairs_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'this_or_that_match'
     and payload->>'pair_id' = old.id::text;
  return null;
end $$;

drop trigger if exists this_or_that_pairs_cleanup_events on public.this_or_that_pairs;
create trigger this_or_that_pairs_cleanup_events after delete on public.this_or_that_pairs
  for each row execute function public.this_or_that_pairs_cleanup_events_trg();

create or replace function public.this_or_that_choices_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'this_or_that_match'
     and payload->>'pair_id' = old.pair_id::text;
  return null;
end $$;

drop trigger if exists this_or_that_choices_cleanup_events on public.this_or_that_choices;
create trigger this_or_that_choices_cleanup_events after delete on public.this_or_that_choices
  for each row execute function public.this_or_that_choices_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 4. goals (preserve 0005 selfie_after_change() auto-watering!)
-- ---------------------------------------------------------------------------
alter table public.goals
  drop constraint if exists goals_title_len,
  add constraint goals_title_len check (
    char_length(btrim(title)) between 1 and 80
  );

alter table public.goals
  drop constraint if exists goals_target_range,
  add constraint goals_target_range check (
    target between 1 and 100
  );

alter table public.goals
  drop constraint if exists goals_progress_range,
  add constraint goals_progress_range check (
    progress between 0 and target
  );

alter table public.goals
  drop constraint if exists goals_plant_type_valid,
  add constraint goals_plant_type_valid check (
    plant_type is null or plant_type in ('sprout', 'tulip', 'sunflower', 'sakura', 'lavender', 'cactus')
  );

alter table public.goals
  drop constraint if exists goals_stage_range,
  add constraint goals_stage_range check (
    stage between 0 and 4
  );

create or replace function public.goals_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    new.target := greatest(1, least(100, coalesce(new.target, 1)));
    new.progress := greatest(0, least(new.target, coalesce(new.progress, 0)));
    new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
    new.completed_at := case when new.progress >= new.target then coalesce(new.completed_at, now()) else null end;
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.title := btrim(coalesce(new.title, ''));
  new.target := greatest(1, least(100, coalesce(new.target, old.target)));
  new.progress := greatest(0, least(new.target, coalesce(new.progress, old.progress)));

  if old.completed_at is not null then
    new.progress := greatest(old.progress, new.progress);
    new.completed_at := old.completed_at;
  else
    new.completed_at := case when new.progress >= new.target then now() else null end;
  end if;
  new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
  return new;
end $$;

drop trigger if exists goals_guard on public.goals;
create trigger goals_guard before insert or update on public.goals
  for each row execute function public.goals_guard();

create or replace function public.goals_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_newly_done boolean;
  v_actor uuid;
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  v_newly_done := (tg_op = 'INSERT' and new.completed_at is not null)
    or (tg_op = 'UPDATE' and old.completed_at is null and new.completed_at is not null);

  if v_newly_done then
    v_actor := coalesce(auth.uid(), new.created_by);
    perform public.emit_event(
      'goal_completed',
      v_actor,
      jsonb_build_object('goal_id', new.id, 'title', new.title, 'plant_type', new.plant_type)
    );

    if v_actor is not null then
      select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
        from public.profiles where id = v_actor;
      v_tz := coalesce(v_tz, 'UTC');
      v_local_day := (now() at time zone v_tz)::date;
      v_day_start := (v_local_day::timestamp at time zone v_tz);
      v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

      select count(*) into v_today_count
        from public.star_ledger
       where user_id = v_actor
         and reason = 'goal_completed'
         and created_at >= v_day_start
         and created_at < v_day_end;

      if v_today_count < 3 then
        perform public.award_stars(v_actor, 10, 'goal_completed', 'goals', new.id);
      end if;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists goals_events on public.goals;
create trigger goals_events after insert or update on public.goals
  for each row execute function public.goals_events_trg();

create or replace function public.goals_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'goal_completed'
     and payload->>'goal_id' = old.id::text;
  return null;
end $$;

drop trigger if exists goals_cleanup_events on public.goals;
create trigger goals_cleanup_events after delete on public.goals
  for each row execute function public.goals_cleanup_events_trg();

create or replace function public.water_goal(p_goal_id uuid) returns public.goals
  language plpgsql security definer set search_path = public as
$$
declare
  v_row public.goals%rowtype;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_row from public.goals where id = p_goal_id for update;
  if not found then
    raise exception 'Goal not found.';
  end if;
  if v_row.completed_at is not null or v_row.progress >= v_row.target then
    return v_row;
  end if;

  update public.goals
     set progress = least(target, progress + 1)
   where id = v_row.id
   returning * into v_row;

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 5. bucket_places
-- ---------------------------------------------------------------------------
alter table public.bucket_places
  drop constraint if exists bucket_title_len,
  add constraint bucket_title_len check (
    char_length(btrim(title)) between 1 and 80
  );

alter table public.bucket_places
  drop constraint if exists bucket_lat_range,
  add constraint bucket_lat_range check (
    lat is null or lat between -90 and 90
  );

alter table public.bucket_places
  drop constraint if exists bucket_lng_range,
  add constraint bucket_lng_range check (
    lng is null or lng between -180 and 180
  );

alter table public.bucket_places
  drop constraint if exists bucket_status_valid,
  add constraint bucket_status_valid check (
    status in ('dreaming', 'visited')
  );

alter table public.bucket_places
  drop constraint if exists bucket_note_len,
  add constraint bucket_note_len check (
    note is null or char_length(note) <= 500
  );

create or replace function public.bucket_places_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_tz text;
  v_today date;
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    if new.photo_path is not null and new.photo_path not like 'bucket/' || new.created_by::text || '/%' then
      raise exception 'A bucket list photo must be uploaded to your own folder.';
    end if;
    if new.status = 'visited' and new.visited_on is null then
      select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
        from public.profiles where id = new.created_by;
      v_today := (now() at time zone coalesce(v_tz, 'UTC'))::date;
      new.visited_on := v_today;
    elsif new.status = 'dreaming' then
      new.visited_on := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.photo_path is distinct from old.photo_path
       and new.photo_path is not null
       and new.photo_path not like 'bucket/' || auth.uid()::text || '/%' then
      raise exception 'A bucket list photo must be uploaded to your own folder.';
    end if;
  end if;
  new.title := btrim(coalesce(new.title, ''));
  if new.status = 'visited' and old.status <> 'visited' and new.visited_on is null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
      from public.profiles where id = coalesce(auth.uid(), old.created_by);
    v_today := (now() at time zone coalesce(v_tz, 'UTC'))::date;
    new.visited_on := v_today;
  elsif new.status = 'dreaming' then
    new.visited_on := null;
  end if;
  return new;
end $$;

drop trigger if exists bucket_places_guard on public.bucket_places;
create trigger bucket_places_guard before insert or update on public.bucket_places
  for each row execute function public.bucket_places_guard();

create or replace function public.bucket_places_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_actor uuid;
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  v_actor := coalesce(auth.uid(), new.created_by);

  if v_actor is not null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
      from public.profiles where id = v_actor;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);
  end if;

  if tg_op = 'INSERT' then
    perform public.emit_event(
      'bucket_place',
      v_actor,
      jsonb_build_object('bucket_id', new.id, 'title', new.title)
    );

    if v_actor is not null then
      select count(*) into v_today_count
        from public.star_ledger
       where user_id = v_actor
         and reason = 'bucket_place'
         and created_at >= v_day_start
         and created_at < v_day_end;

      if v_today_count < 3 then
        perform public.award_stars(v_actor, 10, 'bucket_place', 'bucket_places', new.id);
      end if;
    end if;
  end if;

  if (tg_op = 'INSERT' and new.status = 'visited')
     or (tg_op = 'UPDATE' and old.status <> 'visited' and new.status = 'visited') then
    perform public.emit_event(
      'bucket_visited',
      v_actor,
      jsonb_build_object('bucket_id', new.id, 'title', new.title)
    );

    if v_actor is not null then
      select count(*) into v_today_count
        from public.star_ledger
       where user_id = v_actor
         and reason = 'bucket_visited'
         and created_at >= v_day_start
         and created_at < v_day_end;

      if v_today_count < 3 then
        perform public.award_stars(v_actor, 10, 'bucket_visited', 'bucket_places', new.id);
      end if;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists bucket_places_events on public.bucket_places;
create trigger bucket_places_events after insert or update on public.bucket_places
  for each row execute function public.bucket_places_events_trg();

create or replace function public.bucket_places_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type in ('bucket_place', 'bucket_visited')
     and payload->>'bucket_id' = old.id::text;
  return null;
end $$;

drop trigger if exists bucket_places_cleanup_events on public.bucket_places;
create trigger bucket_places_cleanup_events after delete on public.bucket_places
  for each row execute function public.bucket_places_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 6. adventure_ideas (role-scoped ratings + own-folder photo)
-- ---------------------------------------------------------------------------
alter table public.adventure_ideas
  drop constraint if exists adventure_title_len,
  add constraint adventure_title_len check (
    char_length(btrim(title)) between 1 and 100
  );

alter table public.adventure_ideas
  drop constraint if exists adventure_category_valid,
  add constraint adventure_category_valid check (
    category is null or category in ('cozy', 'outdoors', 'food', 'creative')
  );

alter table public.adventure_ideas
  drop constraint if exists adventure_status_valid,
  add constraint adventure_status_valid check (
    status in ('idea', 'done')
  );

create or replace function public.adventure_ideas_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_role text;
  v_tz text;
  v_today date;
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    if current_user = 'authenticated' then
      v_role := public.my_role();
      if v_role = 'a' and new.rating_b is not null then
        raise exception 'You can only set your own rating.';
      elsif v_role = 'b' and new.rating_a is not null then
        raise exception 'You can only set your own rating.';
      end if;
    end if;
    if new.photo_path is not null and new.photo_path not like 'adventures/' || new.created_by::text || '/%' then
      raise exception 'An adventure photo must be uploaded to your own folder.';
    end if;
    if new.status = 'done' and new.done_on is null then
      select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
        from public.profiles where id = new.created_by;
      v_today := (now() at time zone coalesce(v_tz, 'UTC'))::date;
      new.done_on := v_today;
    elsif new.status = 'idea' then
      new.done_on := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    v_role := public.my_role();
    if v_role = 'a' and new.rating_b is distinct from old.rating_b then
      raise exception 'You can only update your own rating.';
    elsif v_role = 'b' and new.rating_a is distinct from old.rating_a then
      raise exception 'You can only update your own rating.';
    end if;
    if new.photo_path is distinct from old.photo_path
       and new.photo_path is not null
       and new.photo_path not like 'adventures/' || auth.uid()::text || '/%' then
      raise exception 'An adventure photo must be uploaded to your own folder.';
    end if;
  end if;
  new.title := btrim(coalesce(new.title, ''));
  if new.status = 'done' and old.status <> 'done' and new.done_on is null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
      from public.profiles where id = coalesce(auth.uid(), old.created_by);
    v_today := (now() at time zone coalesce(v_tz, 'UTC'))::date;
    new.done_on := v_today;
  elsif new.status = 'idea' then
    new.done_on := null;
  end if;
  return new;
end $$;

drop trigger if exists adventure_ideas_guard on public.adventure_ideas;
create trigger adventure_ideas_guard before insert or update on public.adventure_ideas
  for each row execute function public.adventure_ideas_guard();

create or replace function public.adventure_ideas_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_actor uuid;
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if (tg_op = 'INSERT' and new.status = 'done')
     or (tg_op = 'UPDATE' and old.status <> 'done' and new.status = 'done') then
    v_actor := coalesce(auth.uid(), new.created_by);
    perform public.emit_event(
      'adventure_done',
      v_actor,
      jsonb_build_object('adventure_id', new.id, 'title', new.title, 'category', new.category)
    );

    if v_actor is not null then
      select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
        from public.profiles where id = v_actor;
      v_tz := coalesce(v_tz, 'UTC');
      v_local_day := (now() at time zone v_tz)::date;
      v_day_start := (v_local_day::timestamp at time zone v_tz);
      v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

      select count(*) into v_today_count
        from public.star_ledger
       where user_id = v_actor
         and reason = 'adventure_done'
         and created_at >= v_day_start
         and created_at < v_day_end;

      if v_today_count < 3 then
        perform public.award_stars(v_actor, 10, 'adventure_done', 'adventure_ideas', new.id);
      end if;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists adventure_ideas_events on public.adventure_ideas;
create trigger adventure_ideas_events after insert or update on public.adventure_ideas
  for each row execute function public.adventure_ideas_events_trg();

create or replace function public.adventure_ideas_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type = 'adventure_done'
     and payload->>'adventure_id' = old.id::text;
  return null;
end $$;

drop trigger if exists adventure_ideas_cleanup_events on public.adventure_ideas;
create trigger adventure_ideas_cleanup_events after delete on public.adventure_ideas
  for each row execute function public.adventure_ideas_cleanup_events_trg();

-- ---------------------------------------------------------------------------
-- 7. wishlist_items (preserves rls_test.sql Section 4 + safe links + got_it)
-- ---------------------------------------------------------------------------
alter table public.wishlist_items
  add column if not exists occasion text;

alter table public.wishlist_items
  drop constraint if exists wishlist_title_len,
  add constraint wishlist_title_len check (
    char_length(btrim(title)) between 1 and 120
  );

alter table public.wishlist_items
  drop constraint if exists wishlist_note_len,
  add constraint wishlist_note_len check (
    note is null or char_length(note) <= 400
  );

alter table public.wishlist_items
  drop constraint if exists wishlist_occasion_len,
  add constraint wishlist_occasion_len check (
    occasion is null or char_length(btrim(occasion)) between 1 and 60
  );

alter table public.wishlist_items
  drop constraint if exists wishlist_link_safe,
  add constraint wishlist_link_safe check (
    link is null or link ~* '^https?://'
  );

drop policy if exists "mark revealed wishlist got_it" on public.wishlist_items;
create policy "mark revealed wishlist got_it" on public.wishlist_items for update to authenticated
  using (public.is_member() and revealed and owner_id <> auth.uid())
  with check (public.is_member() and revealed and owner_id <> auth.uid());

create or replace function public.wishlist_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
    return new;
  end if;

  if current_user = 'authenticated' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    if auth.uid() is distinct from old.owner_id then
      if not old.revealed then
        raise exception 'Hidden wishlist items cannot be updated.';
      end if;
      if new.title is distinct from old.title
         or new.link is distinct from old.link
         or new.note is distinct from old.note
         or new.occasion is distinct from old.occasion
         or new.revealed is distinct from old.revealed then
        raise exception 'You can only mark a revealed wishlist item as got it.';
      end if;
      return new;
    end if;
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.link := nullif(btrim(coalesce(new.link, '')), '');
  new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
  return new;
end $$;

drop trigger if exists wishlist_items_guard on public.wishlist_items;
create trigger wishlist_items_guard before insert or update on public.wishlist_items
  for each row execute function public.wishlist_items_guard();

-- ---------------------------------------------------------------------------
-- 8. Storage policies (adds bucket/ & adventures/ while preserving 0017/0022)
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in (
        'capsules', 'letters', 'notes', 'timeline', 'corkboard', 'bucket', 'adventures'
      )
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
      or (
        coalesce((storage.foldername(name))[1], '') = 'timeline'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.timeline_events te
             where te.photo_path = name
               and te.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'corkboard'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.corkboard_items ci
             where ci.photo_path = name
               and ci.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'bucket'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.bucket_places bp
             where bp.photo_path = name
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'adventures'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.adventure_ideas ai
             where ai.photo_path = name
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
      (
        bucket_id = 'memories'
        and (
          coalesce((storage.foldername(name))[1], '') not in (
            'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures'
          )
          or (storage.foldername(name))[2] = auth.uid()::text
        )
      )
      or (
        bucket_id = 'voice'
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or (
            coalesce((storage.foldername(name))[1], '') = 'capsules'
            and (storage.foldername(name))[2] = auth.uid()::text
          )
        )
      )
    )
  );

drop policy if exists "memories+voice: remove own" on storage.objects;
create policy "memories+voice: remove own" on storage.objects for delete to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and (
      owner_id = auth.uid()::text
      or (
        bucket_id = 'voice'
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or (
            coalesce((storage.foldername(name))[1], '') = 'capsules'
            and (storage.foldername(name))[2] = auth.uid()::text
          )
        )
      )
      or (
        bucket_id = 'memories'
        and coalesce((storage.foldername(name))[1], '') in (
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures'
        )
        and (storage.foldername(name))[2] = auth.uid()::text
      )
    )
    and (
      coalesce((storage.foldername(name))[1], '') <> 'capsules'
      or not exists (
        select 1 from public.capsules c
         where (c.photo_path = name or c.voice_path = name)
           and (c.unlock_at <= now() or c.created_at < now() - interval '30 minutes')
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 9. Curated warm seeds (idempotent)
-- ---------------------------------------------------------------------------
insert into public.quiz_questions (text, category)
select q.text, q.category
from (values
  ('What is my absolute go-to rainy day drink?', 'favorites'),
  ('Which snack could I eat every single day without getting bored?', 'favorites'),
  ('What comfort movie or show can I rewatch forever?', 'favorites'),
  ('Which flower or plant feels the most like me?', 'favorites'),
  ('What is my favorite way to unwind after a long day?', 'favorites'),
  ('What tiny moment of ours always makes me smile when I remember it?', 'memories'),
  ('Which late-night chat of ours do I think about the most?', 'memories'),
  ('What was the first thing I noticed about you?', 'memories'),
  ('Which photo of us (or selfie) is my secret favorite?', 'memories'),
  ('What song instantly reminds me of us?', 'memories'),
  ('If we had a completely free Sunday right now, what would I pick first?', 'what_would_i_do'),
  ('If I woke up with an unexpected day off, how would I spend the morning?', 'what_would_i_do'),
  ('If we won a tiny surprise weekend trip, what kind of place would I choose?', 'what_would_i_do'),
  ('If I could learn one cozy hobby overnight, which one would it be?', 'what_would_i_do'),
  ('If we ordered takeout tonight, what am I most likely reaching for first?', 'what_would_i_do'),
  ('Which fictional pet or sidekick matches my chaotic energy?', 'silly'),
  ('What tiny harmless habit do I have that always gives me away?', 'silly'),
  ('If I were a weather forecast, what would my sunny-to-sleepy label be?', 'silly'),
  ('What random skill am I secretly proud of?', 'silly'),
  ('If I had a superpower only useful on weekends, what would I pick?', 'silly')
) as q(text, category)
where not exists (
  select 1 from public.quiz_questions existing where lower(btrim(existing.text)) = lower(btrim(q.text))
);

insert into public.this_or_that_pairs (option_a, option_b)
select p.option_a, p.option_b
from (values
  ('Chai', 'Coffee'),
  ('Rainy window', 'Golden hour'),
  ('Early mornings', 'Late-night talks'),
  ('Cozy hoodie', 'Fluffy blanket'),
  ('Bookstore date', 'Bakery run'),
  ('Candlelight', 'Fairy lights'),
  ('Sweet breakfast', 'Savory breakfast'),
  ('Ice cream', 'Warm brownies'),
  ('Spicy noodles', 'Cheesy pizza'),
  ('Fresh fruit', 'Chocolate box'),
  ('Homemade dinner', 'Midnight takeout'),
  ('Iced drink', 'Hot mug'),
  ('Mountain cabin', 'Beach sunset'),
  ('Train window', 'Road trip playlist'),
  ('Big city stroll', 'Quiet village'),
  ('Stargazing', 'Sunrise picnic'),
  ('Window seat', 'Aisle seat'),
  ('Surprise trip', 'Planned itinerary'),
  ('Pillow fort', 'Hammock nap'),
  ('Silly voice notes', 'Long letters'),
  ('Dancing in the kitchen', 'Couch movie marathon'),
  ('Matching mugs', 'Matching socks'),
  ('Tiny puppy', 'Sleepy kitten'),
  ('Board game night', 'Trivia showdown')
) as p(option_a, option_b)
where not exists (
  select 1 from public.this_or_that_pairs existing
   where lower(btrim(existing.option_a)) = lower(btrim(p.option_a))
     and lower(btrim(existing.option_b)) = lower(btrim(p.option_b))
);

insert into public.puzzles (title, data, half_a, half_b, answer)
select pz.title, pz.data::jsonb, pz.half_a::jsonb, pz.half_b::jsonb, pz.answer
from (values
  (
    'Warm light',
    '{"hint":"Something cozy that lights up a quiet room."}',
    '{"clue":"I stand tall when you light me, glowing softly in dark rooms,"}',
    '{"clue":"and I slowly melt down in wax as the night goes on."}',
    'candle'
  ),
  (
    'After the rain',
    '{"hint":"Look up when a storm clears."}',
    '{"clue":"I only appear when raindrops meet bright sunshine,"}',
    '{"clue":"painting a curved bridge of seven colors across the sky."}',
    'rainbow'
  ),
  (
    'Dreamer''s guide',
    '{"hint":"Helpful for our bucket list adventures."}',
    '{"clue":"I have cities, rivers, and oceans laid out flat,"}',
    '{"clue":"yet I have no houses, no water, and no trees."}',
    'map'
  ),
  (
    'Gentle keeper',
    '{"hint":"Found on bedside tables and walls."}',
    '{"clue":"I have a round face and two hands that keep turning,"}',
    '{"clue":"yet I have no arms, no legs, and never stop counting time."}',
    'clock'
  ),
  (
    'Evening melody',
    '{"hint":"Makes music when you press it."}',
    '{"clue":"I have eighty-eight keys lined up in a neat row,"}',
    '{"clue":"yet not a single one of them can unlock a door."}',
    'piano'
  ),
  (
    'Quiet follower',
    '{"hint":"Walks right beside you on sunny days."}',
    '{"clue":"I step wherever you go whenever the light is bright,"}',
    '{"clue":"and I disappear the moment you step into the dark."}',
    'shadow'
  )
) as pz(title, data, half_a, half_b, answer)
where not exists (
  select 1 from public.puzzles existing where lower(btrim(existing.title)) = lower(btrim(pz.title))
);

-- ---------------------------------------------------------------------------
-- 10. Modular snapshot_play_adventures() + updated get_corner_snapshot()
-- ---------------------------------------------------------------------------
create or replace function public.snapshot_play_adventures(
  p_me uuid,
  p_day date,
  p_now timestamptz
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid;
  v_quiz_waiting int := 0;
  v_puzzles_unsolved int := 0;
  v_tot_waiting int := 0;
  v_active_goals int := 0;
  v_bucket_dreaming int := 0;
  v_wishlist_for_me int := 0;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;
  v_me := coalesce(auth.uid(), p_me);
  if v_me is null then
    raise exception 'not a member';
  end if;

  -- Pairs where the other person answered/guessed and v_me has not yet submitted for that exact (question_id, about_id).
  select count(*)::int into v_quiz_waiting
    from (
      select distinct qa.question_id, qa.about_id
        from public.quiz_answers qa
       where qa.answered_by <> v_me
         and not exists (
           select 1 from public.quiz_answers mine
            where mine.question_id = qa.question_id
              and mine.about_id = qa.about_id
              and mine.answered_by = v_me
         )
    ) q_wait;

  select count(*)::int into v_puzzles_unsolved
    from public.puzzles p
   where p.solved_at is null;

  select count(*)::int into v_tot_waiting
    from (
      select distinct tc.pair_id
        from public.this_or_that_choices tc
       where tc.user_id <> v_me
         and not exists (
           select 1 from public.this_or_that_choices mine
            where mine.pair_id = tc.pair_id
              and mine.user_id = v_me
         )
    ) t_wait;

  select count(*)::int into v_active_goals
    from public.goals g
   where g.completed_at is null;

  select count(*)::int into v_bucket_dreaming
    from public.bucket_places bp
   where bp.status = 'dreaming';

  select count(*)::int into v_wishlist_for_me
    from public.wishlist_items w
   where w.owner_id <> v_me
     and w.revealed = true
     and w.got_it = false;

  return jsonb_build_object(
    'quizWaiting', v_quiz_waiting,
    'puzzlesUnsolved', v_puzzles_unsolved,
    'thisOrThatWaiting', v_tot_waiting,
    'activeGoals', v_active_goals,
    'bucketDreaming', v_bucket_dreaming,
    'revealedWishlistForMe', v_wishlist_for_me
  );
end $$;

create or replace function public.get_corner_snapshot(
  p_day date,
  p_now timestamptz default now(),
  p_since timestamptz default (now() - interval '24 hours'),
  p_question_id uuid default null,
  p_week_start date default null,
  p_star_since timestamptz default null
) returns jsonb
  language plpgsql
  security invoker
  set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_now timestamptz := now();
  v_since timestamptz := now() - interval '24 hours';
  v_question_id uuid := p_question_id;
  v_moods jsonb;
  v_today_selfies jsonb;
  v_answers jsonb;
  v_pet jsonb;
  v_total_stars bigint;
  v_room_unlocks jsonb;
  v_streak_summary jsonb;
  v_week_selfies jsonb := null;
  v_week_stars jsonb := null;
  v_week_feelings_count int := null;
  v_surprise jsonb;
  v_notes_count int;
  v_events jsonb;
  v_reach_out jsonb;
  v_memories jsonb;
  v_play_adventures jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  select coalesce(jsonb_agg(jsonb_build_object(
    'author_id', m.author_id,
    'orb_color', m.orb_color,
    'orb_shape', m.orb_shape,
    'note', m.note,
    'weather', m.weather,
    'battery', m.battery,
    'battery_note', m.battery_note
  )), '[]'::jsonb)
    into v_moods
    from public.moods m
   where m.day = p_day;

  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
    into v_today_selfies
    from public.selfies s
   where s.day = p_day;

  if v_question_id is null then
    begin
      select tq.question_id
        into v_question_id
        from public.todays_question(p_day) tq
       limit 1;
    exception when others then
      v_question_id := null;
    end;
  end if;

  if v_question_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('author_id', qa.author_id)), '[]'::jsonb)
      into v_answers
      from public.question_answers qa
     where qa.question_id = v_question_id;
  else
    v_answers := '[]'::jsonb;
  end if;

  select to_jsonb(p_row)
    into v_pet
    from (
      select id, name, species, fullness, happiness, sleepiness, level, xp,
             last_fed_at, last_pet_at, last_played_at, accessories
        from public.pet_state
       limit 1
    ) p_row;

  v_total_stars := coalesce(public.star_total(), 0);

  select coalesce(jsonb_agg(to_jsonb(ru)), '[]'::jsonb)
    into v_room_unlocks
    from public.room_unlocks ru;

  v_streak_summary := public.show_up_streak_summary();

  if p_week_start is not null and p_star_since is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'author_id', s.author_id,
      'day', s.day,
      'status', s.status,
      'reaction', s.reaction
    )), '[]'::jsonb)
      into v_week_selfies
      from public.selfies s
     where s.day >= p_week_start
       and s.day <= p_day;

    select coalesce(jsonb_agg(jsonb_build_object('amount', sl.amount)), '[]'::jsonb)
      into v_week_stars
      from public.star_ledger sl
     where sl.created_at >= p_star_since;

    select count(*)::int
      into v_week_feelings_count
      from public.feelings f
     where f.type <> 'care-package'
       and f.created_at >= p_star_since;
  end if;

  select jsonb_build_object('content', ds.content)
    into v_surprise
    from public.daily_surprises ds
   where ds.day = p_day
   limit 1;

  select count(*)::int
    into v_notes_count
    from public.notes n
   where n.author_id <> v_me
     and n.is_draft = false
     and n.deleted_at is null
     and n.created_at >= v_since;

  select coalesce(jsonb_agg(to_jsonb(ef) order by ef.created_at desc), '[]'::jsonb)
    into v_events
    from (
      select id, type, actor_id, payload, created_at
        from public.events_feed
       where type <> 'capsule_sealed'
       order by created_at desc
       limit 8
    ) ef;

  v_reach_out := public.snapshot_reach_out(v_me, v_now, v_since);
  v_memories := public.snapshot_memories(v_me, p_day, v_tz, v_now);
  v_play_adventures := public.snapshot_play_adventures(v_me, p_day, v_now);

  return jsonb_build_object(
    'moods', v_moods,
    'todaySelfies', v_today_selfies,
    'todayQuestionId', v_question_id,
    'answers', v_answers,
    'pet', v_pet,
    'totalStars', v_total_stars,
    'roomUnlocks', v_room_unlocks,
    'streakSummary', v_streak_summary,
    'weekSelfies', v_week_selfies,
    'weekStars', v_week_stars,
    'weekFeelingsCount', v_week_feelings_count,
    'surprise', v_surprise,
    'recentNotes', v_notes_count,
    'events', v_events
  ) || v_reach_out || v_memories || v_play_adventures;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Supabase Realtime & REPLICA IDENTITY FULL for Phase 7 tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'quiz_questions', 'quiz_answers', 'this_or_that_pairs', 'this_or_that_choices',
      'puzzles', 'puzzle_messages', 'goals', 'bucket_places', 'adventure_ideas', 'wishlist_items'
    ] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

alter table public.quiz_questions replica identity full;
alter table public.this_or_that_pairs replica identity full;
alter table public.puzzles replica identity full;
alter table public.puzzle_messages replica identity full;
alter table public.goals replica identity full;
alter table public.bucket_places replica identity full;
alter table public.adventure_ideas replica identity full;
alter table public.wishlist_items replica identity full;

-- ---------------------------------------------------------------------------
-- 12. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function
  public.quiz_questions_guard(),
  public.quiz_answers_guard(),
  public.quiz_answers_events_trg(),
  public.quiz_answers_cleanup_events_trg(),
  public.puzzles_guard(),
  public.puzzles_cleanup_events_trg(),
  public.this_or_that_choices_guard(),
  public.this_or_that_choices_events_trg(),
  public.this_or_that_pairs_cleanup_events_trg(),
  public.this_or_that_choices_cleanup_events_trg(),
  public.goals_guard(),
  public.goals_events_trg(),
  public.goals_cleanup_events_trg(),
  public.bucket_places_guard(),
  public.bucket_places_events_trg(),
  public.bucket_places_cleanup_events_trg(),
  public.adventure_ideas_guard(),
  public.adventure_ideas_events_trg(),
  public.adventure_ideas_cleanup_events_trg(),
  public.wishlist_items_guard()
from public, anon, authenticated;

revoke execute on function
  public.i_answered_quiz_about(uuid, uuid),
  public.i_chose_this_or_that(uuid),
  public.get_coop_puzzles(),
  public.solve_coop_puzzle(uuid, text),
  public.water_goal(uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
from public, anon;

grant execute on function
  public.i_answered_quiz_about(uuid, uuid),
  public.i_chose_this_or_that(uuid),
  public.get_coop_puzzles(),
  public.solve_coop_puzzle(uuid, text),
  public.water_goal(uuid),
  public.snapshot_play_adventures(uuid, date, timestamptz),
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz)
to authenticated, service_role;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
