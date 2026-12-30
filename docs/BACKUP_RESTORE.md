# Restoring a Backup of Our Little Home

This guide walks through restoring a full backup ZIP (`our-little-home-backup-YYYY-MM-DD.zip`) into a brand-new, empty Supabase project.

## 1. Create a fresh database schema
1. Open the new Supabase project's **SQL Editor**.
2. Run every migration file in `supabase/migrations/` in exact numeric order from `0001_init.sql` through `0044_stage8_stage9_world_vows_doodles_search.sql`.
3. Create your two login accounts in **Authentication → Users**.
4. Run `select public.setup_two_profiles();` in the SQL Editor.

## 2. Import table data
Unzip the backup archive. Inside `data/`, you will find one `.json` file per table plus `manifest.json` with exact row counts.

Import tables in dependency order (using **Table Editor → Import**, or a service-role restore script):
1. `profiles` and `app_settings`
2. Core content: `notes`, `gratitude_items`, `questions`, `daily_question_assignments`, `question_answers`, `weekly_reviews`, `moods`, `comfort_items`, `special_dates`, `playlist_items`, `custom_feelings`
3. Reach Out & Memories: `feelings`, `promises`, `letters`, `voice_notes`, `capsules`, `timeline_events`, `corkboard_items`, `photo_strips`, `reactions`
4. Play & Adventures: `quiz_questions`, `quiz_answers`, `this_or_that_pairs`, `this_or_that_choices`, `goals`, `bucket_places`, `adventure_ideas`, `date_plans`, `trivia_rounds`, `wishlist_items`, `wishlist_claims`
5. World & Surprises: `pet_state`, `room_unlocks`, `badges_earned`, `star_ledger`, `events_feed`, `daily_surprises`, `planted_surprises`, `love_reasons`, `goodnight_tucks`, `little_vows`, `doodles`

Note: `push_subscriptions` is intentionally excluded (device-specific keys). Each phone simply taps **Turn on phone alerts** again after signing in.

## 3. Upload saved media
Upload files back to the exact same private Storage buckets using their preserved paths:
- `media/memories/*` → `memories` bucket
- `media/voice/*` → `voice` bucket
- `media/selfies/*` → `selfies` bucket (only selfies not yet expired)

## 4. Verify counts & privacy
Compare the imported row counts against `manifest.json`. Then run `supabase/tests/rls_test.sql` (or open the app with both accounts) to verify private drafts, sealed letters, locked capsules, unrevealed wishes, and hidden surprises remain protected.
