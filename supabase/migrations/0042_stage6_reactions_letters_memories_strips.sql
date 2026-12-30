-- =============================================================================
-- 0042: Stage 6 — Reactions, Favorites, Open-When & Romantic Letters, Promises
--       Lifecycle, Voice Waveforms/Delete Guard, Timeline Other Side,
--       Expanded On This Day, Selfies Post-Expiry Confirm, Photo Booth Strips
-- IDs: N-04, N-08, C-10, N-05, R-11, S-04, S-25, S-26, S-27, S-30, S-32,
--      S-16, S-17, R-05
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0041.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Reactions & Private Favorites Shelf (N-04, N-08, C-10)
-- ---------------------------------------------------------------------------
create table if not exists public.reactions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  target_table text not null check (target_table in (
    'notes', 'gratitude_items', 'question_answers', 'voice_notes',
    'timeline_events', 'corkboard_items', 'letters', 'capsules',
    'playlist_items', 'quiz_answers'
  )),
  target_id uuid not null,
  kind text check (kind is null or kind in ('heart', 'kiss', 'hug', 'laugh', 'tears', 'fire')),
  reply text check (reply is null or char_length(btrim(reply)) between 1 and 280),
  keep boolean not null default false,
  unique (user_id, target_table, target_id)
);

create index if not exists reactions_target_idx on public.reactions (target_table, target_id);
create index if not exists reactions_user_keep_idx on public.reactions (user_id, keep, updated_at desc) where keep = true;

alter table public.reactions enable row level security;

drop policy if exists "read reactions" on public.reactions;
create policy "read reactions" on public.reactions for select to authenticated
  using (
    public.is_member()
    and (user_id = auth.uid() or kind is not null or reply is not null)
  );

drop policy if exists "write own reactions" on public.reactions;
create policy "write own reactions" on public.reactions for insert to authenticated
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists "update own reactions" on public.reactions;
create policy "update own reactions" on public.reactions for update to authenticated
  using (public.is_member() and user_id = auth.uid())
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists "delete own reactions" on public.reactions;
create policy "delete own reactions" on public.reactions for delete to authenticated
  using (public.is_member() and user_id = auth.uid());

grant select, insert, update, delete on public.reactions to authenticated;

-- Security invoker guard: verifies target exists AND caller is allowed to see it.
-- Prevents probing sealed letters, locked capsules, drafts, or deleted items.
create or replace function public.reactions_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_ok boolean := false;
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.user_id := auth.uid();
    else
      new.user_id := old.user_id;
      new.target_table := old.target_table;
      new.target_id := old.target_id;
      new.created_at := old.created_at;
    end if;
  end if;

  if new.reply is not null then
    new.reply := nullif(btrim(new.reply), '');
  end if;
  new.updated_at := now();

  -- Verify target exists and is readable/opened by caller under invoker RLS
  if new.target_table = 'notes' then
    select exists(
      select 1 from public.notes n
       where n.id = new.target_id
         and n.is_draft = false
         and n.deleted_at is null
    ) into v_ok;
  elsif new.target_table = 'gratitude_items' then
    select exists(select 1 from public.gratitude_items g where g.id = new.target_id) into v_ok;
  elsif new.target_table = 'question_answers' then
    select exists(select 1 from public.question_answers qa where qa.id = new.target_id) into v_ok;
  elsif new.target_table = 'voice_notes' then
    select exists(select 1 from public.voice_notes vn where vn.id = new.target_id) into v_ok;
  elsif new.target_table = 'timeline_events' then
    select exists(
      select 1 from public.timeline_events te
       where te.id = new.target_id and te.deleted_at is null
    ) into v_ok;
  elsif new.target_table = 'corkboard_items' then
    select exists(
      select 1 from public.corkboard_items ci
       where ci.id = new.target_id and ci.deleted_at is null
    ) into v_ok;
  elsif new.target_table = 'letters' then
    select exists(
      select 1 from public.letters l
       where l.id = new.target_id
         and (
           l.from_id = auth.uid()
           or (l.to_id = auth.uid() and l.deliver_at <= now() and l.opened_at is not null)
         )
    ) into v_ok;
  elsif new.target_table = 'capsules' then
    select exists(
      select 1 from public.capsules c
       where c.id = new.target_id
         and c.unlock_at <= now()
         and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) is not null
    ) into v_ok;
  elsif new.target_table = 'playlist_items' then
    select exists(select 1 from public.playlist_items pi where pi.id = new.target_id) into v_ok;
  elsif new.target_table = 'quiz_answers' then
    select exists(select 1 from public.quiz_answers q where q.id = new.target_id) into v_ok;
  end if;

  if not v_ok then
    raise exception 'That memory is not open to react to yet.';
  end if;

  return new;
end $$;

drop trigger if exists reactions_guard on public.reactions;
create trigger reactions_guard before insert or update on public.reactions
  for each row execute function public.reactions_guard();

create or replace function public.upsert_reaction(
  p_target_table text,
  p_target_id uuid,
  p_kind text default null,
  p_reply text default null,
  p_keep boolean default null
) returns public.reactions
  language plpgsql security invoker set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_existing public.reactions%rowtype;
  v_kind text;
  v_reply text;
  v_keep boolean;
  v_result public.reactions%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_existing
    from public.reactions r
   where r.user_id = v_me
     and r.target_table = p_target_table
     and r.target_id = p_target_id;

  v_kind := case when p_kind is null then v_existing.kind when p_kind = '' then null else p_kind end;
  v_reply := case when p_reply is null then v_existing.reply else nullif(btrim(p_reply), '') end;
  v_keep := coalesce(p_keep, v_existing.keep, false);

  if v_kind is null and v_reply is null and not v_keep then
    if v_existing.id is not null then
      delete from public.reactions where id = v_existing.id;
    end if;
    return null;
  end if;

  insert into public.reactions (user_id, target_table, target_id, kind, reply, keep)
  values (v_me, p_target_table, p_target_id, v_kind, v_reply, v_keep)
  on conflict (user_id, target_table, target_id) do update
    set kind = excluded.kind,
        reply = excluded.reply,
        keep = excluded.keep,
        updated_at = now()
  returning * into v_result;

  return v_result;
end $$;

-- Delete-cascade trigger for reactions across all 10 target tables
create or replace function public.cleanup_reactions_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'DELETE' then
    delete from public.reactions
     where target_table = tg_table_name
       and target_id = old.id;
  elsif tg_op = 'UPDATE' then
    if new.deleted_at is not null and old.deleted_at is null then
      delete from public.reactions
       where target_table = tg_table_name
         and target_id = old.id;
    end if;
  end if;
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'notes', 'gratitude_items', 'question_answers', 'voice_notes',
    'timeline_events', 'corkboard_items', 'letters', 'capsules',
    'playlist_items', 'quiz_answers'
  ] loop
    execute format('drop trigger if exists reactions_cleanup_del on public.%I', t);
    execute format(
      'create trigger reactions_cleanup_del after delete on public.%I for each row execute function public.cleanup_reactions_trg()',
      t
    );
  end loop;

  foreach t in array array['notes', 'timeline_events', 'corkboard_items'] loop
    execute format('drop trigger if exists reactions_cleanup_soft on public.%I', t);
    execute format(
      'create trigger reactions_cleanup_soft after update of deleted_at on public.%I for each row execute function public.cleanup_reactions_trg()',
      t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Letters: Open When envelopes + Romantic Stationery (N-05, R-11, S-26)
-- ---------------------------------------------------------------------------
alter table public.letters
  add column if not exists open_when text,
  add column if not exists open_when_label text,
  add column if not exists wax_color text not null default 'rose',
  add column if not exists pressed_flower text,
  add column if not exists handwriting_font text not null default 'sans',
  add column if not exists lipstick_mark boolean not null default false;

alter table public.letters
  drop constraint if exists letters_stationery_valid,
  add constraint letters_stationery_valid
    check (stationery in ('cream', 'blush', 'lavender', 'butter', 'sky', 'mint', 'pet', 'pressed', 'starry', 'notebook', 'airmail')),
  drop constraint if exists letters_open_when_valid,
  add constraint letters_open_when_valid
    check (open_when is null or open_when in (
      'miss_me', 'sad', 'cant_sleep', 'bad_day', 'happy', 'angry_at_me', 'need_a_laugh', 'proud', 'custom'
    )),
  drop constraint if exists letters_open_when_label_len,
  add constraint letters_open_when_label_len
    check (open_when_label is null or char_length(btrim(open_when_label)) <= 60),
  drop constraint if exists letters_wax_color_valid,
  add constraint letters_wax_color_valid
    check (wax_color in ('rose', 'gold', 'plum', 'sage', 'midnight', 'cream')),
  drop constraint if exists letters_pressed_flower_valid,
  add constraint letters_pressed_flower_valid
    check (pressed_flower is null or pressed_flower in ('rose', 'daisy', 'lavender', 'tulip', 'sakura', 'fern')),
  drop constraint if exists letters_handwriting_font_valid,
  add constraint letters_handwriting_font_valid
    check (handwriting_font in ('sans', 'hand', 'serif'));

-- Sealed "Open when…" letters stay hidden from direct SELECT by the receiver until opened!
drop policy if exists "read letters" on public.letters;
create policy "read letters" on public.letters for select to authenticated
  using (
    from_id = auth.uid()
    or (
      to_id = auth.uid()
      and deliver_at <= now()
      and (open_when is null or opened_at is not null)
    )
  );

create or replace function public.open_when_letters_meta()
  returns table (
    id uuid,
    from_id uuid,
    to_id uuid,
    open_when text,
    open_when_label text,
    stationery text,
    wax_color text,
    seal_initial text,
    deliver_at timestamptz,
    created_at timestamptz
  )
  language sql stable security definer set search_path = public as
$$
  select l.id, l.from_id, l.to_id, l.open_when, l.open_when_label,
         l.stationery, l.wax_color, l.seal_initial, l.deliver_at, l.created_at
    from public.letters l
   where public.is_member()
     and l.to_id = auth.uid()
     and l.open_when is not null
     and l.opened_at is null
     and l.deliver_at <= now()
   order by l.created_at desc;
$$;

create or replace function public.letters_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.opened_at := null;
    if new.seal_initial is not null then
      new.seal_initial := nullif(btrim(new.seal_initial), '');
    end if;
    if new.open_when_label is not null then
      new.open_when_label := nullif(btrim(new.open_when_label), '');
    end if;
    if auth.uid() is not null then
      new.notified_at := null;
      if new.open_when is not null then
        new.deliver_at := coalesce(new.deliver_at, now());
      elsif new.deliver_at is null or new.deliver_at < now() - interval '5 minutes' then
        raise exception 'Delivery time cannot be in the past.';
      end if;
    end if;
    if new.photo_path is not null and new.photo_path not like 'letters/' || new.from_id::text || '/%' then
      raise exception 'A letter photo must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if current_setting('olc.open_letter', true) = '1'
     and current_user <> 'authenticated' then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.body := old.body;
    new.photo_path := old.photo_path;
    new.stationery := old.stationery;
    new.deliver_at := old.deliver_at;
    new.open_together := old.open_together;
    new.notified_at := old.notified_at;
    new.seal_initial := old.seal_initial;
    new.open_when := old.open_when;
    new.open_when_label := old.open_when_label;
    new.wax_color := old.wax_color;
    new.pressed_flower := old.pressed_flower;
    new.handwriting_font := old.handwriting_font;
    new.lipstick_mark := old.lipstick_mark;
    new.created_at := old.created_at;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.body := old.body;
    new.photo_path := old.photo_path;
    new.stationery := old.stationery;
    new.deliver_at := old.deliver_at;
    new.open_together := old.open_together;
    new.notified_at := old.notified_at;
    new.seal_initial := old.seal_initial;
    new.open_when := old.open_when;
    new.open_when_label := old.open_when_label;
    new.wax_color := old.wax_color;
    new.pressed_flower := old.pressed_flower;
    new.handwriting_font := old.handwriting_font;
    new.lipstick_mark := old.lipstick_mark;
    new.created_at := old.created_at;

    if old.deliver_at > now() then
      raise exception 'That letter has not arrived yet.';
    end if;
    if old.opened_at is not null and new.opened_at is null then
      raise exception 'An opened letter cannot be sealed again.';
    end if;
    if old.opened_at is not null then
      new.opened_at := old.opened_at;
    elsif new.opened_at is not null then
      new.opened_at := now();
    end if;
  end if;
  return new;
end $$;

create or replace function public.open_letter(p_letter_id uuid) returns public.letters
  language plpgsql security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_row public.letters%rowtype;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select * into v_row from public.letters where id = p_letter_id;
  if not found or v_row.to_id <> v_me then
    raise exception 'Letter not found.';
  end if;
  if v_row.deliver_at > now() then
    raise exception 'That letter has not arrived yet.';
  end if;
  if v_row.opened_at is not null then
    return v_row;
  end if;

  perform set_config('olc.open_letter', '1', true);
  begin
    update public.letters
       set opened_at = now()
     where id = p_letter_id
     returning * into v_row;
  exception when others then
    perform set_config('olc.open_letter', '0', true);
    raise;
  end;
  perform set_config('olc.open_letter', '0', true);

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Promises Lifecycle, Edit Window & Requests (S-04, S-25)
-- ---------------------------------------------------------------------------
alter table public.promises
  add column if not exists fulfilled_at timestamptz,
  add column if not exists reminded_at timestamptz,
  add column if not exists is_request boolean not null default false,
  add column if not exists fulfilled_timeline_id uuid references public.timeline_events(id) on delete set null;

-- Preserve old redeemed rows as already kept so nothing looks undone retroactively.
update public.promises
   set fulfilled_at = redeemed_at
 where redeemed_at is not null
   and fulfilled_at is null
   and is_request = false;

drop policy if exists "redeem promises" on public.promises;
drop policy if exists "update promises" on public.promises;
create policy "update promises" on public.promises for update to authenticated
  using (public.is_member() and (from_id = auth.uid() or to_id = auth.uid()))
  with check (public.is_member() and (from_id = auth.uid() or to_id = auth.uid()));

grant update (title, description, expires_at, redeemed_at, fulfilled_at, fulfilled_timeline_id)
  on public.promises to authenticated;

create or replace function public.promises_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.redeemed_at := null;
    new.fulfilled_at := null;
    new.reminded_at := null;
    new.fulfilled_timeline_id := null;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.is_request := old.is_request;
    new.reminded_at := old.reminded_at;
    new.created_at := old.created_at;

    -- Content edits allowed ONLY by the giver within 24 hours while unredeemed.
    if new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.expires_at is distinct from old.expires_at then
      if old.from_id <> auth.uid() then
        raise exception 'Only the person who gave this promise can edit it.';
      end if;
      if old.redeemed_at is not null then
        raise exception 'Redeemed promises cannot be edited.';
      end if;
      if now() > old.created_at + interval '24 hours' then
        raise exception 'Promises can only be edited within 24 hours.';
      end if;
    end if;

    -- Redeem (Asked for it): receiver only, once, not expired.
    if new.redeemed_at is distinct from old.redeemed_at then
      if old.to_id <> auth.uid() then
        raise exception 'Only the receiver can redeem this promise.';
      end if;
      if old.redeemed_at is not null then
        if new.redeemed_at is null then
          raise exception 'A redeemed promise cannot be un-redeemed.';
        end if;
        new.redeemed_at := old.redeemed_at;
      elsif new.redeemed_at is not null then
        if old.expires_at is not null and old.expires_at < now() then
          raise exception 'That promise has already expired.';
        end if;
        new.redeemed_at := now();
      end if;
    end if;

    -- Fulfilled (Promise kept): receiver only, only after redeemed_at (or on request accept), once.
    if new.fulfilled_at is distinct from old.fulfilled_at then
      if old.to_id <> auth.uid() then
        raise exception 'Only the receiver can mark this promise kept.';
      end if;
      if old.fulfilled_at is not null then
        if new.fulfilled_at is null then
          raise exception 'A kept promise cannot be undone.';
        end if;
        new.fulfilled_at := old.fulfilled_at;
      elsif new.fulfilled_at is not null then
        if new.redeemed_at is null then
          raise exception 'Ask for the promise first before marking it kept.';
        end if;
        new.fulfilled_at := now();
      end if;
    end if;

    if new.fulfilled_timeline_id is distinct from old.fulfilled_timeline_id then
      if old.to_id <> auth.uid() or new.fulfilled_at is null then
        new.fulfilled_timeline_id := old.fulfilled_timeline_id;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.promises_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_tz text;
  v_local_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today_count int;
begin
  if tg_op = 'INSERT' then
    if new.is_request then
      perform public.emit_event(
        'promise_requested',
        new.from_id,
        jsonb_build_object('title', new.title, 'promise_id', new.id)
      );
      return null;
    end if;

    perform public.emit_event(
      'promise_given',
      new.from_id,
      jsonb_build_object('title', new.title, 'promise_id', new.id)
    );

    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz from public.profiles where id = new.from_id;
    v_tz := coalesce(v_tz, 'UTC');
    v_local_day := (now() at time zone v_tz)::date;
    v_day_start := (v_local_day::timestamp at time zone v_tz);
    v_day_end := ((v_local_day + 1)::timestamp at time zone v_tz);

    select count(*) into v_today_count
      from public.star_ledger
     where user_id = new.from_id
       and reason = 'promise_given'
       and created_at >= v_day_start
       and created_at < v_day_end;

    if v_today_count < 3 then
      perform public.award_stars(new.from_id, 5, 'promise_given', 'promises', new.id);
    end if;
  elsif tg_op = 'UPDATE' then
    if old.redeemed_at is null and new.redeemed_at is not null and not new.is_request then
      perform public.emit_event(
        'promise_redeemed',
        new.to_id,
        jsonb_build_object('title', new.title, 'promise_id', new.id)
      );
    end if;
    if old.fulfilled_at is null and new.fulfilled_at is not null and not new.is_request then
      perform public.emit_event(
        'promise_fulfilled',
        new.to_id,
        jsonb_build_object('title', new.title, 'promise_id', new.id)
      );
    end if;
  end if;
  return null;
end $$;

create or replace function public.promises_cleanup_events_trg() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  delete from public.events_feed
   where type in ('promise_given', 'promise_redeemed', 'promise_requested', 'promise_fulfilled')
     and payload->>'promise_id' = old.id::text;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Voice Notes: Real Waveform Peaks + Protect Favorited Notes (S-27)
-- ---------------------------------------------------------------------------
alter table public.voice_notes
  add column if not exists peaks smallint[];

alter table public.voice_notes
  drop constraint if exists voice_notes_peaks_valid,
  add constraint voice_notes_peaks_valid
    check (peaks is null or (array_length(peaks, 1) between 1 and 64));

create or replace function public.voice_notes_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.storage_path is null or new.storage_path not like new.from_id::text || '/%' then
      raise exception 'A voice note must be uploaded to your own folder.';
    end if;
    if new.duration_s is null or new.duration_s < 1 or new.duration_s > 60 then
      raise exception 'Voice notes can be between 1 and 60 seconds.';
    end if;
    if auth.uid() is not null then
      new.listened_at := null;
      new.play_count := 0;
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.from_id := old.from_id;
    new.to_id := old.to_id;
    new.storage_path := old.storage_path;
    new.duration_s := old.duration_s;
    new.caption := old.caption;
    new.peaks := old.peaks;
    new.created_at := old.created_at;
    if coalesce(current_setting('olc.voice_play', true), '0') <> '1' then
      new.listened_at := old.listened_at;
      new.play_count := old.play_count;
    end if;
  end if;
  return new;
end $$;

create or replace function public.voice_notes_delete_guard() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null then
    if old.favorited = true then
      raise exception 'Your love is keeping this voice note.';
    end if;
    if exists (
      select 1 from public.reactions r
       where r.target_table = 'voice_notes'
         and r.target_id = old.id
         and r.keep = true
         and r.user_id <> auth.uid()
    ) then
      raise exception 'Your love is keeping this voice note.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists voice_notes_delete_guard on public.voice_notes;
create trigger voice_notes_delete_guard before delete on public.voice_notes
  for each row execute function public.voice_notes_delete_guard();

-- ---------------------------------------------------------------------------
-- 5. Timeline: 30-day Edit Window + Partner's "My side of it…" (S-30)
-- ---------------------------------------------------------------------------
alter table public.timeline_events
  add column if not exists other_side text;

alter table public.timeline_events
  drop constraint if exists timeline_events_other_side_len,
  add constraint timeline_events_other_side_len
    check (other_side is null or char_length(btrim(other_side)) <= 600);

create or replace function public.timeline_events_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.deleted_at := null;
    new.other_side := null;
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
    new.other_side := old.other_side;
    return new;
  end if;

  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;

    if new.other_side is not null then
      new.other_side := nullif(btrim(new.other_side), '');
    end if;

    -- Content edits allowed ONLY by the creator within 30 days of adding.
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
      if now() > old.created_at + interval '30 days' then
        raise exception 'Timeline milestones can only be edited within 30 days of adding.';
      end if;
      if new.photo_path is distinct from old.photo_path
         and new.photo_path is not null
         and new.photo_path not like 'timeline/' || auth.uid()::text || '/%' then
        raise exception 'A timeline photo must be uploaded to your own folder.';
      end if;
    end if;

    -- "My side of it…" can be written ONLY by the partner (non-creator), at any time while active.
    if new.other_side is distinct from old.other_side then
      if old.created_by = auth.uid() then
        raise exception 'Only your love can add their side of this memory.';
      end if;
      if old.deleted_at is not null then
        raise exception 'Deleted milestones cannot be edited.';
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

-- ---------------------------------------------------------------------------
-- 6. Expanded On This Day (S-32): adds jar, opened letters, visited places, voice notes
--    Strictly security invoker; never leaks sealed/private/draft/deleted items.
-- ---------------------------------------------------------------------------
create or replace function public.on_this_day_memories(
  p_day date default null,
  p_tz text default null
)
returns table (
  id text,
  kind text,
  note_kind text,
  memory_date date,
  author_id uuid,
  title text,
  body text,
  emoji text,
  photo_path text
)
  language plpgsql
  stable
  security invoker
  set search_path = public
as $$
declare
  v_tz text;
  v_day date;
  v_target_dom int;
begin
  if auth.uid() is not null and not public.is_member() then
    raise exception 'not a member';
  end if;

  if p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then
    v_tz := p_tz;
  elsif auth.uid() is not null then
    select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
      from public.profiles
     where profiles.id = auth.uid();
  end if;
  v_tz := coalesce(nullif(btrim(v_tz), ''), 'UTC');
  v_day := coalesce(p_day, (now() at time zone v_tz)::date);
  v_target_dom := extract(day from v_day)::int;

  return query
    select
      'note-' || n.id::text as id,
      'note'::text as kind,
      case when n.kind = 'wish' then 'wish' else 'sweet' end as note_kind,
      (n.created_at at time zone v_tz)::date as memory_date,
      n.author_id,
      case when n.kind = 'wish' then 'Little wish' else 'Sweet note' end as title,
      n.body,
      null::text as emoji,
      n.photo_path
    from public.notes n
    where n.is_draft = false
      and n.deleted_at is null
      and (n.created_at at time zone v_tz)::date < v_day
      and extract(day from (n.created_at at time zone v_tz)::date)::int = v_target_dom
  union all
    select
      'timeline-' || te.id::text as id,
      'timeline'::text as kind,
      null::text as note_kind,
      te.event_date as memory_date,
      te.created_by as author_id,
      te.title,
      te.description as body,
      te.emoji,
      te.photo_path
    from public.timeline_events te
    where te.deleted_at is null
      and te.event_date < v_day
      and extract(day from te.event_date)::int = v_target_dom
  union all
    select
      'jar-' || g.id::text as id,
      'jar'::text as kind,
      null::text as note_kind,
      (g.created_at at time zone v_tz)::date as memory_date,
      g.author_id,
      'Gratitude jar'::text as title,
      g.body,
      '🫙'::text as emoji,
      null::text as photo_path
    from public.gratitude_items g
    where (g.created_at at time zone v_tz)::date < v_day
      and extract(day from (g.created_at at time zone v_tz)::date)::int = v_target_dom
  union all
    select
      'letter-' || l.id::text as id,
      'letter'::text as kind,
      null::text as note_kind,
      (l.opened_at at time zone v_tz)::date as memory_date,
      l.from_id as author_id,
      'Opened love letter'::text as title,
      left(l.body, 220) as body,
      '💌'::text as emoji,
      l.photo_path
    from public.letters l
    where l.opened_at is not null
      and l.deliver_at <= now()
      and (l.opened_at at time zone v_tz)::date < v_day
      and extract(day from (l.opened_at at time zone v_tz)::date)::int = v_target_dom
  union all
    select
      'place-' || bp.id::text as id,
      'place'::text as kind,
      null::text as note_kind,
      bp.visited_on as memory_date,
      bp.created_by as author_id,
      bp.title,
      bp.note as body,
      '📍'::text as emoji,
      bp.photo_path
    from public.bucket_places bp
    where bp.status = 'visited'
      and bp.visited_on is not null
      and bp.visited_on < v_day
      and extract(day from bp.visited_on)::int = v_target_dom
  union all
    select
      'voice-' || vn.id::text as id,
      'voice'::text as kind,
      null::text as note_kind,
      (vn.created_at at time zone v_tz)::date as memory_date,
      vn.from_id as author_id,
      'Voice note'::text as title,
      coalesce(nullif(btrim(vn.caption), ''), vn.duration_s::text || 's voice note') as body,
      '🎙️'::text as emoji,
      null::text as photo_path
    from public.voice_notes vn
    where (vn.created_at at time zone v_tz)::date < v_day
      and extract(day from (vn.created_at at time zone v_tz)::date)::int = v_target_dom
  order by memory_date desc, id asc;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Recaps prefer favorited/reacted notes (N-08 / C-06)
-- ---------------------------------------------------------------------------
create or replace function public.first_month_recap() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_start date;
  v_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_hugs int := 0;
  v_top_mood text := null;
  v_fav_note jsonb := null;
  v_best_streak int := 0;
  v_days_showed_up int := 0;
  v_selfie_days int := 0;
  v_saved_id uuid := null;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select start_date into v_start from public.app_settings limit 1;
  if v_start is null then
    return null;
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  v_end := (v_start + interval '1 month')::date;
  v_from := (v_start::timestamp at time zone v_tz);
  v_to := (v_end::timestamp at time zone v_tz);

  select count(*)::int into v_hugs
    from public.feelings f
   where f.type <> 'care-package'
     and f.created_at >= v_from
     and f.created_at < v_to;

  select m.orb_color into v_top_mood
    from public.moods m
   where m.day >= v_start
     and m.day < v_end
     and m.orb_color is not null
     and char_length(btrim(m.orb_color)) > 0
   group by m.orb_color
   order by count(*) desc, m.orb_color asc
   limit 1;

  select jsonb_build_object(
    'id', n.id,
    'author_id', n.author_id,
    'body', n.body,
    'created_at', n.created_at
  ) into v_fav_note
    from public.notes n
   where n.kind = 'sweet'
     and n.is_draft = false
     and n.deleted_at is null
     and char_length(btrim(n.body)) > 0
     and n.created_at >= v_from
     and n.created_at < v_to
   order by
     (case
       when exists (
         select 1 from public.reactions r
          where r.target_table = 'notes' and r.target_id = n.id
            and r.user_id = v_me and r.keep = true
       ) then 2
       when exists (
         select 1 from public.reactions r
          where r.target_table = 'notes' and r.target_id = n.id
            and r.kind is not null
       ) then 1
       else 0
     end) desc,
     char_length(btrim(n.body)) desc, n.created_at asc, n.id asc
   limit 1;

  v_best_streak := public.show_up_streak_in_range(v_start, v_end - 1);

  select count(*)::int into v_selfie_days
    from (
      select s.day
        from public.selfies s
       where s.status = 'confirmed'
         and s.day >= v_start
         and s.day < v_end
       group by s.day
      having count(distinct s.author_id) >= 2
    ) both_days;

  with active_days as (
    select distinct d from (
      select s.day as d from public.selfies s where s.status = 'confirmed' and s.day >= v_start and s.day < v_end
      union
      select m.day as d from public.moods m where m.day >= v_start and m.day < v_end
      union
      select (n.created_at at time zone v_tz)::date as d
        from public.notes n
       where n.deleted_at is null and n.is_draft = false
         and n.created_at >= v_from and n.created_at < v_to
      union
      select (qa.created_at at time zone v_tz)::date as d
        from public.question_answers qa
       where qa.created_at >= v_from and qa.created_at < v_to
      union
      select (f.created_at at time zone v_tz)::date as d
        from public.feelings f
       where f.type <> 'care-package'
         and f.created_at >= v_from and f.created_at < v_to
    ) u
    where d >= v_start and d < v_end
  )
  select count(*)::int into v_days_showed_up from active_days;

  select te.id into v_saved_id
    from public.timeline_events te
   where te.deleted_at is null
     and te.title = 'Our First Month Together'
     and te.event_date = v_end
   order by te.created_at asc
   limit 1;

  return jsonb_build_object(
    'start_date', v_start,
    'recap_date', v_end,
    'hugs_count', v_hugs,
    'top_mood', v_top_mood,
    'favorite_note', v_fav_note,
    'best_streak', v_best_streak,
    'days_showed_up', v_days_showed_up,
    'selfie_days', v_selfie_days,
    'saved_timeline_id', v_saved_id
  );
end $$;

create or replace function public.year_in_review(
  p_year int default null
) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_me uuid := auth.uid();
  v_tz text := 'UTC';
  v_start date;
  v_current_year int;
  v_year int;
  v_start_year int;
  v_day_start date;
  v_day_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_sweet_notes int := 0;
  v_wishes_fulfilled int := 0;
  v_gratitude int := 0;
  v_feelings int := 0;
  v_top_feeling text := null;
  v_selfie_days int := 0;
  v_best_streak int := 0;
  v_days_showed_up int := 0;
  v_top_mood text := null;
  v_letters_opened int := 0;
  v_capsules_opened int := 0;
  v_voice_notes int := 0;
  v_timeline int := 0;
  v_corkboard int := 0;
  v_places_visited int := 0;
  v_adventures_done int := 0;
  v_goals_bloomed int := 0;
  v_stars_earned bigint := 0;
  v_badges_earned int := 0;
  v_playlist_songs int := 0;
  v_fav_note jsonb := null;
  v_saved_id uuid := null;
begin
  if v_me is null or not public.is_member() then
    raise exception 'not a member';
  end if;

  select coalesce(nullif(btrim(timezone), ''), 'UTC') into v_tz
    from public.profiles
   where id = v_me;
  v_tz := coalesce(v_tz, 'UTC');

  select start_date into v_start from public.app_settings limit 1;
  v_current_year := extract(year from (now() at time zone v_tz))::int;
  v_year := coalesce(p_year, v_current_year);
  if v_year < 2000 or v_year > 2100 then
    raise exception 'Year must be between 2000 and 2100.';
  end if;

  v_start_year := extract(year from coalesce(v_start, (now() at time zone v_tz)::date))::int;
  v_day_start := make_date(v_year, 1, 1);
  v_day_end := make_date(v_year + 1, 1, 1);
  v_from := (v_day_start::timestamp at time zone v_tz);
  v_to := (v_day_end::timestamp at time zone v_tz);

  select count(*)::int into v_sweet_notes
    from public.notes n
   where n.kind = 'sweet' and n.is_draft = false and n.deleted_at is null
     and n.created_at >= v_from and n.created_at < v_to;

  select count(*)::int into v_wishes_fulfilled
    from public.notes n
   where n.kind = 'wish' and n.status = 'resolved' and n.is_draft = false and n.deleted_at is null
     and coalesce(n.resolved_at, n.created_at) >= v_from and coalesce(n.resolved_at, n.created_at) < v_to;

  select count(*)::int into v_gratitude
    from public.gratitude_items g
   where g.created_at >= v_from and g.created_at < v_to;

  select count(*)::int into v_feelings
    from public.feelings f
   where f.type <> 'care-package' and f.created_at >= v_from and f.created_at < v_to;

  select f.type into v_top_feeling
    from public.feelings f
   where f.type <> 'care-package' and f.created_at >= v_from and f.created_at < v_to
   group by f.type order by count(*) desc, f.type asc limit 1;

  select count(*)::int into v_selfie_days
    from (
      select s.day from public.selfies s
       where s.status = 'confirmed' and s.day >= v_day_start and s.day < v_day_end
       group by s.day having count(distinct s.author_id) >= 2
    ) both_days;

  select m.orb_color into v_top_mood
    from public.moods m
   where m.day >= v_day_start and m.day < v_day_end
     and m.orb_color is not null and char_length(btrim(m.orb_color)) > 0
   group by m.orb_color order by count(*) desc, m.orb_color asc limit 1;

  v_best_streak := public.show_up_streak_in_range(v_day_start, v_day_end - 1);

  with active_days as (
    select distinct d from (
      select s.day as d from public.selfies s where s.status = 'confirmed' and s.day >= v_day_start and s.day < v_day_end
      union
      select m.day as d from public.moods m where m.day >= v_day_start and m.day < v_day_end
      union
      select (n.created_at at time zone v_tz)::date as d from public.notes n
       where n.is_draft = false and n.deleted_at is null and n.created_at >= v_from and n.created_at < v_to
      union
      select (qa.created_at at time zone v_tz)::date as d from public.question_answers qa
       where qa.created_at >= v_from and qa.created_at < v_to
      union
      select (f.created_at at time zone v_tz)::date as d from public.feelings f
       where f.type <> 'care-package' and f.created_at >= v_from and f.created_at < v_to
    ) u where d >= v_day_start and d < v_day_end
  )
  select count(*)::int into v_days_showed_up from active_days;

  select count(*)::int into v_letters_opened
    from public.letters l
   where l.opened_at is not null and l.opened_at >= v_from and l.opened_at < v_to;

  select count(*)::int into v_capsules_opened
    from public.capsules c
   where c.unlock_at <= now()
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) is not null
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) >= v_from
     and coalesce(c.opened_at, c.opened_a_at, c.opened_b_at) < v_to;

  select count(*)::int into v_voice_notes
    from public.voice_notes vn where vn.created_at >= v_from and vn.created_at < v_to;

  select count(*)::int into v_timeline
    from public.timeline_events te
   where te.deleted_at is null and te.event_date >= v_day_start and te.event_date < v_day_end;

  select count(*)::int into v_corkboard
    from public.corkboard_items ci
   where ci.deleted_at is null and ci.created_at >= v_from and ci.created_at < v_to;

  select count(*)::int into v_places_visited
    from public.bucket_places bp
   where bp.status = 'visited'
     and coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date) >= v_day_start
     and coalesce(bp.visited_on, (bp.created_at at time zone v_tz)::date) < v_day_end;

  select count(*)::int into v_adventures_done
    from public.adventure_ideas ai
   where ai.status = 'done'
     and coalesce(ai.done_on, (ai.created_at at time zone v_tz)::date) >= v_day_start
     and coalesce(ai.done_on, (ai.created_at at time zone v_tz)::date) < v_day_end;

  select count(*)::int into v_goals_bloomed
    from public.goals gl
   where gl.completed_at is not null and gl.completed_at >= v_from and gl.completed_at < v_to;

  select coalesce(sum(sl.amount), 0)::bigint into v_stars_earned
    from public.star_ledger sl where sl.created_at >= v_from and sl.created_at < v_to;

  select count(*)::int into v_badges_earned
    from public.badges_earned be where be.earned_at >= v_from and be.earned_at < v_to;

  select count(*)::int into v_playlist_songs
    from public.playlist_items pi where pi.created_at >= v_from and pi.created_at < v_to;

  select jsonb_build_object(
    'id', n.id,
    'author_id', n.author_id,
    'body', n.body,
    'created_at', n.created_at
  ) into v_fav_note
    from public.notes n
   where n.kind = 'sweet' and n.is_draft = false and n.deleted_at is null
     and char_length(btrim(n.body)) > 0
     and n.created_at >= v_from and n.created_at < v_to
   order by
     (case
       when exists (
         select 1 from public.reactions r
          where r.target_table = 'notes' and r.target_id = n.id
            and r.user_id = v_me and r.keep = true
       ) then 2
       when exists (
         select 1 from public.reactions r
          where r.target_table = 'notes' and r.target_id = n.id
            and r.kind is not null
       ) then 1
       else 0
     end) desc,
     char_length(btrim(n.body)) desc, n.created_at asc, n.id asc
   limit 1;

  select te.id into v_saved_id
    from public.timeline_events te
   where te.title = 'Our ' || v_year::text || ' in Review' and te.deleted_at is null
   order by te.created_at asc limit 1;

  return jsonb_build_object(
    'year', v_year,
    'current_year', v_current_year,
    'start_year', v_start_year,
    'sweet_notes_count', v_sweet_notes,
    'wishes_fulfilled_count', v_wishes_fulfilled,
    'gratitude_count', v_gratitude,
    'feelings_count', v_feelings,
    'top_feeling', v_top_feeling,
    'selfie_days', v_selfie_days,
    'best_streak', v_best_streak,
    'days_showed_up', v_days_showed_up,
    'top_mood', v_top_mood,
    'letters_opened', v_letters_opened,
    'capsules_opened', v_capsules_opened,
    'voice_notes_count', v_voice_notes,
    'timeline_count', v_timeline,
    'corkboard_count', v_corkboard,
    'places_visited', v_places_visited,
    'adventures_done', v_adventures_done,
    'goals_bloomed', v_goals_bloomed,
    'stars_earned', v_stars_earned,
    'badges_earned', v_badges_earned,
    'playlist_songs', v_playlist_songs,
    'favorite_note', v_fav_note,
    'saved_timeline_id', v_saved_id
  );
end $$;

-- ---------------------------------------------------------------------------
-- 8. Selfies 24h Post-Expiry Confirm + Photo Booth Strips (S-16, S-17, R-05)
-- ---------------------------------------------------------------------------
alter table public.selfies
  add column if not exists reminded_at timestamptz;

create or replace function public.selfie_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    if new.day is null or abs(new.day - (now() at time zone 'utc')::date) > 1 then
      raise exception 'That day is out of range.';
    end if;
    new.status := 'pending';
    new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;
    new.image_expires_at := now() + interval '24 hours';
    new.image_deleted_at := null;
    new.reminded_at := null;
    if new.storage_path is null or new.storage_path not like new.author_id::text || '/%' then
      raise exception 'A selfie must be uploaded to your own folder.';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    new.author_id := old.author_id; new.day := old.day; new.created_at := old.created_at;
    new.reminded_at := old.reminded_at;

    if old.author_id = auth.uid() and new.status = 'pending'
       and (old.status = 'retry'
            or (old.status = 'pending' and new.storage_path is distinct from old.storage_path)) then
      if new.storage_path is null or new.storage_path not like old.author_id::text || '/%' then
        raise exception 'A selfie must be uploaded to your own folder.';
      end if;
      new.image_expires_at := now() + interval '24 hours';
      new.image_deleted_at := null;
      new.reminded_at := null;
      new.confirmed_by := null; new.confirmed_at := null; new.reaction := null; new.comment := null;

    elsif old.status = 'pending' and new.status in ('confirmed', 'retry') then
      if old.author_id = auth.uid() then
        raise exception 'Only the other person can confirm this selfie.';
      end if;
      -- S-16: Allow confirming while photo exists OR within 24h after it floated away.
      if new.status = 'confirmed'
         and old.storage_path is null
         and (old.image_deleted_at is null or now() > old.image_deleted_at + interval '24 hours') then
        raise exception 'That photo has already floated away. Ask for a new one.';
      end if;
      new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := case when new.status = 'confirmed' then auth.uid() else null end;
      new.confirmed_at := case when new.status = 'confirmed' then now() else null end;

    else
      new.status := old.status; new.storage_path := old.storage_path; new.image_expires_at := old.image_expires_at;
      new.image_deleted_at := old.image_deleted_at; new.pose_prompt := old.pose_prompt;
      new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
      if old.author_id = auth.uid() then new.reaction := old.reaction; new.comment := old.comment; end if;
    end if;
  end if;
  return new;
end $$;

create table if not exists public.photo_strips (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  day date not null unique,
  photo_path text check (photo_path is null or (photo_path like 'strips/%' and char_length(photo_path) <= 200)),
  yes_a boolean not null default false,
  yes_b boolean not null default false,
  created_by uuid default auth.uid() references auth.users on delete set null
);

alter table public.photo_strips enable row level security;

drop policy if exists "read photo_strips" on public.photo_strips;
create policy "read photo_strips" on public.photo_strips for select to authenticated
  using (public.is_member());

drop policy if exists "insert photo_strips" on public.photo_strips;
create policy "insert photo_strips" on public.photo_strips for insert to authenticated
  with check (public.is_member());

drop policy if exists "update photo_strips" on public.photo_strips;
create policy "update photo_strips" on public.photo_strips for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists "delete photo_strips" on public.photo_strips;
create policy "delete photo_strips" on public.photo_strips for delete to authenticated
  using (public.is_member());

grant select, insert, update, delete on public.photo_strips to authenticated;

create or replace function public.photo_strips_guard() returns trigger
  language plpgsql set search_path = public as
$$
declare
  v_role text;
begin
  if auth.uid() is not null then
    v_role := public.my_role();
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      if v_role = 'a' then
        new.yes_b := false;
      elsif v_role = 'b' then
        new.yes_a := false;
      end if;
      if not (new.yes_a and new.yes_b) then
        new.photo_path := null;
      end if;
      return new;
    end if;

    new.day := old.day;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if v_role = 'a' then
      new.yes_b := old.yes_b;
    elsif v_role = 'b' then
      new.yes_a := old.yes_a;
    end if;
    if not (new.yes_a and new.yes_b) and new.photo_path is not null then
      raise exception 'Both of you need to say yes before saving a photo strip.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists photo_strips_guard on public.photo_strips;
create trigger photo_strips_guard before insert or update on public.photo_strips
  for each row execute function public.photo_strips_guard();

-- Update memories+voice storage policies (preserves ALL 0031 folders + adds 'strips')
drop policy if exists "memories+voice: open" on storage.objects;
create policy "memories+voice: open" on storage.objects for select to authenticated
  using (
    bucket_id in ('memories', 'voice')
    and public.is_member()
    and (
      coalesce((storage.foldername(name))[1], '') not in (
        'capsules', 'letters', 'notes', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips'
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
            'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips'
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
          'notes', 'letters', 'capsules', 'timeline', 'corkboard', 'bucket', 'adventures', 'avatars', 'strips'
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
-- 9. Realtime publication + privileges
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reactions'
    ) then
      alter publication supabase_realtime add table public.reactions;
    end if;
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'photo_strips'
    ) then
      alter publication supabase_realtime add table public.photo_strips;
    end if;
  end if;
end $$;

revoke execute on function
  public.reactions_guard(),
  public.cleanup_reactions_trg(),
  public.letters_guard(),
  public.promises_guard(),
  public.promises_events_trg(),
  public.promises_cleanup_events_trg(),
  public.voice_notes_guard(),
  public.voice_notes_delete_guard(),
  public.timeline_events_guard(),
  public.selfie_guard(),
  public.photo_strips_guard()
from public, anon, authenticated;

revoke execute on function
  public.upsert_reaction(text, uuid, text, text, boolean),
  public.open_when_letters_meta(),
  public.open_letter(uuid),
  public.on_this_day_memories(date, text),
  public.first_month_recap(),
  public.year_in_review(int)
from public, anon;

grant execute on function
  public.upsert_reaction(text, uuid, text, text, boolean),
  public.open_when_letters_meta(),
  public.open_letter(uuid),
  public.on_this_day_memories(date, text),
  public.first_month_recap(),
  public.year_in_review(int)
to authenticated;

notify pgrst, 'reload schema';
commit;
