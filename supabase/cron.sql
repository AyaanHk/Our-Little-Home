-- Run this ONCE (after 0001_init.sql and after deploying the cleanup-selfies function).
-- It wakes the cleanup function every hour. Replace the three values in CAPITALS first.
--   YOUR_PROJECT_URL   e.g. https://abcdefghijkl.supabase.co
--   YOUR_ANON_KEY      the "anon public" key (Project Settings > API)
--   YOUR_CLEANUP_WORD  the same secret word you set as CLEANUP_SECRET for the function

create extension if not exists pg_cron;
create extension if not exists pg_net;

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
