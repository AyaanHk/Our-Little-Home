-- =============================================================================
-- 0003: Mood & Weather + Daily Notes (Phase 3, version 0.3.0)
-- Run ONCE in a new SQL query after 0001 and 0002. Nothing is deleted.
-- (SQL Editor > New query > paste > Run > choose "Run with RLS".)
-- If anything fails, nothing is changed (the whole file is one transaction).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. feelings: care packages carry an item from the comfort menu and a short note.
--    No policy changes: senders insert their own; receivers may only set seen_at.
-- ---------------------------------------------------------------------------
alter table public.feelings
  add column note text,
  add column item text;
alter table public.feelings
  add constraint feelings_note_len check (note is null or char_length(note) <= 280),
  add constraint feelings_item_len check (item is null or char_length(item) <= 80);

-- ---------------------------------------------------------------------------
-- 2. notes: sweet things and little wishes
-- ---------------------------------------------------------------------------
alter table public.notes
  add constraint notes_body_len check (char_length(btrim(body, E' \t\r\n')) between 1 and 2000);
create index notes_created_idx on public.notes (created_at desc);

create function public.notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare prefix text;
begin
  if tg_op = 'INSERT' then
    -- The app cannot choose these: a wish always starts "open", sweet things have no status.
    new.resolved_at := null;
    new.deleted_at := null;
    new.status := case when new.kind = 'wish' then 'open' else null end;
  else
    if auth.uid() is not null then
      new.author_id := old.author_id;
      new.kind := old.kind;
      new.created_at := old.created_at;
      -- Status changes only go through set_wish_status() below.
      if coalesce(current_setting('olc.status_change', true), '0') <> '1' then
        new.status := old.status;
        new.resolved_at := old.resolved_at;
      end if;
      -- Once a wish is shared it can never go back to being a draft.
      if not old.is_draft then
        new.is_draft := false;
      end if;
    end if;
  end if;

  -- Always: sweet things never carry a tag, status or draft flag.
  if new.kind = 'sweet' then
    new.tag := null;
    new.status := null;
    new.resolved_at := null;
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
create trigger notes_guard before insert or update on public.notes
  for each row execute function public.notes_guard();

-- Either person may move a shared wish along: open -> talked about -> resolved (and back).
create function public.set_wish_status(p_note uuid, p_status text) returns void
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
  select id, kind, is_draft, author_id, deleted_at into n from public.notes where id = p_note;
  if not found or n.deleted_at is not null or (n.is_draft and n.author_id <> auth.uid()) then
    raise exception 'That note could not be found.';
  end if;
  if n.kind <> 'wish' then
    raise exception 'Only little wishes have a status.';
  end if;
  if n.is_draft then
    raise exception 'Share this wish first.';
  end if;

  perform set_config('olc.status_change', '1', true);
  update public.notes
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then now() else null end
   where id = p_note;
  -- Switch the flag off again straight away so it cannot leak into later statements.
  perform set_config('olc.status_change', '0', true);
end $$;

-- ---------------------------------------------------------------------------
-- 3. gratitude_items
-- ---------------------------------------------------------------------------
alter table public.gratitude_items
  add constraint gratitude_body_len check (char_length(btrim(body, E' \t\r\n')) between 1 and 280);

-- ---------------------------------------------------------------------------
-- 4. questions and answers
-- ---------------------------------------------------------------------------
alter table public.questions
  add constraint questions_text_len check (char_length(btrim(text, E' \t\r\n')) between 4 and 200),
  add constraint questions_category check (category is null or category in ('gentle', 'fun', 'deep', 'ours'));
alter table public.question_answers
  add constraint answers_body_len check (char_length(btrim(body, E' \t\r\n')) between 1 and 1000);

create function public.answer_guard() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null then
    new.question_id := old.question_id;
    new.author_id := old.author_id;
    new.created_at := old.created_at;
    if (select count(*) from public.question_answers where question_id = old.question_id) >= 2 then
      raise exception 'Answers are final once you have both answered.';
    end if;
  end if;
  return new;
end $$;
create trigger answer_guard before update on public.question_answers
  for each row execute function public.answer_guard();

-- ---------------------------------------------------------------------------
-- 5. todays_question(day): both people always get the same question for a day.
-- ---------------------------------------------------------------------------
create function public.todays_question(p_day date)
  returns table (question_id uuid, question_text text, category text)
  language plpgsql security definer set search_path = public as
$$
#variable_conflict use_column
declare picked uuid;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  if not exists (select 1 from public.daily_question_assignments a where a.date = p_day) then
    -- A question that has never been asked...
    select q.id into picked
      from public.questions q
     where not exists (select 1 from public.daily_question_assignments a where a.question_id = q.id)
     order by random()
     limit 1;
    -- ...or, once every question has had its turn, the one asked longest ago.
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
-- 6. The question bank (160 questions: 50 gentle, 60 fun, 50 deep)
-- ---------------------------------------------------------------------------
insert into public.questions (text, category, created_by) values
  -- gentle
  ('What was the best part of your day today?', 'gentle', null),
  ('What is one small thing that made you smile recently?', 'gentle', null),
  ('What is your favourite way to spend a slow morning?', 'gentle', null),
  ('What song has been stuck in your head lately?', 'gentle', null),
  ('What is a smell that always makes you feel at home?', 'gentle', null),
  ('What is your comfort food when you feel tired?', 'gentle', null),
  ('What little thing could I do tomorrow to make your day easier?', 'gentle', null),
  ('What are you looking forward to this week?', 'gentle', null),
  ('Which colour feels like your mood today?', 'gentle', null),
  ('What is something kind someone did for you recently?', 'gentle', null),
  ('What is your favourite time of day, and why?', 'gentle', null),
  ('What is a tiny habit that makes you feel good?', 'gentle', null),
  ('What do you like to do when it rains?', 'gentle', null),
  ('What drink do you reach for when you need a hug in a cup?', 'gentle', null),
  ('Who made you laugh the most this week?', 'gentle', null),
  ('What is one thing you are proud of from today?', 'gentle', null),
  ('What is a cozy movie you could watch again and again?', 'gentle', null),
  ('What is your favourite thing about where you live?', 'gentle', null),
  ('What helps you fall asleep on a busy night?', 'gentle', null),
  ('What is something you learned recently that surprised you?', 'gentle', null),
  ('What is the softest, coziest thing you own?', 'gentle', null),
  ('What is a compliment you still remember?', 'gentle', null),
  ('What would your perfect lazy Sunday look like?', 'gentle', null),
  ('What is your favourite season, and what do you enjoy most about it?', 'gentle', null),
  ('What is something that always cheers you up?', 'gentle', null),
  ('Which small moment from today would you like to keep?', 'gentle', null),
  ('What is a sound that makes you feel calm?', 'gentle', null),
  ('What is your favourite snack right now?', 'gentle', null),
  ('What is a place where you always feel peaceful?', 'gentle', null),
  ('What is one thing you want to do just for yourself this week?', 'gentle', null),
  ('What made you feel cared for recently?', 'gentle', null),
  ('What is your favourite kind of weather for a walk?', 'gentle', null),
  ('What is a book, show or game you are enjoying lately?', 'gentle', null),
  ('What little thing about us makes you happy?', 'gentle', null),
  ('What is the nicest message you received this week?', 'gentle', null),
  ('If today had a theme song, what would it be?', 'gentle', null),
  ('What is something you are grateful for right now?', 'gentle', null),
  ('How do you like to be comforted when you feel low?', 'gentle', null),
  ('What is a childhood treat you still enjoy?', 'gentle', null),
  ('What is one thing that went better than you expected today?', 'gentle', null),
  ('What is your favourite way for us to say good night?', 'gentle', null),
  ('What is something small you would like more of in your days?', 'gentle', null),
  ('Which emoji best describes your week so far?', 'gentle', null),
  ('What is your favourite memory from this month?', 'gentle', null),
  ('What is a hobby you would like to spend more time on?', 'gentle', null),
  ('What does a really good day feel like for you?', 'gentle', null),
  ('What is one thing you would tell your morning self?', 'gentle', null),
  ('What is your favourite thing to wear on a cozy day?', 'gentle', null),
  ('What are three words that describe how you feel right now?', 'gentle', null),
  ('What is a little goal you have for tomorrow?', 'gentle', null),
  -- fun
  ('If you could have any animal as a pet, real or magical, what would it be?', 'fun', null),
  ('Which superpower would you pick for just one day?', 'fun', null),
  ('If you could live inside any cartoon, which one would it be?', 'fun', null),
  ('What is the silliest thing you have ever done to make someone laugh?', 'fun', null),
  ('Pizza or pasta, and which toppings?', 'fun', null),
  ('If you were a flavour of ice cream, which one would you be?', 'fun', null),
  ('What would you name a pet goldfish?', 'fun', null),
  ('Which fictional character would be your best friend?', 'fun', null),
  ('If you could only eat one breakfast forever, what would it be?', 'fun', null),
  ('What is your go-to karaoke song?', 'fun', null),
  ('If a puppy could talk, what would it say first?', 'fun', null),
  ('What is the weirdest food combination you secretly enjoy?', 'fun', null),
  ('If you could swap lives with an animal for a day, which one would you pick?', 'fun', null),
  ('Which board game or card game would you never lose at?', 'fun', null),
  ('If you had a tiny shop, what would you sell?', 'fun', null),
  ('What would your theme song be if you were a superhero?', 'fun', null),
  ('What is the funniest word you know?', 'fun', null),
  ('If you could teleport anywhere right now, where would you go?', 'fun', null),
  ('Which era would you visit with a time machine?', 'fun', null),
  ('What would you do with a whole day of free time and no plans?', 'fun', null),
  ('If you were a cloud, what shape would you be?', 'fun', null),
  ('What is your most useless talent?', 'fun', null),
  ('Cats or dogs, and how would you defend your answer?', 'fun', null),
  ('If you could invent a holiday, what would we celebrate?', 'fun', null),
  ('What is the best sandwich ever made?', 'fun', null),
  ('Which emoji do you use the most?', 'fun', null),
  ('If you had a dragon, what colour would it be and what would you name it?', 'fun', null),
  ('What would be the title of a movie about your life?', 'fun', null),
  ('What is your favourite dance move, even if it is a silly one?', 'fun', null),
  ('If you could be famous for one thing, what would it be?', 'fun', null),
  ('Would you rather have a flying carpet or an invisibility cloak?', 'fun', null),
  ('What is a snack you could eat every single day?', 'fun', null),
  ('If animals could vote, which one would be in charge?', 'fun', null),
  ('Sweet popcorn or salty popcorn?', 'fun', null),
  ('What is the strangest dream you remember?', 'fun', null),
  ('If you could design a new flavour of crisps, what would it taste like?', 'fun', null),
  ('Which cartoon villain do you secretly like?', 'fun', null),
  ('What would you name a robot helper?', 'fun', null),
  ('If you were a vegetable, which one would you be and why?', 'fun', null),
  ('Would you rather explore the deep sea or outer space?', 'fun', null),
  ('What is the best smell in the whole world?', 'fun', null),
  ('If you could master any instrument instantly, which one would it be?', 'fun', null),
  ('What would your perfect pancake have on it?', 'fun', null),
  ('If you had a magic wand for five minutes, what would you do?', 'fun', null),
  ('Which song makes you dance no matter where you are?', 'fun', null),
  ('What is the most fun you have ever had on a rainy day?', 'fun', null),
  ('If you could shrink to the size of a mouse for a day, what would you do?', 'fun', null),
  ('Which three things would you bring to a desert island?', 'fun', null),
  ('What is the cutest animal in the world?', 'fun', null),
  ('If you could add one room to your home, what would it be?', 'fun', null),
  ('What is a word you always spell wrong?', 'fun', null),
  ('If you were a sticker, what would you look like?', 'fun', null),
  ('Would you rather sing in public or dance in public?', 'fun', null),
  ('What is your favourite thing to doodle?', 'fun', null),
  ('If you could rename Monday, what would you call it?', 'fun', null),
  ('What is the best name for a cozy café?', 'fun', null),
  ('If you had to wear one outfit forever, what would it be?', 'fun', null),
  ('What would you do if you found a talking cat?', 'fun', null),
  ('Which fruit is the most underrated?', 'fun', null),
  ('If we had a secret handshake, what would it look like?', 'fun', null),
  -- deep
  ('What is something you wish more people knew about you?', 'deep', null),
  ('When do you feel most like yourself?', 'deep', null),
  ('What is a lesson that took you a long time to learn?', 'deep', null),
  ('What does feeling safe mean to you?', 'deep', null),
  ('What is a dream you have never told anyone?', 'deep', null),
  ('Who has shaped the person you are today the most?', 'deep', null),
  ('What is something you used to believe that you no longer do?', 'deep', null),
  ('What does home mean to you?', 'deep', null),
  ('What is a fear you would like to let go of?', 'deep', null),
  ('When was the last time you felt really proud of yourself?', 'deep', null),
  ('What is one thing you hope we never stop doing?', 'deep', null),
  ('What is a memory that still makes you feel warm inside?', 'deep', null),
  ('How do you know when you need a break?', 'deep', null),
  ('What kind of person do you hope to be in ten years?', 'deep', null),
  ('What is something that is hard for you to ask for?', 'deep', null),
  ('What is one way I could support you better?', 'deep', null),
  ('What is a moment when you felt truly understood?', 'deep', null),
  ('What makes a day feel meaningful to you?', 'deep', null),
  ('What is something you are still learning to forgive yourself for?', 'deep', null),
  ('What does kindness look like to you?', 'deep', null),
  ('What is a small thing that makes you feel appreciated?', 'deep', null),
  ('What is a goal that scares you a little, in a good way?', 'deep', null),
  ('What is something from your childhood you want to keep forever?', 'deep', null),
  ('How do you like to show care to the people closest to you?', 'deep', null),
  ('What is the bravest thing you have ever done?', 'deep', null),
  ('What do you need most when you are stressed?', 'deep', null),
  ('What is something you hope to understand better about yourself?', 'deep', null),
  ('What is a little tradition you would like us to start?', 'deep', null),
  ('Which moment with me do you think about most often?', 'deep', null),
  ('What does growing together mean to you?', 'deep', null),
  ('What is a part of your story that shaped how you see the world?', 'deep', null),
  ('What is something you find beautiful that others might overlook?', 'deep', null),
  ('What helps you feel calm when everything feels like too much?', 'deep', null),
  ('What is a quality you admire in me?', 'deep', null),
  ('What is a quality you admire in yourself?', 'deep', null),
  ('When do you feel closest to me?', 'deep', null),
  ('What is one thing you would like to change about how you spend your time?', 'deep', null),
  ('What is a hope you carry for the future?', 'deep', null),
  ('What does a really good apology sound like to you?', 'deep', null),
  ('What is something that always makes you feel brave again?', 'deep', null),
  ('What is a worry you would like to share, even a tiny one?', 'deep', null),
  ('What would you like to be remembered for?', 'deep', null),
  ('What is something you have changed your mind about this year?', 'deep', null),
  ('What is the kindest thing you have ever done for a stranger?', 'deep', null),
  ('How has the past year changed you?', 'deep', null),
  ('What makes you feel at peace with yourself?', 'deep', null),
  ('What is something you are looking forward to growing into?', 'deep', null),
  ('What is a small promise you could keep to yourself this month?', 'deep', null),
  ('What does a good friendship need, in your eyes?', 'deep', null),
  ('What would you say to someone you admire if you had one minute?', 'deep', null);

-- ---------------------------------------------------------------------------
-- 7. weekly_reviews: hidden until BOTH have submitted, final once submitted
-- ---------------------------------------------------------------------------
alter table public.weekly_reviews
  add constraint weekly_reviews_len check (
    coalesce(char_length(high), 0) <= 600 and coalesce(char_length(low), 0) <= 600 and coalesce(char_length(next_week), 0) <= 600),
  add constraint weekly_reviews_not_empty check (
    coalesce(btrim(high, E' \t\r\n'), '') <> '' or coalesce(btrim(low, E' \t\r\n'), '') <> '' or coalesce(btrim(next_week, E' \t\r\n'), '') <> '');

drop policy "read reviews" on public.weekly_reviews;
create policy "read reviews" on public.weekly_reviews for select to authenticated
  using (author_id = auth.uid() or (submitted_at is not null and public.i_submitted_review(week_start)));

create function public.review_guard() returns trigger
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
  new.submitted_at := now();
  return new;
end $$;
create trigger review_guard before insert or update on public.weekly_reviews
  for each row execute function public.review_guard();

-- ---------------------------------------------------------------------------
-- 8. moods: orb, weather and battery share one row per person per day
-- ---------------------------------------------------------------------------
alter table public.moods
  add constraint moods_orb_color check (orb_color is null or orb_color in ('butter', 'mint', 'sky', 'peach', 'blush', 'lavender', 'periwinkle', 'rose')),
  add constraint moods_orb_shape check (orb_shape is null or orb_shape in ('round', 'cloud', 'flower', 'star', 'heart')),
  add constraint moods_weather check (weather is null or weather in ('sunny', 'partly-cloudy', 'cloudy', 'rainy', 'stormy', 'rainbow', 'snowy')),
  add constraint moods_note_len check (note is null or char_length(note) <= 140),
  add constraint moods_battery_note_len check (battery_note is null or char_length(battery_note) <= 140);
create index moods_day_idx on public.moods (day desc);

create function public.mood_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.day is null or abs(new.day - (now() at time zone 'utc')::date) > 1 then
      raise exception 'That day is out of range.';
    end if;
  elsif auth.uid() is not null then
    new.author_id := old.author_id;
    new.day := old.day;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger mood_guard before insert or update on public.moods
  for each row execute function public.mood_guard();

-- ---------------------------------------------------------------------------
-- 9. comfort_items
-- ---------------------------------------------------------------------------
alter table public.comfort_items
  add constraint comfort_text_len check (char_length(btrim(text, E' \t\r\n')) between 1 and 80);

-- ---------------------------------------------------------------------------
-- 10. Privileges (automatic grants are OFF on this project, so everything is explicit)
-- ---------------------------------------------------------------------------
revoke execute on function public.notes_guard(), public.answer_guard(), public.review_guard(), public.mood_guard() from public, anon, authenticated;
revoke execute on function public.set_wish_status(uuid, text), public.todays_question(date) from public, anon;
grant execute on function public.set_wish_status(uuid, text), public.todays_question(date) to authenticated, service_role;

grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
