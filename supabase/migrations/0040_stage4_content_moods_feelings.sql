-- =============================================================================
-- 0040: Stage 4 — Romantic Content Pack, Moods, Love Tank & Feelings
--       (CP-01, CP-02, CP-03, S-14, S-15, R-03, R-04)
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0039.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. (S-14 + CP-01) Expand questions.category to include 'romantic' & seed 60
-- ---------------------------------------------------------------------------
alter table public.questions
  drop constraint if exists questions_category,
  add constraint questions_category check (
    category is null or category in ('gentle', 'fun', 'deep', 'ours', 'romantic')
  );

insert into public.questions (text, category, created_by)
select v.text, 'romantic', null
  from (values
    ('What did you think the very first time you saw me?'),
    ('When did you first know this was something special?'),
    ('What is a tiny thing I do that makes you fall for me again?'),
    ('Where would you kiss me first if I were next to you right now?'),
    ('What do you miss most when we are apart?'),
    ('What is your favorite photo of us, and why that one?'),
    ('What song would play in the movie scene where we meet?'),
    ('What is something I said once that you never forgot?'),
    ('How would you describe my laugh to someone who has never heard it?'),
    ('What does being held by me feel like?'),
    ('What is the most loved you have ever felt with me?'),
    ('What were you too shy to tell me in the beginning?'),
    ('If we could relive one day together, which one would you choose?'),
    ('What do you want our mornings to look like one day?'),
    ('What is one small way I can love you better this week?'),
    ('What do you tell other people about me?'),
    ('What is your favorite place on my face?'),
    ('What made you smile about us today?'),
    ('Which of our ordinary moments is secretly your favorite?'),
    ('What would you write on a note and hide in my pocket?'),
    ('What do you hope never changes about us?'),
    ('What is the sweetest dream you have had about me?'),
    ('When do you find me the cutest?'),
    ('What is a fear that feels smaller because of me?'),
    ('What would our little house smell like?'),
    ('What do you love about who you are when you are with me?'),
    ('What is a first you still want to have with me?'),
    ('If you had to describe us in three words, which would they be?'),
    ('What is a hard moment we came through that made you love me more?'),
    ('What did I do recently that made you feel cared for?'),
    ('What would you want us to be doing exactly one year from now?'),
    ('Which of my habits would you miss if it disappeared?'),
    ('What is your favorite way to be woken up by me?'),
    ('What is something you want us to learn together?'),
    ('What would you cook for me on a rainy Sunday?'),
    ('What color is our love, and why?'),
    ('Which trip with me do you dream about the most?'),
    ('What does "I love you" mean when you say it to me?'),
    ('What is one question you have always wanted to ask me?'),
    ('When was the last time I gave you butterflies?'),
    ('What do you want us to laugh about when we are very old?'),
    ('What is the best surprise I could give you on a normal Tuesday?'),
    ('What is the first thing you want to do the next time you see me?'),
    ('How do you like to be comforted when you go quiet?'),
    ('What do I do that makes you feel safe?'),
    ('If I had a day off just to spoil you, what would we do?'),
    ('What is a promise you want to make to me today?'),
    ('What would you name a star if you could give me one?'),
    ('Which smell instantly reminds you of me?'),
    ('What is something about me you noticed before anyone else did?'),
    ('What is your favorite thing we have never told anyone?'),
    ('What do you think our future selves would thank us for?'),
    ('When did you feel proudest to be mine?'),
    ('What is one thing about your day you wish I had been there for?'),
    ('How would you ask me to dance?'),
    ('What part of our story would you tell first?'),
    ('What is one thing you forgave me for that I should thank you for?'),
    ('What do you think I do not know about how much you love me?'),
    ('What tiny tradition should only belong to us?'),
    ('If this were our last message of the day, what would you want me to know?')
  ) as v(text)
 where not exists (select 1 from public.questions q where lower(q.text) = lower(v.text));

-- S-14: Pick romantic/ours at least 4 of every 7 days; never repeat within 180 days.
create or replace function public.todays_question(p_day date)
  returns table (question_id uuid, question_text text, category text)
  language plpgsql security definer set search_path = public as
$$
#variable_conflict use_column
declare
  picked uuid;
  v_prefer_romantic boolean;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  if not exists (select 1 from public.daily_question_assignments a where a.date = p_day) then
    -- 4 out of every 7 days (Mon, Wed, Fri, Sun) favor romantic/ours questions.
    v_prefer_romantic := extract(isodow from p_day) in (1, 3, 5, 7);

    if v_prefer_romantic then
      select q.id into picked
        from public.questions q
       where q.category in ('romantic', 'ours')
         and not exists (
           select 1 from public.daily_question_assignments a
            where a.question_id = q.id and a.date > p_day - 180
         )
         and not exists (select 1 from public.question_answers qa where qa.question_id = q.id)
       order by random()
       limit 1;
    end if;

    if picked is null then
      select q.id into picked
        from public.questions q
       where not exists (
           select 1 from public.daily_question_assignments a
            where a.question_id = q.id and a.date > p_day - 180
         )
         and not exists (select 1 from public.question_answers qa where qa.question_id = q.id)
       order by random()
       limit 1;
    end if;

    if picked is null then
      select q.id into picked
        from public.questions q
        left join public.daily_question_assignments a on a.question_id = q.id
       group by q.id
       order by max(a.date) nulls first, random()
       limit 1;
    end if;

    if picked is not null then
      insert into public.daily_question_assignments (date, question_id)
      values (p_day, picked)
      on conflict (date) do nothing;
    end if;
  end if;

  return query
    select q.id, q.text, q.category
      from public.daily_question_assignments a
      join public.questions q on q.id = a.question_id
     where a.date = p_day;
end $$;

-- ---------------------------------------------------------------------------
-- 2. (CP-02) Know-Me Quiz: allow 'romantic' category & seed 32 questions
-- ---------------------------------------------------------------------------
alter table public.quiz_questions
  drop constraint if exists quiz_questions_category_valid,
  add constraint quiz_questions_category_valid check (
    category in ('favorites', 'memories', 'what_would_i_do', 'silly', 'romantic')
  );

insert into public.quiz_questions (text, category, created_by)
select v.text, v.cat, null
  from (values
    ('What do I love most about the way you hug me?', 'romantic'),
    ('What is the first thing I look at when I see you?', 'romantic'),
    ('What would I want you to whisper in my ear?', 'romantic'),
    ('Which outfit of yours makes me lose my words?', 'romantic'),
    ('What makes me jealous in the silliest way?', 'romantic'),
    ('What do I do when I am trying to get your attention?', 'romantic'),
    ('What is my favorite time of day to kiss you?', 'romantic'),
    ('What would I save first: our first message, our first photo, or your hoodie?', 'romantic'),
    ('What is my perfect breakfast in bed?', 'favorites'),
    ('Which season do I love us in the most?', 'favorites'),
    ('What is my favorite dessert to share with you?', 'favorites'),
    ('What flower would I pick for myself?', 'favorites'),
    ('Which song do I always turn up?', 'favorites'),
    ('What is my dream house detail I will not give up?', 'favorites'),
    ('What is my favorite thing to wear at home?', 'favorites'),
    ('What snack do I pretend to share but do not want to?', 'favorites'),
    ('What was I wearing the first time we met?', 'memories'),
    ('Which message from you did I read more than once?', 'memories'),
    ('What was I most nervous about at the start?', 'memories'),
    ('What is the funniest thing that ever happened to us?', 'memories'),
    ('Which of our days would I live again?', 'memories'),
    ('What did I tell my best friend about you first?', 'memories'),
    ('What would I do if you fell asleep on my shoulder?', 'what_would_i_do'),
    ('What would I do if we got lost in a new city together?', 'what_would_i_do'),
    ('What would I do first if you showed up at my door right now?', 'what_would_i_do'),
    ('How would I react to a surprise party?', 'what_would_i_do'),
    ('What would I order for you if you could not decide?', 'what_would_i_do'),
    ('What sound do I make when I am sleepy?', 'silly'),
    ('Which animal am I first thing in the morning?', 'silly'),
    ('What do I always say I will do "in five minutes"?', 'silly'),
    ('What would I be arrested for?', 'silly'),
    ('What is my most dramatic everyday reaction?', 'silly')
  ) as v(text, cat)
 where not exists (select 1 from public.quiz_questions qq where lower(qq.text) = lower(v.text));

-- ---------------------------------------------------------------------------
-- 3. (CP-03) This or That: seed 30 romantic pairs
-- ---------------------------------------------------------------------------
insert into public.this_or_that_pairs (option_a, option_b, created_by)
select v.a, v.b, null
  from (values
    ('Good-morning kiss', 'Goodnight kiss'),
    ('Big spoon', 'Little spoon'),
    ('Kiss in the rain', 'Kiss in the snow'),
    ('Slow dance', 'Silly dance'),
    ('Breakfast in bed', 'Midnight snack in bed'),
    ('Love song', 'Love poem'),
    ('Hold my hand', 'Hold my face'),
    ('Long walk', 'Long drive'),
    ('Tiny wedding', 'Huge party'),
    ('Matching pajamas', 'Matching rings'),
    ('Beach at sunrise', 'Rooftop at sunset'),
    ('Cook for me', 'Cook with me'),
    ('Fall asleep first', 'Watch me fall asleep'),
    ('Bubble bath', 'Blanket fort'),
    ('Home together all day', 'Out until midnight'),
    ('Surprise me', 'Plan it with me'),
    ('Text all day', 'One long call'),
    ('First date again', 'Tenth anniversary now'),
    ('Sing to me', 'Read to me'),
    ('Nose kisses', 'Eyelid kisses'),
    ('Share dessert', 'Order two'),
    ('Old photo album', 'Polaroid camera'),
    ('City lights', 'Stars only'),
    ('Your hoodie', 'Your T-shirt'),
    ('Tickle fight', 'Pillow fight'),
    ('Love letter', 'Voice note at 2 am'),
    ('Snowed in', 'Rained in'),
    ('Hug from behind', 'Hug that lifts me up'),
    ('Two cats', 'Two dogs'),
    ('Forever home by the sea', 'Forever home in the hills')
  ) as v(a, b)
 where not exists (
   select 1 from public.this_or_that_pairs t
    where lower(t.option_a) = lower(v.a) and lower(t.option_b) = lower(v.b)
 );

-- ---------------------------------------------------------------------------
-- 4. (S-15) Weekly review optional loved_when column
-- ---------------------------------------------------------------------------
alter table public.weekly_reviews
  add column if not exists loved_when text;

alter table public.weekly_reviews
  drop constraint if exists weekly_reviews_loved_when_len,
  add constraint weekly_reviews_loved_when_len check (
    loved_when is null or char_length(btrim(loved_when)) <= 600
  );

-- ---------------------------------------------------------------------------
-- 5. (R-03) 4 new romantic moods + moods.love_tank
-- ---------------------------------------------------------------------------
alter table public.moods
  add column if not exists love_tank text;

alter table public.moods
  drop constraint if exists moods_orb_color,
  add constraint moods_orb_color check (
    orb_color is null or orb_color in (
      'butter', 'mint', 'sky', 'peach', 'blush', 'lavender', 'periwinkle', 'rose',
      'flirty', 'missing_you', 'butterflies', 'needy'
    )
  );

alter table public.moods
  drop constraint if exists moods_love_tank_check,
  add constraint moods_love_tank_check check (
    love_tank is null or love_tank in ('words', 'time', 'touch', 'help', 'gifts')
  );

-- ---------------------------------------------------------------------------
-- 6. (R-04) 10 new feelings + custom_feelings table (max 12 rows, RLS, Realtime)
-- ---------------------------------------------------------------------------
alter table public.feelings
  drop constraint if exists feelings_type_valid,
  add constraint feelings_type_valid check (
    type in (
      'care-package', 'hug', 'thinking-of-you', 'good-luck', 'proud-of-you',
      'miss-you', 'kiss', 'call-me', 'flower',
      'forehead_kiss', 'cuddle', 'i_love_you', 'good_morning', 'goodnight_kiss',
      'so_cute', 'come_here', 'im_sorry', 'holding_you', 'save_dance', 'custom'
    )
  );

create table if not exists public.custom_feelings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users,
  emoji text not null check (char_length(btrim(emoji)) between 1 and 8),
  label text not null check (char_length(btrim(label)) between 1 and 24)
);

create or replace function public.custom_feelings_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  new.emoji := btrim(coalesce(new.emoji, ''));
  new.label := btrim(coalesce(new.label, ''));
  if char_length(new.emoji) < 1 or char_length(new.emoji) > 8 then
    raise exception 'Please pick a cute emoji.';
  end if;
  if char_length(new.label) < 1 or char_length(new.label) > 24 then
    raise exception 'Please keep the label up to 24 characters.';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if (select count(*) from public.custom_feelings) >= 12 then
      raise exception 'You already have 12 custom feelings saved.';
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists custom_feelings_guard on public.custom_feelings;
create trigger custom_feelings_guard before insert or update on public.custom_feelings
  for each row execute function public.custom_feelings_guard();

alter table public.custom_feelings enable row level security;

drop policy if exists "custom_feelings: members read" on public.custom_feelings;
create policy "custom_feelings: members read" on public.custom_feelings
  for select to authenticated using (public.is_member());

drop policy if exists "custom_feelings: members insert own" on public.custom_feelings;
create policy "custom_feelings: members insert own" on public.custom_feelings
  for insert to authenticated with check (public.is_member() and created_by = auth.uid());

drop policy if exists "custom_feelings: members delete" on public.custom_feelings;
create policy "custom_feelings: members delete" on public.custom_feelings
  for delete to authenticated using (public.is_member());

revoke all on table public.custom_feelings from public, anon;
grant select, insert, delete on table public.custom_feelings to authenticated;

alter table public.custom_feelings replica identity full;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'custom_feelings'
     ) then
    execute 'alter publication supabase_realtime add table public.custom_feelings';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Explicit privileges (Mode A & Mode B safe)
-- ---------------------------------------------------------------------------
revoke execute on function public.custom_feelings_guard() from public, anon, authenticated;
revoke execute on function public.todays_question(date) from public, anon;
grant execute on function public.todays_question(date) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
