-- Run this ONCE in Supabase SQL Editor (after deploying cleanup-selfies and notify-due).
-- Replace the three values in CAPITALS first:
--   YOUR_PROJECT_URL   e.g. https://abcdefghijkl.supabase.co
--   YOUR_ANON_KEY      the "anon public" key (Project Settings > API)
--   YOUR_CLEANUP_WORD  the same secret word you set as CLEANUP_SECRET for the functions

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. Hourly selfie expiry + orphan storage sweep (selfies, notes, voice, capsules, letters, timeline, corkboard, bucket, adventures)
select cron.schedule(
  'cleanup-selfies-hourly',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'YOUR_PROJECT_URL/functions/v1/cleanup-selfies',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer YOUR_ANON_KEY',
      'x-cleanup-secret', 'YOUR_CLEANUP_WORD'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- 2. Every-5-minute due-time notifier for delayed letters and time capsules
select cron.schedule(
  'notify-due-every-5m',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'YOUR_PROJECT_URL/functions/v1/notify-due',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer YOUR_ANON_KEY',
      'x-cleanup-secret', 'YOUR_CLEANUP_WORD'
    ),
    body := '{}'::jsonb
  );
  $$
);
