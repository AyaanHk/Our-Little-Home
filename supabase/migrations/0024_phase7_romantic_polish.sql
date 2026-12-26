-- =============================================================================
-- 0024: Phase 7 Romantic Polish (Quiz, This or That, Adventure Categories)
-- Adds 'romantic' quiz category, removes 7 generic unanswered seeded quiz
-- questions (never touches user-created or answered questions), adds 12 close
-- romantic quiz questions and 14 cute romantic This or That pairs, and expands
-- adventure_ideas categories with romantic/date_night/travel/movies/games/other.
-- Single atomic transaction, safe and idempotent. Does not touch 0001-0023.
-- =============================================================================
begin;

-- 1. Expand quiz_questions category constraint to include 'romantic'
alter table public.quiz_questions
  drop constraint if exists quiz_questions_category_valid,
  add constraint quiz_questions_category_valid check (
    category is null or category in ('romantic', 'favorites', 'memories', 'what_would_i_do', 'silly')
  );

-- 2. Expand adventure_ideas category constraint with romantic & fun categories + 'other'
alter table public.adventure_ideas
  drop constraint if exists adventure_category_valid,
  add constraint adventure_category_valid check (
    category is null or category in (
      'romantic', 'date_night', 'cozy', 'food', 'outdoors',
      'travel', 'movies', 'games', 'creative', 'other'
    )
  );

-- 3. Remove 7 generic unanswered seeded quiz questions (preserves answered & custom ones)
delete from public.quiz_questions q
 where q.created_by is null
   and lower(btrim(q.text)) in (
     'which flower or plant feels the most like me?',
     'if i woke up with an unexpected day off, how would i spend the morning?',
     'if i could learn one cozy hobby overnight, which one would it be?',
     'which fictional pet or sidekick matches my chaotic energy?',
     'if i were a weather forecast, what would my sunny-to-sleepy label be?',
     'what random skill am i secretly proud of?',
     'if i had a superpower only useful on weekends, what would i pick?'
   )
   and not exists (
     select 1 from public.quiz_answers qa
      where qa.question_id = q.id
   );

-- 4. Add 12 closer, romantic seeded quiz questions (idempotent)
insert into public.quiz_questions (text, category)
select q.text, q.category
from (values
  ('Where on my face or hands do I melt the most when you kiss me?', 'romantic'),
  ('What little thing you do gives me butterflies every single time?', 'romantic'),
  ('Which kind of hug from you makes my whole day better?', 'romantic'),
  ('What is my favorite way for us to cuddle or stay close together?', 'romantic'),
  ('What compliment from you stays in my head all day long?', 'romantic'),
  ('When I miss you the most, what is the first thing I wish we were doing together?', 'romantic'),
  ('What is my dream romantic date night with just the two of us?', 'romantic'),
  ('What tiny gesture makes me feel the most loved and safe with you?', 'romantic'),
  ('Which pet name or sweet thing you call me makes my heart skip a beat?', 'romantic'),
  ('If I could freeze one slow, quiet moment in your arms forever, what would it look like?', 'romantic'),
  ('When did I realize how deeply I had fallen for you?', 'memories'),
  ('If you pulled me in for a slow dance in the living room tonight, how would I react?', 'what_would_i_do')
) as q(text, category)
where not exists (
  select 1 from public.quiz_questions existing
   where lower(btrim(existing.text)) = lower(btrim(q.text))
);

-- 5. Add 14 cute romantic This or That pairs (idempotent)
insert into public.this_or_that_pairs (option_a, option_b)
select p.option_a, p.option_b
from (values
  ('Long cuddles', 'Tight bear hugs'),
  ('Forehead kisses', 'Cheek kisses'),
  ('Slow kisses', 'Stealing quick kisses'),
  ('Holding hands everywhere', 'Arms wrapped around each other'),
  ('Cuddling in bed all morning', 'Late-night drive together'),
  ('Slow dancing in the kitchen', 'Stargazing under one blanket'),
  ('Whispered sweet nothings', 'Handwritten love letters'),
  ('Neck kisses', 'Hand kisses'),
  ('Falling asleep on call', 'Good-morning voice notes'),
  ('Candlelit dinner at home', 'Sunset picnic for two'),
  ('Playing with your hair', 'Cozy back rubs'),
  ('Stealing your hoodie', 'Sharing one big blanket'),
  ('Surprise flowers', 'Surprise love note in your pocket'),
  ('Movie night cuddles', 'Midnight balcony talks')
) as p(option_a, option_b)
where not exists (
  select 1 from public.this_or_that_pairs existing
   where lower(btrim(existing.option_a)) = lower(btrim(p.option_a))
     and lower(btrim(existing.option_b)) = lower(btrim(p.option_b))
);

grant all on all tables in schema public to service_role;
notify pgrst, 'reload schema';
commit;
