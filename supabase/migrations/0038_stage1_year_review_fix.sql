-- =============================================================================
-- 0038: Stage 1 — Fix Year in Review save & refresh (C-01)
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0037.
--
-- Changes:
--   1. timeline_events_guard() accepts transaction-local flag
--      `olc.year_review_update = '1'` so save_year_in_review_to_timeline can
--      refresh an existing year's recap row past the normal edit window.
--   2. save_year_in_review_to_timeline(p_year) refuses an unfinished current
--      year unless today is 31 December in the caller's timezone. If a row for
--      that year already exists, updates its description & event_date with
--      fresh numbers and returns it (always 1 row per year).
-- =============================================================================
begin;

create or replace function public.timeline_events_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.deleted_at := null;
    if new.photo_path is not null and new.photo_path not like 'timeline/' || new.created_by::text || '/%' then
      raise exception 'A timeline photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  -- Internal trusted refresh from save_year_in_review_to_timeline()
  if current_setting('olc.year_review_update', true) = '1'
     and current_user <> 'authenticated' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;

    -- Content edits allowed ONLY by the creator within 24 hours of adding.
    if new.title is distinct from old.title
       or new.event_date is distinct from old.event_date
       or new.emoji is distinct from old.emoji
       or new.description is distinct from old.description
       or new.photo_path is distinct from old.photo_path then
      if old.created_by is distinct from auth.uid() then
        raise exception 'Only the person who added this milestone can edit it.';
      end if;
      if old.deleted_at is not null then
        raise exception 'Deleted milestones cannot be edited.';
      end if;
      if now() > old.created_at + interval '24 hours' then
        raise exception 'Timeline milestones can only be edited within 24 hours of adding.';
      end if;
      if new.photo_path is distinct from old.photo_path
         and new.photo_path is not null
         and new.photo_path not like 'timeline/' || auth.uid()::text || '/%' then
        raise exception 'A timeline photo must be uploaded to your own folder.';
      end if;
    end if;

    if new.deleted_at is distinct from old.deleted_at then
      if old.created_by is distinct from auth.uid() then
        raise exception 'Only the person who added this milestone can remove it.';
      end if;
      if old.deleted_at is null and new.deleted_at is not null then
        if now() > old.created_at + interval '48 hours' then
          raise exception 'Timeline milestones can only be deleted within 2 days of adding.';
        end if;
        new.deleted_at := now();
      elsif old.deleted_at is not null and new.deleted_at is null then
        if now() > old.deleted_at + interval '24 hours' then
          raise exception 'That deleted milestone has expired.';
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.save_year_in_review_to_timeline(
  p_year int default null
) returns public.timeline_events
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_local_today date;
  v_current_year int;
  v_year int;
  v_title text;
  v_existing public.timeline_events%rowtype;
  v_recap jsonb;
  v_event_date date;
  v_desc text;
  v_result public.timeline_events%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_local_today := (now() at time zone v_tz)::date;
  v_current_year := extract(year from v_local_today)::int;
  v_year := coalesce(p_year, v_current_year);

  if v_year < 2000 or v_year > 2100 then
    raise exception 'Year must be between 2000 and 2100.';
  end if;

  if v_year > v_current_year then
    raise exception 'We cannot save a year that has not started yet.';
  end if;

  if v_year = v_current_year
     and not (extract(month from v_local_today) = 12 and extract(day from v_local_today) = 31) then
    raise exception 'We can tuck this year away on 31 December once every memory is in.';
  end if;

  v_title := 'Our ' || v_year::text || ' in Review';
  perform pg_advisory_xact_lock(hashtext('our-little-home:year-review:' || v_year::text));

  v_recap := public.year_in_review(v_year);
  v_event_date := least(make_date(v_year, 12, 31), v_local_today);
  v_desc := format(
    '%s sweet notes, %s feelings sent, %s days we both smiled, best streak %sd, and %s stars gathered together in %s 💗',
    coalesce((v_recap->>'sweet_notes_count')::int, 0),
    coalesce((v_recap->>'feelings_count')::int, 0),
    coalesce((v_recap->>'selfie_days')::int, 0),
    coalesce((v_recap->>'best_streak')::int, 0),
    coalesce((v_recap->>'stars_earned')::bigint, 0),
    v_year
  );

  select * into v_existing
    from public.timeline_events
   where title = v_title
     and deleted_at is null
   order by created_at asc
   limit 1;

  if found then
    perform set_config('olc.year_review_update', '1', true);
    update public.timeline_events
       set description = v_desc,
           event_date = v_event_date
     where id = v_existing.id
     returning * into v_result;
    perform set_config('olc.year_review_update', '0', true);
    return v_result;
  end if;

  insert into public.timeline_events (created_by, title, event_date, description)
    values (v_me, v_title, v_event_date, v_desc)
    returning * into v_result;

  return v_result;
end $$;

revoke execute on function public.timeline_events_guard() from public, anon, authenticated;
revoke execute on function public.save_year_in_review_to_timeline(int) from public, anon;
grant execute on function public.save_year_in_review_to_timeline(int) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
