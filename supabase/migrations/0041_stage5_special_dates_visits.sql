-- =============================================================================
-- 0041: Stage 5 — Special Dates, Visits & Milestones (N-01, N-02, S-07, R-06)
-- Safe to run twice, single atomic transaction, preserves all existing data.
-- Does NOT touch migrations 0001-0040.
-- =============================================================================
begin;

-- 1. app_settings: optional together_since (for real anniversary day count) & hidden_builtin_dates
alter table public.app_settings
  add column if not exists together_since date,
  add column if not exists hidden_builtin_dates text[] not null default '{}';

-- 2. public.special_dates
create table if not exists public.special_dates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  day date not null,
  end_day date,
  place text check (place is null or char_length(btrim(place)) <= 120),
  kind text not null default 'other' check (
    kind in ('birthday', 'anniversary', 'first', 'visit', 'holiday', 'other')
  ),
  about_id uuid references public.profiles(id) on delete set null,
  repeats boolean not null default true,
  emoji text not null default '💗' check (char_length(btrim(emoji)) between 1 and 8),
  note text check (note is null or char_length(btrim(note)) <= 280),
  remind_days int[] not null default '{7,1,0}',
  reminded jsonb not null default '{}'::jsonb,
  hidden boolean not null default false,
  constraint special_dates_end_after_start check (end_day is null or end_day >= day)
);

create index if not exists special_dates_day_idx on public.special_dates (day asc);

create or replace function public.special_dates_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  new.title := btrim(coalesce(new.title, ''));
  new.place := nullif(btrim(coalesce(new.place, '')), '');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.emoji := coalesce(nullif(btrim(coalesce(new.emoji, '')), ''), '💗');
  if char_length(new.title) < 1 or char_length(new.title) > 80 then
    raise exception 'Please give this special date a title between 1 and 80 characters.';
  end if;
  if new.end_day is not null and new.end_day < new.day then
    raise exception 'End date cannot be before start date.';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null then
      new.reminded := '{}'::jsonb;
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if auth.uid() is not null then
      new.reminded := old.reminded;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists special_dates_guard on public.special_dates;
create trigger special_dates_guard before insert or update on public.special_dates
  for each row execute function public.special_dates_guard();

alter table public.special_dates enable row level security;

drop policy if exists "special_dates: members read" on public.special_dates;
create policy "special_dates: members read" on public.special_dates
  for select to authenticated using (public.is_member());

drop policy if exists "special_dates: members insert own" on public.special_dates;
create policy "special_dates: members insert own" on public.special_dates
  for insert to authenticated with check (public.is_member() and created_by = auth.uid());

drop policy if exists "special_dates: members update" on public.special_dates;
create policy "special_dates: members update" on public.special_dates
  for update to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "special_dates: creator delete" on public.special_dates;
create policy "special_dates: creator delete" on public.special_dates
  for delete to authenticated using (public.is_member() and created_by = auth.uid());

revoke all on table public.special_dates from public, anon;
grant select, insert, update, delete on table public.special_dates to authenticated;

alter table public.special_dates replica identity full;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'special_dates'
     ) then
    execute 'alter publication supabase_realtime add table public.special_dates';
  end if;
end $$;

revoke execute on function public.special_dates_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
