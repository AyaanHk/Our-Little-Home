-- =============================================================================
-- 0021: Restrict On This Day count to published notes and timeline milestones
-- Run ONCE in Supabase SQL Editor -> New query -> Run (with RLS).
-- Safe & idempotent: keeps get_corner_snapshot() signature and all other keys
-- identical to 0017; removes selfies and question_answers from onThisDayCount.
-- =============================================================================
begin;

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
  v_target_dom int := extract(day from p_day)::int;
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
  v_total_feelings_count int := 0;
  v_surprise jsonb;
  v_unseen_feelings jsonb;
  v_recent_feelings jsonb;
  v_letters jsonb;
  v_promises jsonb;
  v_voice_notes jsonb;
  v_capsules jsonb;
  v_notes_count int;
  v_events jsonb;
  v_upcoming_letters jsonb;
  v_upcoming_capsules jsonb;
  v_on_this_day_count int := 0;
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

  select count(*)::int
    into v_total_feelings_count
    from public.feelings f
   where f.type <> 'care-package';

  select jsonb_build_object('content', ds.content)
    into v_surprise
    from public.daily_surprises ds
   where ds.day = p_day
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'type', f.type)), '[]'::jsonb)
    into v_unseen_feelings
    from public.feelings f
   where f.to_id = v_me
     and f.seen_at is null;

  select coalesce(jsonb_agg(to_jsonb(f_row) order by f_row.created_at desc), '[]'::jsonb)
    into v_recent_feelings
    from (
      select id, from_id, type, item, note, created_at, seen_at
        from public.feelings
       where to_id = v_me
       order by created_at desc
       limit 10
    ) f_row;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'from_id', l.from_id,
    'deliver_at', l.deliver_at,
    'open_together', l.open_together
  ) order by l.deliver_at desc), '[]'::jsonb)
    into v_letters
    from public.letters l
   where l.to_id = v_me
     and l.opened_at is null
     and l.deliver_at <= v_now;

  select coalesce(jsonb_agg(to_jsonb(pr) order by pr.created_at desc), '[]'::jsonb)
    into v_promises
    from (
      select id, from_id, title, created_at, expires_at
        from public.promises
       where to_id = v_me
         and redeemed_at is null
       order by created_at desc
       limit 20
    ) pr;

  select coalesce(jsonb_agg(to_jsonb(vn) order by vn.created_at desc), '[]'::jsonb)
    into v_voice_notes
    from (
      select id, from_id, duration_s, caption, created_at, listened_at, play_count
        from public.voice_notes
       where to_id = v_me
         and created_at >= v_since
       order by created_at desc
       limit 5
    ) vn;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'author_id', c.author_id,
    'title', c.title,
    'to', c."to",
    'unlock_at', c.unlock_at,
    'opened_at', c.opened_at
  )), '[]'::jsonb)
    into v_capsules
    from public.capsules c
   where c.unlock_at <= v_now;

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
       order by created_at desc
       limit 8
    ) ef;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ul.id,
    'from_id', ul.from_id,
    'deliver_at', ul.deliver_at
  )), '[]'::jsonb)
    into v_upcoming_letters
    from public.upcoming_letters() ul;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', uc.id,
    'author_id', uc.author_id,
    'unlock_at', uc.unlock_at
  )), '[]'::jsonb)
    into v_upcoming_capsules
    from public.upcoming_capsules() uc;

  -- On This Day counts ONLY published notes and timeline milestones (no daily selfies or daily questions).
  v_on_this_day_count :=
    (select count(*)::int
       from public.notes n
      where n.is_draft = false
        and n.deleted_at is null
        and (n.created_at at time zone v_tz)::date < p_day
        and extract(day from (n.created_at at time zone v_tz)::date)::int = v_target_dom)
    + (select count(*)::int
         from public.timeline_events te
        where te.deleted_at is null
          and te.event_date < p_day
          and extract(day from te.event_date)::int = v_target_dom);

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
    'totalFeelingsCount', v_total_feelings_count,
    'surprise', v_surprise,
    'unseenFeelings', v_unseen_feelings,
    'recentFeelings', v_recent_feelings,
    'letters', v_letters,
    'promises', v_promises,
    'voiceNotes', v_voice_notes,
    'capsules', v_capsules,
    'recentNotes', v_notes_count,
    'events', v_events,
    'upcomingLetters', v_upcoming_letters,
    'upcomingCapsules', v_upcoming_capsules,
    'onThisDayCount', v_on_this_day_count
  );
end $$;

revoke execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) from public, anon;
grant execute on function public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz) to authenticated, service_role;

grant all on all tables in schema public to service_role;

notify pgrst, 'reload schema';
commit;
