-- =============================================================================
-- 0044_stage8_stage9_world_vows_doodles_search.sql
-- Stage 8 & Stage 9 schema:
--   1. pet_state: best_treat_score, best_treat_by, pet_diary, second_species,
--      last_fed_by, last_petted_by + safe RPCs (S-19, R-02)
--   2. room_unlocks: slot for movable placement (S-20)
--   3. profiles: last_exported_at (S-41), streak_reminder_notified_day (S-18),
--      little_me (R-01), nickname_history (R-13), match_partner_theme &
--      text_scale (N-11), 5 seasonal accent themes in check & guard (N-11),
--      app_settings.shared_theme (N-11)
--   4. capsules.hint + upcoming_capsules() returning hint (S-29)
--   5. goodnight_tucks table + voice/tucks storage policy (R-07)
--   6. little_vows table (max 20, dual-signed) (R-12)
--   7. doodles table + memories/doodles storage policy (N-09)
--   8. search_home(p_query) SECURITY INVOKER RPC (N-13)
--   9. storage_usage_summary() RPC (T-07)
--  10. Realtime publication + privileges
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. pet_state extensions (S-19, R-02)
-- ---------------------------------------------------------------------------
alter table public.pet_state
  add column if not exists best_treat_score int not null default 0,
  add column if not exists best_treat_by uuid references auth.users on delete set null,
  add column if not exists pet_diary jsonb not null default '[]'::jsonb,
  add column if not exists second_species text,
  add column if not exists last_fed_by uuid references auth.users on delete set null,
  add column if not exists last_petted_by uuid references auth.users on delete set null;

alter table public.pet_state
  drop constraint if exists pet_state_second_species_valid,
  add constraint pet_state_second_species_valid
    check (second_species is null or second_species in ('pup', 'puppy', 'cat', 'bunny'));

create or replace function public.record_pet_treat_score(p_score int) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_best int := 0;
  v_by uuid;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_score is null or p_score < 0 or p_score > 9999 then
    raise exception 'Score out of range.';
  end if;
  select best_treat_score, best_treat_by into v_best, v_by from public.pet_state limit 1;
  if p_score > coalesce(v_best, 0) then
    update public.pet_state
       set best_treat_score = p_score,
           best_treat_by = v_me
     where id is not null
    returning best_treat_score, best_treat_by into v_best, v_by;
  end if;
  return jsonb_build_object('best_treat_score', coalesce(v_best, 0), 'best_treat_by', v_by);
end $$;

create or replace function public.append_pet_diary(p_line text, p_day date default null) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_clean text := btrim(coalesce(p_line, ''));
  v_tz text := 'UTC';
  v_day text;
  v_diary jsonb;
  v_entry jsonb;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  if char_length(v_clean) < 1 or char_length(v_clean) > 160 then
    raise exception 'Diary entry must be 1 to 160 characters.';
  end if;
  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = v_me;
  v_day := coalesce(p_day::text, (now() at time zone coalesce(v_tz, 'UTC'))::date::text);
  v_entry := jsonb_build_object('day', v_day, 'line', v_clean);

  select coalesce(pet_diary, '[]'::jsonb) into v_diary from public.pet_state limit 1;
  -- Replace existing entry for the same day if present, keep latest 30 entries
  select coalesce(jsonb_agg(elem), '[]'::jsonb) into v_diary
    from (
      select elem
        from jsonb_array_elements(coalesce(v_diary, '[]'::jsonb)) as elem
       where elem->>'day' <> v_day
      union all
      select v_entry
    ) s;
  -- Keep at most 30 sorted by day descending
  select coalesce(jsonb_agg(elem order by (elem->>'day') desc), '[]'::jsonb) into v_diary
    from (
      select elem
        from jsonb_array_elements(v_diary) as elem
       order by (elem->>'day') desc
       limit 30
    ) trimmed;

  update public.pet_state set pet_diary = v_diary where id is not null;
  return v_diary;
end $$;

create or replace function public.set_pet_second_species(p_species text) returns text
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  if p_species is not null and p_species not in ('pup', 'puppy', 'cat', 'bunny') then
    raise exception 'Unsupported pet friend.';
  end if;
  update public.pet_state set second_species = p_species where id is not null;
  return p_species;
end $$;

-- ---------------------------------------------------------------------------
-- 2. room_unlocks movable placement slot (S-20)
-- ---------------------------------------------------------------------------
alter table public.room_unlocks
  add column if not exists slot text;

drop policy if exists "update room_unlocks slot" on public.room_unlocks;
create policy "update room_unlocks slot" on public.room_unlocks for update to authenticated
  using (public.is_member())
  with check (public.is_member());

grant update (slot) on public.room_unlocks to authenticated;

-- ---------------------------------------------------------------------------
-- 3. profiles & app_settings extensions (S-18, S-41, N-11, R-01, R-13)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists last_exported_at timestamptz,
  add column if not exists streak_reminder_notified_day date,
  add column if not exists little_me jsonb,
  add column if not exists nickname_history jsonb not null default '[]'::jsonb,
  add column if not exists match_partner_theme boolean not null default false,
  add column if not exists text_scale text not null default 'normal';

alter table public.profiles
  drop constraint if exists profiles_text_scale_valid,
  add constraint profiles_text_scale_valid
    check (text_scale in ('normal', 'large', 'largest'));

alter table public.profiles
  drop constraint if exists profiles_accent_theme_valid,
  add constraint profiles_accent_theme_valid
    check (accent_theme in (
      'blush', 'berry_milk', 'lavender', 'mint', 'buttercup', 'cotton_candy', 'pet_paws', 'rose_gold',
      'new_year', 'valentines', 'spring_blossom', 'summer_dusk', 'cozy_winter'
    ));

create or replace function public.profiles_accent_theme_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if current_user = 'authenticated'
     and auth.uid() is not null
     and new.accent_theme is distinct from old.accent_theme
     and new.accent_theme not in (
       'blush', 'berry_milk',
       'new_year', 'valentines', 'spring_blossom', 'summer_dusk', 'cozy_winter'
     ) then
    if not exists (
      select 1 from public.room_unlocks
       where item_key = 'theme_' || new.accent_theme
    ) then
      raise exception 'That theme is still locked.';
    end if;
  end if;
  return new;
end $$;

grant update (last_exported_at, little_me, nickname_history, match_partner_theme, text_scale)
  on public.profiles to authenticated;

alter table public.app_settings
  add column if not exists shared_theme text;

alter table public.app_settings
  drop constraint if exists app_settings_shared_theme_valid,
  add constraint app_settings_shared_theme_valid
    check (shared_theme is null or shared_theme in (
      'blush', 'berry_milk', 'lavender', 'mint', 'buttercup', 'cotton_candy', 'pet_paws', 'rose_gold',
      'new_year', 'valentines', 'spring_blossom', 'summer_dusk', 'cozy_winter'
    ));

grant update (shared_theme) on public.app_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 4. capsules.hint + upcoming_capsules() (S-29)
-- ---------------------------------------------------------------------------
alter table public.capsules
  add column if not exists hint text;

alter table public.capsules
  drop constraint if exists capsules_hint_valid,
  add constraint capsules_hint_valid
    check (hint is null or char_length(btrim(hint)) <= 120);

drop function if exists public.upcoming_capsules();
create function public.upcoming_capsules()
  returns table (id uuid, author_id uuid, "to" text, unlock_at timestamptz, hint text)
  language sql stable security definer set search_path = public as
$$
  select c.id, c.author_id, c."to", c.unlock_at, c.hint
    from public.capsules c
   where public.is_member()
     and c.unlock_at > now()
     and (c."to" = 'both' or c."to" = public.my_role())
$$;

-- ---------------------------------------------------------------------------
-- 5. Goodnight Tuck-in ritual extensions (R-07 — extends 0035 goodnight_tucks)
-- ---------------------------------------------------------------------------
alter table public.goodnight_tucks
  add column if not exists blanket text not null default 'patchwork',
  add column if not exists note text,
  add column if not exists voice_path text,
  add column if not exists kissed boolean not null default true,
  add column if not exists seen_at timestamptz;

alter table public.goodnight_tucks
  drop constraint if exists goodnight_tucks_blanket_valid,
  add constraint goodnight_tucks_blanket_valid
    check (blanket in ('patchwork', 'starry', 'blush', 'cloud', 'plaid')),
  drop constraint if exists goodnight_tucks_note_valid,
  add constraint goodnight_tucks_note_valid
    check (note is null or char_length(btrim(note)) <= 280),
  drop constraint if exists goodnight_tucks_voice_path_valid,
  add constraint goodnight_tucks_voice_path_valid
    check (voice_path is null or voice_path like 'tucks/%');

drop policy if exists "update received goodnight_tucks" on public.goodnight_tucks;
create policy "update received goodnight_tucks" on public.goodnight_tucks for update to authenticated
  using (public.is_member() and to_id = auth.uid())
  with check (public.is_member() and to_id = auth.uid());

grant update (seen_at) on public.goodnight_tucks to authenticated;

create or replace function public.tuck_partner_in_ritual(
  p_night_day date default null,
  p_blanket text default 'patchwork',
  p_note text default null,
  p_voice_path text default null,
  p_kissed boolean default true
) returns public.goodnight_tucks
  language plpgsql security definer set search_path = public as
$$
declare
  v_row public.goodnight_tucks%rowtype;
  v_clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_blanket is null or p_blanket not in ('patchwork', 'starry', 'blush', 'cloud', 'plaid') then
    raise exception 'Unknown blanket style.';
  end if;
  if v_clean_note is not null and char_length(v_clean_note) > 280 then
    raise exception 'Note must be 280 characters or less.';
  end if;
  if p_voice_path is not null and p_voice_path not like 'tucks/%' then
    raise exception 'Invalid voice path.';
  end if;
  v_row := public.tuck_partner_in(p_night_day);
  update public.goodnight_tucks
     set blanket = p_blanket,
         note = v_clean_note,
         voice_path = p_voice_path,
         kissed = coalesce(p_kissed, true)
   where id = v_row.id
   returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Our Little Vows (R-12): max 20 rows, dual-signed
-- ---------------------------------------------------------------------------
create table if not exists public.little_vows (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 200),
  signed_a boolean not null default false,
  signed_b boolean not null default false,
  sort_order int not null default 0
);

alter table public.little_vows enable row level security;

create or replace function public.little_vows_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_role text;
  v_cnt int;
begin
  if tg_op = 'INSERT' then
    select count(*)::int into v_cnt from public.little_vows;
    if v_cnt >= 20 then
      raise exception 'You can keep up to 20 little vows.';
    end if;
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.body := btrim(coalesce(new.body, ''));
    if current_user = 'authenticated' and auth.uid() is not null then
      v_role := public.my_role();
      new.signed_a := (v_role = 'a');
      new.signed_b := (v_role = 'b');
    end if;
    return new;
  end if;

  if current_user = 'authenticated' and auth.uid() is not null then
    v_role := public.my_role();
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    -- Only allow signing your own side; editing body resets partner signature
    if new.body is distinct from old.body then
      new.body := btrim(coalesce(new.body, ''));
      new.signed_a := (v_role = 'a');
      new.signed_b := (v_role = 'b');
    else
      if v_role = 'a' then
        new.signed_b := old.signed_b;
      else
        new.signed_a := old.signed_a;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists little_vows_guard on public.little_vows;
create trigger little_vows_guard before insert or update on public.little_vows
  for each row execute function public.little_vows_guard();

drop policy if exists "read little_vows" on public.little_vows;
create policy "read little_vows" on public.little_vows for select to authenticated
  using (public.is_member());

drop policy if exists "insert little_vows" on public.little_vows;
create policy "insert little_vows" on public.little_vows for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

drop policy if exists "update little_vows" on public.little_vows;
create policy "update little_vows" on public.little_vows for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists "delete little_vows" on public.little_vows;
create policy "delete little_vows" on public.little_vows for delete to authenticated
  using (public.is_member() and created_by = auth.uid());

grant select, insert, update, delete on public.little_vows to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Draw Together doodles (N-09)
-- ---------------------------------------------------------------------------
create table if not exists public.doodles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  title text check (title is null or char_length(btrim(title)) <= 80),
  photo_path text not null check (photo_path like 'doodles/%'),
  pinned boolean not null default false
);

alter table public.doodles enable row level security;

drop policy if exists "read doodles" on public.doodles;
create policy "read doodles" on public.doodles for select to authenticated
  using (public.is_member());

drop policy if exists "insert doodles" on public.doodles;
create policy "insert doodles" on public.doodles for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

drop policy if exists "update doodles" on public.doodles;
create policy "update doodles" on public.doodles for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists "delete doodles" on public.doodles;
create policy "delete doodles" on public.doodles for delete to authenticated
  using (public.is_member() and created_by = auth.uid());

grant select, insert, update, delete on public.doodles to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Search Our Home (N-13) — SECURITY INVOKER so RLS strictly enforces privacy!
-- ---------------------------------------------------------------------------
create or replace function public.search_home(p_query text)
  returns table (
    kind text,
    id uuid,
    title text,
    snippet text,
    url text,
    created_at timestamptz
  )
  language sql stable security invoker set search_path = public as
$$
  with q as (
    select nullif(lower(btrim(coalesce(p_query, ''))), '') as term
  )
  select * from (
    -- Notes (only non-deleted, non-draft or own drafts via RLS)
    select 'note'::text as kind, n.id,
           case when n.kind = 'wish' then 'Little wish' else 'Sweet note' end as title,
           left(n.body, 110) as snippet,
           '/daily-notes/sweet-things-little-wishes'::text as url,
           n.created_at
      from public.notes n, q
     where q.term is not null
       and n.deleted_at is null
       and not n.is_draft
       and lower(n.body) like '%' || q.term || '%'
    union all
    -- Letters (RLS strictly hides sealed/future/open_when bodies until opened)
    select 'letter'::text, l.id,
           coalesce(nullif(l.open_when_label, ''), 'Love letter') as title,
           left(l.body, 110) as snippet,
           '/reach-out/mailbox'::text,
           l.created_at
      from public.letters l, q
     where q.term is not null
       and (l.opened_at is not null or l.from_id = auth.uid())
       and (lower(coalesce(l.open_when_label, '')) like '%' || q.term || '%'
            or lower(coalesce(l.body, '')) like '%' || q.term || '%')
    union all
    -- Question answers (RLS enforces hidden-until-both)
    select 'answer'::text, qa.id,
           coalesce(qu.text, 'Daily question') as title,
           left(qa.body, 110) as snippet,
           '/daily-notes/question-of-the-day'::text,
           qa.created_at
      from public.question_answers qa
      left join public.questions qu on qu.id = qa.question_id, q
     where q.term is not null
       and lower(qa.body) like '%' || q.term || '%'
    union all
    -- Bucket list places
    select 'place'::text, bp.id,
           bp.title as title,
           left(coalesce(bp.note, bp.status), 110) as snippet,
           '/adventures/bucket-list-map'::text,
           bp.created_at
      from public.bucket_places bp, q
     where q.term is not null
       and (lower(bp.title) like '%' || q.term || '%'
            or lower(coalesce(bp.note, '')) like '%' || q.term || '%')
    union all
    -- Playlist songs
    select 'song'::text, pi.id,
           pi.title as title,
           left(coalesce(pi.artist, pi.note, ''), 110) as snippet,
           '/our-little-world/our-playlist'::text,
           pi.created_at
      from public.playlist_items pi, q
     where q.term is not null
       and (lower(pi.title) like '%' || q.term || '%'
            or lower(coalesce(pi.artist, '')) like '%' || q.term || '%'
            or lower(coalesce(pi.note, '')) like '%' || q.term || '%')
    union all
    -- Timeline events
    select 'memory'::text, te.id,
           te.title as title,
           left(coalesce(te.description, te.event_date::text), 110) as snippet,
           '/memories/timeline-path'::text,
           te.created_at
      from public.timeline_events te, q
     where q.term is not null
       and te.deleted_at is null
       and (lower(te.title) like '%' || q.term || '%'
            or lower(coalesce(te.description, '')) like '%' || q.term || '%')
  ) hits
  order by hits.created_at desc
  limit 30
$$;

-- ---------------------------------------------------------------------------
-- 9. Storage usage summary RPC (T-07)
-- ---------------------------------------------------------------------------
create or replace function public.storage_usage_summary() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_bytes bigint := 0;
  v_files bigint := 0;
  v_quota bigint := 1073741824; -- 1 GB Supabase free tier default
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not a member';
  end if;
  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0),
         count(*)
    into v_bytes, v_files
    from storage.objects
   where bucket_id in ('memories', 'voice', 'selfies');

  return jsonb_build_object(
    'bytes_used', v_bytes,
    'file_count', v_files,
    'quota_bytes', v_quota,
    'percent', least(100, round((v_bytes::numeric / v_quota::numeric) * 100, 1))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 10. Storage policies preserving ALL 0043 folders + 'doodles' & 'tucks'
-- ---------------------------------------------------------------------------
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in (
        'capsules', 'letters', 'notes', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises', 'doodles', 'tucks'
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
      or (
        coalesce((storage.foldername(name))[1], '') = 'doodles'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.doodles d where d.photo_path = name)
        )
      )
      or (
        coalesce((storage.foldername(name))[1], '') = 'tucks'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or exists (select 1 from public.goodnight_tucks gt where gt.voice_path = name)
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
            'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises', 'doodles'
          )
          or (storage.foldername(name))[2] = auth.uid()::text
        )
      )
      or (
        bucket_id = 'voice'
        and (
          (storage.foldername(name))[1] = auth.uid()::text
          or (
            coalesce((storage.foldername(name))[1], '') in ('capsules', 'surprises', 'tucks')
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
            coalesce((storage.foldername(name))[1], '') in ('capsules', 'surprises', 'tucks')
            and (storage.foldername(name))[2] = auth.uid()::text
          )
        )
      )
      or (
        bucket_id = 'memories'
        and coalesce((storage.foldername(name))[1], '') in (
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips', 'surprises', 'doodles'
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
-- 11. Realtime publication + privileges
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['little_vows', 'doodles'] loop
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
  public.profiles_accent_theme_guard(),
  public.little_vows_guard()
from public, anon, authenticated;

revoke execute on function
  public.record_pet_treat_score(int),
  public.append_pet_diary(text, date),
  public.set_pet_second_species(text),
  public.tuck_partner_in_ritual(date, text, text, text, boolean),
  public.upcoming_capsules(),
  public.search_home(text),
  public.storage_usage_summary()
from public, anon;

grant execute on function
  public.record_pet_treat_score(int),
  public.append_pet_diary(text, date),
  public.set_pet_second_species(text),
  public.tuck_partner_in_ritual(date, text, text, text, boolean),
  public.upcoming_capsules(),
  public.search_home(text),
  public.storage_usage_summary()
to authenticated;

notify pgrst, 'reload schema';
commit;
