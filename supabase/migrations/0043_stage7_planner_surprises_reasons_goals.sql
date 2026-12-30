-- =============================================================================
-- 0043: Stage 7 — Date Planner, Trivia Rounds, Goals Auto-Water & 1/hr Limit,
--       Secret Wishlist Claims & Pre-Reveal Edit/Delete, Surprise Pool (CP-05),
--       Planted Surprises, 100 Reasons I Love You
-- IDs: N-03, S-35, S-38, S-39, S-40, CP-05, N-06, N-07
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0042.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Date Planner (N-03)
-- ---------------------------------------------------------------------------
create table if not exists public.date_plans (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  day date not null,
  at_time time,
  where_text text check (where_text is null or char_length(btrim(where_text)) <= 120),
  notes text check (notes is null or char_length(btrim(notes)) <= 1000),
  idea_id uuid references public.adventure_ideas(id) on delete set null,
  bucket_id uuid references public.bucket_places(id) on delete set null,
  status text not null default 'asked' check (status in ('asked', 'yes', 'done', 'cancelled')),
  answered_at timestamptz,
  reminded_at timestamptz,
  timeline_event_id uuid references public.timeline_events(id) on delete set null
);

alter table public.date_plans enable row level security;

drop policy if exists "read date_plans" on public.date_plans;
create policy "read date_plans" on public.date_plans for select to authenticated
  using (public.is_member());

drop policy if exists "insert date_plans" on public.date_plans;
create policy "insert date_plans" on public.date_plans for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

drop policy if exists "update date_plans" on public.date_plans;
create policy "update date_plans" on public.date_plans for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists "delete own asked date_plans" on public.date_plans;
create policy "delete own asked date_plans" on public.date_plans for delete to authenticated
  using (public.is_member() and created_by = auth.uid() and status = 'asked');

grant select, insert, update, delete on public.date_plans to authenticated;

create or replace function public.date_plans_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    new.status := 'asked';
    new.answered_at := null;
    new.reminded_at := null;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.reminded_at := old.reminded_at;
    if old.status = 'done' and new.status <> 'done' then
      raise exception 'A finished date stays in our memories.';
    end if;
    if old.status = 'asked' and new.status in ('yes', 'cancelled') and old.answered_at is null then
      new.answered_at := now();
    end if;
  end if;
  new.title := btrim(coalesce(new.title, ''));
  return new;
end $$;

drop trigger if exists date_plans_guard on public.date_plans;
create trigger date_plans_guard before insert or update on public.date_plans
  for each row execute function public.date_plans_guard();

-- ---------------------------------------------------------------------------
-- 2. Saved Trivia Rounds (S-35)
-- ---------------------------------------------------------------------------
create table if not exists public.trivia_rounds (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  played_by uuid default auth.uid() references auth.users on delete set null,
  score int not null check (score between 0 and 20),
  total int not null check (total between 1 and 20)
);

alter table public.trivia_rounds enable row level security;

drop policy if exists "read trivia_rounds" on public.trivia_rounds;
create policy "read trivia_rounds" on public.trivia_rounds for select to authenticated
  using (public.is_member());

drop policy if exists "insert trivia_rounds" on public.trivia_rounds;
create policy "insert trivia_rounds" on public.trivia_rounds for insert to authenticated
  with check (public.is_member() and played_by = auth.uid());

grant select, insert on public.trivia_rounds to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Goals Garden: auto_water, target_date, steps, 1/hr water + undo (S-38)
-- ---------------------------------------------------------------------------
alter table public.goals
  add column if not exists auto_water boolean,
  add column if not exists target_date date,
  add column if not exists steps jsonb not null default '[]'::jsonb,
  add column if not exists last_watered_a timestamptz,
  add column if not exists last_watered_b timestamptz;

-- Backfill existing goals to true so nothing changes for them; new goals default to false.
update public.goals set auto_water = true where auto_water is null;
alter table public.goals alter column auto_water set default false;
alter table public.goals alter column auto_water set not null;

create or replace function public.goals_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.title := btrim(coalesce(new.title, ''));
    new.target := greatest(1, least(100, coalesce(new.target, 1)));
    new.last_watered_a := null;
    new.last_watered_b := null;
    if current_user = 'authenticated' then
      new.progress := 0;
      new.stage := 0;
      new.completed_at := null;
    else
      new.progress := greatest(0, least(new.target, coalesce(new.progress, 0)));
      new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
      new.completed_at := case when new.progress >= new.target then coalesce(new.completed_at, now()) else null end;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.last_watered_a := old.last_watered_a;
    new.last_watered_b := old.last_watered_b;
    if not (coalesce(current_setting('olc.goal_water', true), '0') = '1' and current_user <> 'authenticated')
       and (
         new.progress is distinct from old.progress
         or new.target is distinct from old.target
         or new.stage is distinct from old.stage
         or new.completed_at is distinct from old.completed_at
       ) then
      raise exception 'Use water_goal() to update goal progress.';
    end if;
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.target := greatest(1, least(100, coalesce(new.target, old.target)));
  new.progress := greatest(0, least(new.target, coalesce(new.progress, old.progress)));

  if old.completed_at is not null and not (coalesce(current_setting('olc.goal_unwater', true), '0') = '1' and current_user <> 'authenticated') then
    new.progress := greatest(old.progress, new.progress);
    new.completed_at := old.completed_at;
  else
    new.completed_at := case when new.progress >= new.target then now() else null end;
  end if;
  new.stage := least(4, floor((new.progress::numeric / greatest(1, new.target)) * 4)::int);
  return new;
end $$;

create or replace function public.water_goal(
  p_goal_id uuid,
  p_request_id uuid default null
) returns public.goals
  language plpgsql security definer set search_path = public as
$$
declare
  v_row public.goals%rowtype;
  v_role text;
  v_last timestamptz;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;

  v_role := public.my_role();
  select * into v_row from public.goals where id = p_goal_id for update;
  if not found then
    raise exception 'Goal not found.';
  end if;

  if p_request_id is not null then
    insert into public.goal_water_requests (request_id, goal_id, user_id)
      values (p_request_id, v_row.id, auth.uid())
      on conflict (request_id) do nothing;
    if not found then
      return v_row;
    end if;
  end if;

  if v_row.completed_at is not null or v_row.progress >= v_row.target then
    return v_row;
  end if;

  -- S-38: max 1 tap of water per person per hour.
  v_last := case when v_role = 'a' then v_row.last_watered_a else v_row.last_watered_b end;
  if v_last is not null and now() < v_last + interval '1 hour' then
    raise exception 'This plant just had a drink — try again in an hour.';
  end if;

  perform set_config('olc.goal_water', '1', true);
  begin
    update public.goals
       set progress = least(target, progress + 1),
           last_watered_a = case when v_role = 'a' then now() else last_watered_a end,
           last_watered_b = case when v_role = 'b' then now() else last_watered_b end
     where id = v_row.id
     returning * into v_row;
  exception when others then
    perform set_config('olc.goal_water', '0', true);
    raise;
  end;
  perform set_config('olc.goal_water', '0', true);

  return v_row;
end $$;

create or replace function public.unwater_goal(p_goal_id uuid) returns public.goals
  language plpgsql security definer set search_path = public as
$$
declare
  v_row public.goals%rowtype;
  v_role text;
  v_last timestamptz;
begin
  if not public.is_member() then
    raise exception 'not a member';
  end if;

  v_role := public.my_role();
  select * into v_row from public.goals where id = p_goal_id for update;
  if not found then
    raise exception 'Goal not found.';
  end if;

  v_last := case when v_role = 'a' then v_row.last_watered_a else v_row.last_watered_b end;
  if v_last is null or now() > v_last + interval '60 seconds' then
    raise exception 'Undo window has passed.';
  end if;

  perform set_config('olc.goal_water', '1', true);
  perform set_config('olc.goal_unwater', '1', true);
  begin
    update public.goals
       set progress = greatest(0, progress - 1),
           last_watered_a = case when v_role = 'a' then null else last_watered_a end,
           last_watered_b = case when v_role = 'b' then null else last_watered_b end
     where id = v_row.id
     returning * into v_row;
  exception when others then
    perform set_config('olc.goal_water', '0', true);
    perform set_config('olc.goal_unwater', '0', true);
    raise;
  end;
  perform set_config('olc.goal_water', '0', true);
  perform set_config('olc.goal_unwater', '0', true);

  return v_row;
end $$;

-- Update selfie_after_change() (preserving 0029 body) so only auto_water = true goals grow from selfies.
create or replace function public.selfie_after_change() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  p record;
  newly_both boolean := false;
begin
  if old.status <> 'confirmed' and new.status = 'confirmed' then
    perform public.award_stars(new.author_id, 15, 'selfie_confirmed', 'selfies', new.id);
    perform public.award_stars(new.confirmed_by, 5, 'selfie_confirm_review', 'selfies', new.id);
    perform public.emit_event('selfie_confirmed', new.confirmed_by,
      jsonb_build_object('day', new.day, 'author_id', new.author_id, 'reaction', new.reaction));

    if (select count(distinct s.author_id)
          from public.selfies s
          join public.profiles pr on pr.id = s.author_id
         where s.day = new.day and s.status = 'confirmed') = 2 then
      for p in select id from public.profiles loop
        if public.award_stars(p.id, 10, 'show_up_both', 'selfies_day:' || new.day::text, null) then
          newly_both := true;
        end if;
      end loop;

      if newly_both then
        perform public.pet_settle(true);
        update public.pet_state
           set fullness = least(100, fullness + 35),
               happiness = least(100, happiness + 15),
               sleepiness = greatest(0, sleepiness - 10),
               last_fed_at = now()
         where id is not null;
        perform public.emit_event('pet_fed', new.confirmed_by,
          jsonb_build_object('source', 'selfies', 'day', new.day));

        perform set_config('olc.goal_water', '1', true);
        begin
          update public.goals
             set progress = least(target, progress + 1),
                 stage = least(4, floor((least(target, progress + 1)::numeric / greatest(1, target)) * 4)::int),
                 completed_at = case when progress + 1 >= target then coalesce(completed_at, now()) else completed_at end
           where completed_at is null
             and auto_water = true;
        exception when others then
          perform set_config('olc.goal_water', '0', true);
          raise;
        end;
        perform set_config('olc.goal_water', '0', true);
      end if;
    end if;

    perform public.evaluate_room_unlocks();

  elsif old.status <> 'retry' and new.status = 'retry' and auth.uid() is not null then
    perform public.emit_event('selfie_retry', auth.uid(),
      jsonb_build_object('day', new.day, 'author_id', new.author_id));
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Secret Wishlist: unlimited pre-reveal edit/delete, price_hint, private claims (S-39)
-- ---------------------------------------------------------------------------
alter table public.wishlist_items
  add column if not exists price_hint text;

alter table public.wishlist_items
  drop constraint if exists wishlist_items_price_hint_valid,
  add constraint wishlist_items_price_hint_valid
    check (price_hint is null or price_hint in ('1', '2', '3'));

create or replace function public.wishlist_items_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
    if current_user = 'authenticated' and auth.uid() is not null then
      new.got_it := false;
      new.fulfill_requested_by := null;
      new.fulfill_requested_at := null;
      new.fulfilled_at := null;
    end if;
    return new;
  end if;

  if current_user = 'authenticated' and auth.uid() is not null then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;

    if coalesce(current_setting('olc.wishlist_fulfill', true), '0') <> '1' then
      if auth.uid() is distinct from old.owner_id then
        raise exception 'Use the wishlist approval actions to mark a wish fulfilled.';
      end if;
      if old.got_it and not new.got_it then
        raise exception 'A completed wish cannot be changed back.';
      end if;
      new.got_it := old.got_it;
      new.fulfill_requested_by := old.fulfill_requested_by;
      new.fulfill_requested_at := old.fulfill_requested_at;
      new.fulfilled_at := old.fulfilled_at;
    end if;

    new.title := btrim(coalesce(new.title, ''));
    new.link := nullif(btrim(coalesce(new.link, '')), '');
    new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');

    if old.revealed and not new.revealed then
      raise exception 'Revealed wishlist items cannot be hidden again.';
    end if;

    -- S-39: Allow editing anytime while unrevealed; lock once revealed.
    if new.title is distinct from old.title
       or new.link is distinct from old.link
       or new.note is distinct from old.note
       or new.occasion is distinct from old.occasion
       or new.price_hint is distinct from old.price_hint then
      if old.revealed then
        raise exception 'Revealed wishlist items cannot be edited.';
      end if;
    end if;

    return new;
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.link := nullif(btrim(coalesce(new.link, '')), '');
  new.occasion := nullif(btrim(coalesce(new.occasion, '')), '');
  return new;
end $$;

create or replace function public.wishlist_items_delete_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated' and auth.uid() is not null then
    if old.got_it = true then
      raise exception 'Completed wishlist items cannot be deleted.';
    end if;
    if old.fulfill_requested_by is not null then
      raise exception 'Respond to the fulfillment request before deleting this wish.';
    end if;
    -- S-39: Unrevealed private wishes can be deleted anytime; revealed items only within 24h.
    if old.revealed = true and now() > old.created_at + interval '24 hours' then
      raise exception 'Revealed wishlist items can only be deleted within 24 hours of adding.';
    end if;
  end if;
  return old;
end $$;

create table if not exists public.wishlist_claims (
  item_id uuid primary key references public.wishlist_items(id) on delete cascade,
  claimed_by uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.wishlist_claims enable row level security;

-- Strictly PRIVATE to the claimer: owner NEVER sees whether a gift is claimed.
drop policy if exists "read own wishlist_claims" on public.wishlist_claims;
create policy "read own wishlist_claims" on public.wishlist_claims for select to authenticated
  using (public.is_member() and claimed_by = auth.uid());

drop policy if exists "insert own wishlist_claims" on public.wishlist_claims;
create policy "insert own wishlist_claims" on public.wishlist_claims for insert to authenticated
  with check (public.is_member() and claimed_by = auth.uid());

drop policy if exists "delete own wishlist_claims" on public.wishlist_claims;
create policy "delete own wishlist_claims" on public.wishlist_claims for delete to authenticated
  using (public.is_member() and claimed_by = auth.uid());

grant select, insert, delete on public.wishlist_claims to authenticated;

create or replace function public.wishlist_claims_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null then
    new.claimed_by := auth.uid();
    if not exists (
      select 1 from public.wishlist_items wi
       where wi.id = new.item_id
         and wi.revealed = true
         and wi.owner_id <> auth.uid()
    ) then
      raise exception 'You can only claim your partner''s revealed wishes.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists wishlist_claims_guard on public.wishlist_claims;
create trigger wishlist_claims_guard before insert on public.wishlist_claims
  for each row execute function public.wishlist_claims_guard();

-- ---------------------------------------------------------------------------
-- 5. Daily Surprise Pool (S-40, CP-05) & Planted Surprises (N-06)
-- ---------------------------------------------------------------------------
create table if not exists public.surprise_pool (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('compliment', 'challenge', 'fact')),
  body text not null unique,
  times_used int not null default 0,
  last_used_day date
);

alter table public.surprise_pool enable row level security;
drop policy if exists "read surprise_pool" on public.surprise_pool;
create policy "read surprise_pool" on public.surprise_pool for select to authenticated
  using (public.is_member());
grant select on public.surprise_pool to authenticated;

insert into public.surprise_pool (kind, body) values
  -- CP-05 sweet lines
  ('compliment', 'Somewhere right now, {name} is glad you exist.'),
  ('compliment', 'You are somebody''s favorite notification.'),
  ('compliment', 'The way you say {name}''s name is probably their favorite sound.'),
  ('compliment', 'You make "home" a person.'),
  ('compliment', 'Nobody has ever been this cute while reading a surprise box.'),
  ('compliment', 'Your "good morning" fixes more than you think.'),
  ('compliment', 'You two are proof that small things count.'),
  ('compliment', '{name} picked you. Every single day so far.'),
  ('compliment', 'You are allowed to be tired and loved at the same time.'),
  ('compliment', 'If hugs could be mailed, your box would be full.'),
  ('compliment', 'Today''s forecast: loved, all day.'),
  ('compliment', 'You are the good part of someone''s day.'),
  -- CP-05 dares
  ('challenge', 'Send a photo of where you wish they were sitting.'),
  ('challenge', 'Give them a new nickname for today only.'),
  ('challenge', 'Say "I love you" in a language neither of you speaks.'),
  ('challenge', 'Leave a 10-second voice note that is only kisses.'),
  ('challenge', 'Tell them the exact moment you knew.'),
  ('challenge', 'Send the last photo of them you saved.'),
  ('challenge', 'Compliment one thing they do not like about themselves.'),
  ('challenge', 'Kiss the screen. Yes, really.'),
  ('challenge', 'Write their name somewhere and send a photo.'),
  ('challenge', 'Ask what they need tonight, then do it.'),
  ('challenge', 'Describe their smile using only food.'),
  ('challenge', 'Plan a five-minute date for today.'),
  ('challenge', 'Send a song and say which line is about them.'),
  ('challenge', 'Say thank you for something from last week.'),
  ('challenge', 'Tell them what you would do if they walked in right now.'),
  ('challenge', 'Copy their favorite pose for today''s selfie.'),
  -- CP-05 true little facts
  ('fact', 'Sea otters sometimes hold paws while resting so they do not drift apart.'),
  ('fact', 'Many pairs of geese stay together for life.'),
  ('fact', 'Male gentoo penguins offer pebbles while courting.'),
  ('fact', 'Some gibbon pairs sing duets together.'),
  ('fact', 'Seahorse pairs greet each other with a little dance in the morning.'),
  ('fact', 'Holding a loved one''s hand can make a stressful moment feel easier.')
on conflict (body) do nothing;

create table if not exists public.planted_surprises (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users on delete cascade,
  for_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('words', 'photo', 'voice', 'promise')),
  body text check (body is null or char_length(btrim(body)) <= 500),
  photo_path text check (photo_path is null or photo_path like 'surprises/%'),
  voice_path text check (voice_path is null or voice_path like 'surprises/%'),
  spot text not null default 'box' check (spot in ('box', 'window', 'mailbox', 'collar')),
  on_day date,
  found_at timestamptz
);

alter table public.planted_surprises enable row level security;

-- Recipient NEVER sees unfound surprises until they tap to find them!
drop policy if exists "read planted_surprises" on public.planted_surprises;
create policy "read planted_surprises" on public.planted_surprises for select to authenticated
  using (
    public.is_member()
    and (from_id = auth.uid() or (for_id = auth.uid() and found_at is not null))
  );

drop policy if exists "insert planted_surprises" on public.planted_surprises;
create policy "insert planted_surprises" on public.planted_surprises for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and for_id <> auth.uid());

drop policy if exists "delete own unfound planted_surprises" on public.planted_surprises;
create policy "delete own unfound planted_surprises" on public.planted_surprises for delete to authenticated
  using (public.is_member() and from_id = auth.uid() and found_at is null);

grant select, insert, delete on public.planted_surprises to authenticated;

create or replace function public.has_hidden_surprise_today(p_day date default null) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_day date;
  v_spots text[];
begin
  if v_me is null or not public.is_member() then
    return jsonb_build_object('has_surprise', false, 'spots', '[]'::jsonb);
  end if;
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = v_me;
  v_day := coalesce(p_day, (now() at time zone coalesce(v_tz, 'UTC'))::date);
  if abs(v_day - (now() at time zone coalesce(v_tz, 'UTC'))::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  select array_agg(distinct ps.spot) into v_spots
    from public.planted_surprises ps
   where ps.for_id = v_me
     and ps.found_at is null
     and (ps.on_day is null or ps.on_day <= v_day);

  return jsonb_build_object(
    'has_surprise', coalesce(array_length(v_spots, 1), 0) > 0,
    'spots', coalesce(to_jsonb(v_spots), '[]'::jsonb)
  );
end $$;

create or replace function public.find_planted_surprise(
  p_spot text default null,
  p_day date default null
) returns public.planted_surprises
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_day date;
  v_row public.planted_surprises%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = v_me;
  v_day := coalesce(p_day, (now() at time zone coalesce(v_tz, 'UTC'))::date);
  if abs(v_day - (now() at time zone coalesce(v_tz, 'UTC'))::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  select * into v_row
    from public.planted_surprises ps
   where ps.for_id = v_me
     and ps.found_at is null
     and (ps.on_day is null or ps.on_day <= v_day)
     and (p_spot is null or ps.spot = p_spot)
   order by ps.on_day asc nulls last, ps.created_at asc
   limit 1
   for update;

  if not found then
    return null;
  end if;

  update public.planted_surprises
     set found_at = now()
   where id = v_row.id
   returning * into v_row;

  return v_row;
end $$;

-- Update open_daily_surprise() to check planted box surprises first, then least-used surprise_pool
create or replace function public.open_daily_surprise(
  p_day date default null
) returns public.daily_surprises
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_pet_name text := 'Biscuit';
  v_other_name text := 'your love';
  v_day date;
  v_kind text;
  v_content jsonb;
  v_planted public.planted_surprises%rowtype;
  v_pool public.surprise_pool%rowtype;
  v_mem jsonb;
  v_row public.daily_surprises%rowtype;
  v_opened jsonb;
  v_already_opened boolean := false;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = v_me;
  select coalesce(nullif(btrim(pet_name), ''), 'Biscuit') into v_pet_name from public.app_settings limit 1;
  select coalesce(nullif(btrim(nickname), ''), nullif(btrim(display_name), ''), 'your love')
    into v_other_name
    from public.profiles
   where id <> v_me
   limit 1;

  v_day := coalesce(p_day, (now() at time zone coalesce(v_tz, 'UTC'))::date);
  if abs(v_day - (now() at time zone coalesce(v_tz, 'UTC'))::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  select * into v_row from public.daily_surprises where day = v_day;
  if not found then
    -- N-06: Hidden surprise placed in the box always wins!
    select * into v_planted
      from public.planted_surprises ps
     where ps.for_id = v_me
       and ps.spot = 'box'
       and ps.found_at is null
       and (ps.on_day is null or ps.on_day <= v_day)
     order by ps.on_day asc nulls last, ps.created_at asc
     limit 1;

    if found then
      update public.planted_surprises set found_at = now() where id = v_planted.id;
      v_kind := 'compliment';
      v_content := jsonb_build_object(
        'title', 'A secret surprise from ' || coalesce(v_other_name, 'your love') || ' 🎁',
        'body', coalesce(v_planted.body, 'Open your little surprise!'),
        'emoji', '🎁',
        'planted_id', v_planted.id,
        'planted_kind', v_planted.kind,
        'photo_path', v_planted.photo_path,
        'voice_path', v_planted.voice_path,
        'opened_by', '[]'::jsonb
      );
    elsif (extract(doy from v_day)::int % 4) = 1 then
      v_mem := public.pick_daily_surprise_memory(v_day, coalesce(v_tz, 'UTC'));
      if v_mem is not null then
        v_kind := 'memory';
        v_content := v_mem || jsonb_build_object('opened_by', '[]'::jsonb);
      end if;
    end if;

    if v_content is null then
      select * into v_pool
        from public.surprise_pool
       order by times_used asc, last_used_day asc nulls first, random()
       limit 1
       for update;

      if found then
        update public.surprise_pool
           set times_used = times_used + 1,
               last_used_day = v_day
         where id = v_pool.id;
        v_kind := v_pool.kind;
        v_content := jsonb_build_object(
          'title', case
            when v_pool.kind = 'challenge' then v_pet_name || '''s tiny dare for you two'
            when v_pool.kind = 'fact' then 'A true little fact from ' || v_pet_name
            else 'A little note from ' || v_pet_name
          end,
          'body', replace(replace(v_pool.body, '{name}', coalesce(v_other_name, 'your love')), '{pet}', coalesce(v_pet_name, 'Biscuit')),
          'emoji', case when v_pool.kind = 'challenge' then '💌' when v_pool.kind = 'fact' then '✨' else '🐾' end,
          'opened_by', '[]'::jsonb
        );
      else
        v_kind := 'compliment';
        v_content := jsonb_build_object(
          'title', 'A pawprint note from ' || v_pet_name,
          'body', 'You are loved, today and always.',
          'emoji', '🐾',
          'opened_by', '[]'::jsonb
        );
      end if;
    end if;

    insert into public.daily_surprises (day, kind, content)
    values (v_day, v_kind, v_content)
    on conflict (day) do nothing;
  end if;

  select * into v_row from public.daily_surprises where day = v_day for update;

  if jsonb_typeof(v_row.content->'opened_by') = 'array' then
    v_opened := v_row.content->'opened_by';
  else
    v_opened := '[]'::jsonb;
  end if;

  v_already_opened := v_opened ? v_me::text;
  if not v_already_opened then
    v_opened := v_opened || to_jsonb(v_me::text);
    update public.daily_surprises
       set content = jsonb_set(coalesce(content, '{}'::jsonb), '{opened_by}', v_opened, true)
     where id = v_row.id
     returning * into v_row;

    perform public.award_stars_capped(v_me, 5, 'daily_surprise', 'daily_surprises', v_row.id, 1);
    perform public.emit_event(
      'surprise_opened',
      v_me,
      jsonb_build_object('surprise_id', v_row.id, 'day', v_row.day, 'kind', v_row.kind)
    );
  end if;

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 6. 100 Reasons I Love You (N-07)
-- ---------------------------------------------------------------------------
create table if not exists public.love_reasons (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id uuid not null default auth.uid() references auth.users on delete cascade,
  for_id uuid not null references auth.users on delete cascade,
  number int not null check (number between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 200),
  revealed_on date,
  unique (from_id, number)
);

alter table public.love_reasons enable row level security;

-- Reader only sees reasons already revealed to them.
drop policy if exists "read love_reasons" on public.love_reasons;
create policy "read love_reasons" on public.love_reasons for select to authenticated
  using (
    public.is_member()
    and (from_id = auth.uid() or (for_id = auth.uid() and revealed_on is not null))
  );

drop policy if exists "insert love_reasons" on public.love_reasons;
create policy "insert love_reasons" on public.love_reasons for insert to authenticated
  with check (public.is_member() and from_id = auth.uid() and for_id <> auth.uid());

drop policy if exists "update own unrevealed love_reasons" on public.love_reasons;
create policy "update own unrevealed love_reasons" on public.love_reasons for update to authenticated
  using (public.is_member() and from_id = auth.uid() and revealed_on is null)
  with check (public.is_member() and from_id = auth.uid() and revealed_on is null);

drop policy if exists "delete own unrevealed love_reasons" on public.love_reasons;
create policy "delete own unrevealed love_reasons" on public.love_reasons for delete to authenticated
  using (public.is_member() and from_id = auth.uid() and revealed_on is null);

grant select, insert, update, delete on public.love_reasons to authenticated;

create or replace function public.reveal_todays_love_reason(p_day date default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_day date;
  v_row public.love_reasons%rowtype;
  v_total_written int := 0;
  v_total_revealed int := 0;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = v_me;
  v_day := coalesce(p_day, (now() at time zone coalesce(v_tz, 'UTC'))::date);
  if abs(v_day - (now() at time zone coalesce(v_tz, 'UTC'))::date) > 1 then
    raise exception 'That day is out of range.';
  end if;

  select * into v_row
    from public.love_reasons lr
   where lr.for_id = v_me and lr.revealed_on = v_day
   limit 1;

  if not found then
    select * into v_row
      from public.love_reasons lr
     where lr.for_id = v_me and lr.revealed_on is null
     order by lr.number asc
     limit 1
     for update;

    if found then
      update public.love_reasons
         set revealed_on = v_day
       where id = v_row.id
       returning * into v_row;
    end if;
  end if;

  select count(*)::int, count(*) filter (where revealed_on is not null)::int
    into v_total_written, v_total_revealed
    from public.love_reasons
   where for_id = v_me;

  return jsonb_build_object(
    'today', case when v_row.id is not null then to_jsonb(v_row) else null end,
    'total_written', v_total_written,
    'total_revealed', v_total_revealed,
    'complete_100', v_total_revealed >= 100
  );
end $$;

-- ---------------------------------------------------------------------------
-- 7. Update memories+voice storage policies (preserves ALL 0042 folders + 'surprises')
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in (
        'capsules', 'letters', 'notes', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises'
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
             where n.photo_path = name and not n.is_draft and n.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'timeline'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.timeline_events te
             where te.photo_path = name and te.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'corkboard'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (
            select 1 from public.corkboard_items ci
             where ci.photo_path = name and ci.deleted_at is null
          )
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'bucket'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.bucket_places bp where bp.photo_path = name)
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'adventures'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.adventure_ideas ai where ai.photo_path = name)
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'avatars'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.profiles pr where pr.avatar = name)
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'strips'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.photo_strips ps where ps.photo_path = name and ps.yes_a and ps.yes_b)
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'surprises'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.planted_surprises ps where ps.photo_path = name or ps.voice_path = name)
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
            'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises'
          )
          or (storage.foldername(name))[2] = auth.uid()::text
        )
      )
      or (
        bucket_id = 'voice'
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or (
            coalesce((storage.foldername(name))[1], '') in ('capsules', 'surprises')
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
            coalesce((storage.foldername(name))[1], '') in ('capsules', 'surprises')
            and (storage.foldername(name))[2] = auth.uid()::text
          )
        )
      )
      or (
        bucket_id = 'memories'
        and coalesce((storage.foldername(name))[1], '') in (
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises'
        )
        and (storage.foldername(name))[2] = auth.uid()::text
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'strips'
        and public.is_member()
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'adventures'
        and public.is_member()
        and not exists (select 1 from public.adventure_ideas ai where ai.photo_path = name)
      )
      or (
        bucket_id = 'memories'
        and (storage.foldername(name))[1] = 'bucket'
        and public.is_member()
        and not exists (select 1 from public.bucket_places bp where bp.photo_path = name)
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
-- 8. Realtime publication + privileges
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['date_plans', 'trivia_rounds', 'wishlist_claims', 'planted_surprises', 'love_reasons'] loop
      if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

revoke execute on function
  public.date_plans_guard(),
  public.goals_guard(),
  public.wishlist_items_guard(),
  public.wishlist_items_delete_guard(),
  public.wishlist_claims_guard(),
  public.selfie_after_change()
from public, anon, authenticated;

revoke execute on function
  public.water_goal(uuid, uuid),
  public.unwater_goal(uuid),
  public.has_hidden_surprise_today(date),
  public.find_planted_surprise(text, date),
  public.open_daily_surprise(date),
  public.reveal_todays_love_reason(date)
from public, anon;

grant execute on function
  public.water_goal(uuid, uuid),
  public.unwater_goal(uuid),
  public.has_hidden_surprise_today(date),
  public.find_planted_surprise(text, date),
  public.open_daily_surprise(date),
  public.reveal_todays_love_reason(date)
to authenticated;

notify pgrst, 'reload schema';
commit;
