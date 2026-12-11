-- =============================================================================
-- RESET: deletes everything that 0001_init.sql created. Use this ONLY if you want to start the
-- database over and you have NOT saved anything real yet (no notes, no selfies, nothing you'd miss).
-- It keeps your two sign-in accounts. After running it, run 0001_init.sql again, then
--   select public.setup_two_profiles();
-- Once you are really using the site, NEVER run this file.
-- =============================================================================
begin;

-- Storage rules first (they depend on the functions below).
drop policy if exists "selfies: open" on storage.objects;
drop policy if exists "selfies: upload to own folder" on storage.objects;
drop policy if exists "selfies: remove own" on storage.objects;
drop policy if exists "memories+voice: open" on storage.objects;
drop policy if exists "memories+voice: upload" on storage.objects;
drop policy if exists "memories+voice: remove own" on storage.objects;

drop table if exists
  public.daily_surprises, public.events_feed, public.star_ledger, public.badges_earned, public.puzzles,
  public.this_or_that_choices, public.this_or_that_pairs, public.quiz_answers, public.quiz_questions,
  public.comfort_items, public.moods, public.corkboard_items, public.timeline_events, public.capsules,
  public.voice_notes, public.letters, public.promises, public.feelings, public.wishlist_items,
  public.adventure_ideas, public.bucket_places, public.goals, public.room_unlocks, public.pet_state,
  public.selfies, public.weekly_reviews, public.question_answers, public.daily_question_assignments,
  public.questions, public.gratitude_items, public.notes, public.app_settings, public.profiles
  cascade;

drop function if exists
  public.limit_profiles(), public.is_member(), public.my_role(), public.i_answered_question(uuid),
  public.i_submitted_review(date), public.i_answered_quiz(uuid), public.i_posted_selfie(date),
  public.upcoming_capsules(), public.upcoming_letters(), public.selfie_guard(), public.can_view_selfie(text),
  public.setup_two_profiles(), public.claim_first_login(text), public.ping();

commit;
