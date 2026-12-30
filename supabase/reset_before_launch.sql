-- =============================================================================
-- DANGER / WARNING: DESTRUCTIVE RESET SCRIPT — NEVER RUN ON A LIVE DATABASE!
-- =============================================================================
-- This script PERMANENTLY DELETES ALL tables, data, triggers, functions, and
-- storage policies created by migrations 0001 through 0037.
--
-- Use this ONLY on a brand-new or throwaway database BEFORE launch when you
-- have NOT saved anything real yet (no notes, no selfies, nothing you'd miss).
-- It keeps your two auth.users sign-in accounts.
--
-- After running this script, re-run migrations IN ORDER:
--   1. supabase/migrations/0001_init.sql
--   2. supabase/migrations/0002_nicknames_by_each_other.sql
--   3. supabase/migrations/0003_mood_weather_daily_notes.sql
--   4. supabase/migrations/0004_phase3_hardening.sql
--   5. supabase/migrations/0005_show_up_stars_world.sql
--   6. supabase/migrations/0006_note_edit_delete_windows.sql
--   7. supabase/migrations/0007_wish_resolve_approval.sql
--   8. supabase/migrations/0008_phase4_audit_polish.sql
--   9. supabase/migrations/0009_reach_out_notifications_realtime.sql
--  10. supabase/migrations/0010_realtime_all_tables.sql
--  11. supabase/migrations/0011_events_feed_delete_sync.sql
--  12. supabase/migrations/0012_letter_paper_themes.sql
--  13. supabase/migrations/0013_fix_claim_first_login_realtime_loop.sql
--  14. supabase/migrations/0014_corner_snapshot_rpc.sql
--  15. supabase/migrations/0015_phase5_audit_polish.sql
--  16. supabase/migrations/0016_flower_feeling.sql
--  17. supabase/migrations/0017_time_capsule_memories.sql
--  18. supabase/migrations/0018_capsule_edit_delete_window.sql
--  19. supabase/migrations/0019_timeline_windows_corkboard_stickers.sql
--  20. supabase/migrations/0020_start_date_dec_22_2026.sql
--  21. supabase/migrations/0021_on_this_day_notes_timeline_only.sql
--  22. supabase/migrations/0022_phase6_audit_hardening.sql
--  23. supabase/migrations/0023_play_together_adventures.sql
--  24. supabase/migrations/0024_phase7_romantic_polish.sql
--  25. supabase/migrations/0025_wishlist_windows_irreversible_reveal.sql
--  26. supabase/migrations/0026_adventure_ideas_shared_delete.sql
--  27. supabase/migrations/0027_wishlist_fulfill_approval.sql
--  28. supabase/migrations/0028_remove_coop_puzzles.sql
--  29. supabase/migrations/0029_phase7_audit_hardening.sql
--  30. supabase/migrations/0030_surprises_rewards_polish.sql
--  31. supabase/migrations/0031_phase8_pet_voice_themes_avatar.sql
--  32. supabase/migrations/0032_progressive_unlocks_and_themes.sql
--  33. supabase/migrations/0033_phase8_audit_hardening.sql
--  34. supabase/migrations/0034_audit_hardening.sql
--  35. supabase/migrations/0035_romantic_upgrades.sql
--  36. supabase/migrations/0036_phase9_qa_fixes.sql
--  37. supabase/migrations/0037_v091_cozy_extras.sql
--  38. supabase/migrations/0038_stage1_year_review_fix.sql
--  39. supabase/migrations/0039_stage2_trust_fixes.sql
--  40. supabase/migrations/0040_stage4_content_moods_feelings.sql
--  41. supabase/migrations/0041_stage5_special_dates_visits.sql
--  42. supabase/migrations/0042_stage6_reactions_letters_memories_strips.sql
--  43. supabase/migrations/0043_stage7_planner_surprises_reasons_goals.sql
--  44. supabase/migrations/0044_stage8_stage9_world_vows_doodles_search.sql
--  45. supabase/migrations/0045_distinct_themes_unlocks.sql
--  46. supabase/migrations/0046_letters_body_limit_4500.sql
-- Then run:
--   select public.setup_two_profiles();
-- =============================================================================
begin;

-- Unschedule pg_cron jobs created by migrations if pg_cron is installed.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid)
       from cron.job
      where jobname in ('purge-deleted-notes-hourly');
  end if;
end $$;

-- Storage rules first (they depend on the functions and tables below).
drop policy if exists "selfies: open" on storage.objects;
drop policy if exists "selfies: upload to own folder" on storage.objects;
drop policy if exists "selfies: remove own" on storage.objects;
drop policy if exists "memories+voice: open" on storage.objects;
drop policy if exists "memories+voice: upload" on storage.objects;
drop policy if exists "memories+voice: remove own" on storage.objects;

-- Drop all application tables (CASCADE drops table triggers, policies, indexes, constraints).
drop table if exists
  public.doodles,
  public.little_vows,
  public.love_reasons,
  public.planted_surprises,
  public.surprise_pool,
  public.wishlist_claims,
  public.trivia_rounds,
  public.date_plans,
  public.photo_strips,
  public.reactions,
  public.special_dates,
  public.custom_feelings,
  public.playlist_items,
  public.goodnight_tucks,
  public.module_seen, public.quiet_push_queue,
  public.goal_water_requests,
  public.push_subscriptions, public.puzzle_messages,
  public.daily_surprises, public.events_feed, public.star_ledger, public.badges_earned, public.puzzles,
  public.this_or_that_choices, public.this_or_that_pairs, public.quiz_answers, public.quiz_questions,
  public.comfort_items, public.moods, public.corkboard_items, public.timeline_events, public.capsules,
  public.voice_notes, public.letters, public.promises, public.feelings, public.wishlist_items,
  public.adventure_ideas, public.bucket_places, public.goals, public.room_unlocks, public.pet_state,
  public.selfies, public.weekly_reviews, public.question_answers, public.daily_question_assignments,
  public.questions, public.gratitude_items, public.notes, public.app_settings, public.profiles
  cascade;

-- Drop all functions created across 0001 through 0037.
drop function if exists
  -- 0001_init.sql
  public.limit_profiles(), public.is_member(), public.my_role(), public.i_answered_question(uuid),
  public.i_submitted_review(date), public.i_answered_quiz(uuid), public.i_posted_selfie(date),
  public.upcoming_capsules(), public.upcoming_letters(), public.selfie_guard(), public.can_view_selfie(text),
  public.setup_two_profiles(), public.claim_first_login(text), public.ping(),
  -- 0002_nicknames_by_each_other.sql
  public.set_nickname(uuid, text),
  -- 0003_mood_weather_daily_notes.sql
  public.notes_guard(), public.set_wish_status(uuid, text), public.answer_guard(),
  public.todays_question(date), public.review_guard(), public.mood_guard(),
  -- 0004_phase3_hardening.sql
  public.feelings_guard(),
  -- 0005_show_up_stars_world.sql
  public.emit_event(text, uuid, jsonb), public.award_stars(uuid, int, text, text, uuid),
  public.show_up_streak_days(), public.evaluate_room_unlocks(),
  public.mood_stars_trg(), public.answer_stars_trg(), public.note_stars_trg(),
  public.gratitude_stars_trg(), public.review_stars_trg(), public.feeling_event_trg(),
  public.pet_settle(boolean), public.selfie_after_change(),
  public.interact_pet(text), public.toggle_pet_accessory(text), public.sync_pet_name(),
  -- 0006_note_edit_delete_windows.sql
  public.notes_delete_guard(), public.purge_deleted_notes(),
  -- 0007_wish_resolve_approval.sql
  public.request_wish_resolve(uuid), public.respond_wish_resolve(uuid, boolean),
  -- 0008_phase4_audit_polish.sql
  public.star_total(), public.show_up_streak_summary(),
  -- 0009_reach_out_notifications_realtime.sql
  public.promises_guard(), public.promises_events_trg(),
  public.letters_guard(), public.letters_events_trg(),
  public.voice_notes_guard(), public.voice_notes_events_trg(),
  -- 0011_events_feed_delete_sync.sql
  public.promises_cleanup_events_trg(), public.voice_notes_cleanup_events_trg(),
  public.feelings_cleanup_events_trg(), public.selfies_cleanup_events_trg(),
  public.room_unlocks_cleanup_events_trg(), public.pet_state_cleanup_events_trg(),
  -- 0014_corner_snapshot_rpc.sql
  public.get_corner_snapshot(date, timestamptz, timestamptz, uuid, date, timestamptz),
  -- 0015_phase5_audit_polish.sql
  public.push_subscriptions_guard(), public.mark_voice_note_played(uuid),
  -- 0017_time_capsule_memories.sql
  public.capsules_guard(), public.capsules_events_trg(), public.capsules_cleanup_events_trg(),
  public.timeline_events_guard(), public.timeline_events_events_trg(), public.timeline_events_cleanup_events_trg(),
  public.corkboard_items_guard(), public.corkboard_items_events_trg(), public.corkboard_items_cleanup_events_trg(),
  -- 0019_timeline_windows_corkboard_stickers.sql
  public.timeline_events_delete_guard(),
  -- 0022_phase6_audit_hardening.sql
  public.timeline_events_sync_events_trg(),
  public.on_this_day_memories(date, text),
  public.on_this_day_count(date, text),
  public.purge_expired_soft_deleted_memories(int),
  public.snapshot_reach_out(uuid, timestamptz, timestamptz),
  public.snapshot_memories(uuid, date, text, timestamptz),
  -- 0023_play_together_adventures.sql
  public.quiz_questions_guard(),
  public.i_answered_quiz_about(uuid, uuid),
  public.quiz_answers_guard(),
  public.quiz_answers_events_trg(),
  public.quiz_answers_cleanup_events_trg(),
  public.puzzles_guard(),
  public.get_coop_puzzles(),
  public.solve_coop_puzzle(uuid, text),
  public.puzzles_cleanup_events_trg(),
  public.i_chose_this_or_that(uuid),
  public.this_or_that_choices_guard(),
  public.this_or_that_choices_events_trg(),
  public.this_or_that_pairs_cleanup_events_trg(),
  public.this_or_that_choices_cleanup_events_trg(),
  public.goals_guard(),
  public.goals_events_trg(),
  public.goals_cleanup_events_trg(),
  public.water_goal(uuid),
  public.bucket_places_guard(),
  public.bucket_places_events_trg(),
  public.bucket_places_cleanup_events_trg(),
  public.adventure_ideas_guard(),
  public.adventure_ideas_events_trg(),
  public.adventure_ideas_cleanup_events_trg(),
  public.wishlist_items_guard(),
  public.wishlist_items_delete_guard(),
  public.request_wishlist_fulfill(uuid),
  public.respond_wishlist_fulfill(uuid, boolean),
  public.snapshot_play_adventures(uuid, date, timestamptz),
  -- 0029_phase7_audit_hardening.sql
  public.award_stars_capped(uuid, int, text, text, uuid, int),
  -- 0030_surprises_rewards_polish.sql
  public.get_star_breakdown(),
  public.pick_daily_surprise_memory(date, text),
  public.open_daily_surprise(date),
  public.sync_rewards(),
  public.snapshot_surprises(uuid, date, timestamptz),
  -- 0033_phase8_audit_hardening.sql
  public.profiles_accent_theme_guard(),
  -- 0034_audit_hardening.sql
  public.water_goal(uuid, uuid),
  public.goals_delete_guard(),
  public.quiz_questions_delete_guard(),
  public.this_or_that_pairs_delete_guard(),
  public.sync_daily_surprise_memory_source(),
  public.wishlist_revealed_at_guard(),
  public.profiles_timezone_guard(),
  -- 0035_romantic_upgrades.sql
  public.anniversary_first_notes(),
  public.tuck_partner_in(date),
  public.snapshot_goodnight(date),
  public.complete_daily_surprise_dare(uuid),
  public.first_month_recap(),
  public.save_first_month_to_timeline(),
  -- 0037_v091_cozy_extras.sql
  public.playlist_items_guard(),
  public.year_in_review(int),
  public.save_year_in_review_to_timeline(int),
  -- 0039_stage2_trust_fixes.sql
  public.show_up_streak_in_range(date, date),
  public.set_quiz_verdict(uuid, uuid, text),
  public.playlist_items_events_trg(),
  public.playlist_items_cleanup_events_trg(),
  -- 0040_stage4_content_moods_feelings.sql
  public.custom_feelings_guard(),
  -- 0041_stage5_special_dates_visits.sql
  public.special_dates_guard(),
  -- 0042_stage6_reactions_letters_memories_strips.sql
  public.reactions_guard(),
  public.upsert_reaction(text, uuid, text, text, boolean),
  public.cleanup_reactions_trg(),
  public.open_when_letters_meta(),
  public.open_letter(uuid),
  public.voice_notes_delete_guard(),
  public.photo_strips_guard(),
  -- 0043_stage7_planner_surprises_reasons_goals.sql
  public.date_plans_guard(),
  public.unwater_goal(uuid),
  public.wishlist_claims_guard(),
  public.has_hidden_surprise_today(date),
  public.find_planted_surprise(text, date),
  public.reveal_todays_love_reason(date),
  -- 0044_stage8_stage9_world_vows_doodles_search.sql
  public.record_pet_treat_score(int),
  public.append_pet_diary(text, date),
  public.set_pet_second_species(text),
  public.tuck_partner_in_ritual(date, text, text, text, boolean),
  public.little_vows_guard(),
  public.search_home(text),
  public.storage_usage_summary();

notify pgrst, 'reload schema';
commit;
