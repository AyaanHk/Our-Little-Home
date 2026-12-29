# Our Little Home

A cozy, private web app & installable phone PWA built for two. React + Vite + TypeScript + Tailwind CSS on the frontend, Supabase for sign-in, Postgres, Row Level Security, Realtime, Storage & Edge Functions, and GitHub Pages for hosting — everything runs on free plans.

> **Current release:** version 0.9.1 (Phase 9 + Cozy Extras Release Candidate) — includes the illustrated Home Town (with dawn/day/sunset/night skies, one-time pet onboarding tour & anniversary/goodnight/optional evening nudge details), Mood & Weather, Daily Notes, Show Up (24h daily selfie booth), Our Little World (shared puppy, milestone room & Our Playlist), Reach Out (feelings with optional `"because…"` line, hold-to-hug, 8-bloom flower picker, promises, wax-sealed letters, voice notes), Time Capsule & Memories (Capsule Vault, Timeline Path, Photo Corkboard, On This Day, First Month Recap & Year in Review), Play Together (Know-Me Quiz, This or That, Us Trivia), Adventures & Dreams (Bucket List Map, Adventure Wheel, Goals Garden, Secret Wishlist), Surprises & Rewards (Stars, Unlockables, Daily Surprise Box with Tiny Dare stamps, Badges), Settings Backup & Memories Export (.zip), offline write queue & PWA app shell, live Realtime + Presence (including ephemeral Hold Hands), and optional Web Push notifications.

---

## What's Inside

- **Home Town & Today Ribbon:** An illustrated, softly animated town on desktop and a cozy sky header with bubble cards on phones — day & night themes, seasonal particles, both mood orbs, a "Today" progress ribbon, a live "Right now" feed, a one-time friendly **pet onboarding tour** (replayable anytime from **Settings → About**), an optional gentle **evening "thinking of you" nudge** (OFF by default in **Settings → Notifications**), and Quick Actions (`Send a feeling`, `Add a note`, `Post today's selfie`) inside the **More** sheet.
- **Mood & Weather:** Check-in Orb (8 moods + shapes + notes), combined weather forecast + 8-week history grid, Battery Meter (0–100 energy slider + low-battery nudge), and Comfort Menu with care packages.
- **Daily Notes:** Sweet Things & Little Wishes (compressed WebP photos, private drafts, wish statuses with approval, 10-second Undo), Gratitude Jar (thank-yous & love notes), Question of the Day (160 prompts, hidden until both answer), and Weekly Review (hidden until both submit).
- **Show Up (Daily Selfie Booth):** Uncompressed original selfies (HEIC auto-converted to high-quality JPEG), two-sided reveal, confirm/retry with reaction stickers & notes, **Save to my phone**, automatic **24-hour photo deletion** enforced by the database, Faces Over Time calendar, and Streaks & Grace (1 automatic grace day per week).
- **Our Little World:** Shared puppy (feed, cuddle, treat-catching mini-game, tuck in, rename, milestone accessories), a cozy Room & puppy collection with 10 automatic milestone treasures (7 room decorations + 3 puppy accessories, no shop), a Season & Weather window with optional opt-in live weather (Open-Meteo), and **Our Playlist** (a shared shelf of safe `https://` song links with vibes & sweet notes — zero embeds or trackers).
- **Reach Out:**
  - **Send a Feeling:** 8 tactile tiles including **Hold-to-Hug** (big hug burst) and an **8-bloom Flower picker** (`💐 🌸 💮 🪷 🌹 🌻 🌼 🌷`), Warmth Jar counter, "you're both here" online presence glow, and floating arrival celebration.
  - **Little Promises:** Redeemable ticket coupons with starter presets, optional expiry dates, fulfilled stamps, and a gentle "Promise of the week" nudge.
  - **Mailbox:** Delayed sealed letters with 7 stationery themes, handwritten font, wax-seal medallions, paw-print postmarks, photo attachments, and an optional **Open together** mode that unlocks when both are online.
  - **Voice Note Drawer:** 60-second in-browser recorder (with audio file upload fallback), cassette waveforms, unplayed badges, replay counts, and favourites.
- **Time Capsule & Memories:**
  - **Capsule Vault:** Seal notes, compressed photos, and ≤60s voice clips until a future date/time (enforced by the database), with visible countdowns, unseal celebration, and a 30-minute edit & delete window while sealed.
  - **Timeline Path:** Constellation milestone path with year filter chips, historical cozy date picker, photo lightbox, 10-second Undo delete, and auto-appearing anniversaries from `app_settings.start_date`.
  - **Photo Corkboard:** Tactile corkboard with draggable Polaroids (touch-friendly Pointer Events + accessible Nudge/Rotate/Layer controls), `Caveat` captions, cute stickers, and 10-second Undo delete.
  - **On This Day:** Automatically resurfaces published notes and timeline milestones from the same day in earlier months or years as keepsake cards, plus a conditional Home card whenever memories match today.
  - **Year in Review:** Annual keepsake summary aggregating unlocked notes, warmth sent, selfie days, best streak, stars, letters/capsules opened, songs, places, adventures, goals, badges, and favorite sweet note — with a one-tap `"Save to Timeline"` button.
- **Play Together:**
  - **Know-Me Quiz:** Answer questions about yourself and guess each other's answers — hidden in the database until both submit for that exact question and person, with match scoring, category chips, and custom questions.
  - **This or That:** Tap or swipe A-vs-B pairs hidden until both choose, with heart-burst matches, match counters, playful mismatch reactions, and custom pairs.
  - **Us Trivia:** Multiple-choice trivia automatically built from your Timeline milestones, Bucket List places, revealed Wishlist items, and Know-Me Quiz answers.
- **Adventures & Dreams:**
  - **Bucket List Map:** Offline-friendly pastel SVG world map (no paid map keys) with tappable Dreaming & Visited pins, city lookup, tap-to-place coordinates, visited date stamps, and compressed photo memories.
  - **Adventure Wheel:** Animated SVG spin wheel with category and "Long-distance friendly" filters, "We did this!" photo completion flow, role-scoped 1–5 heart ratings, and average rating history.
  - **Goals Garden:** Shared 5-stage illustrated plant garden watered automatically by confirmed daily selfies and manually with "Water 🌱", plus a permanent bloomed shelf.
  - **Secret Wishlist:** Private-by-default wishlist with safe `https://` link validation, individual and by-occasion reveal toggles, and an owner-approved partner fulfillment flow (partner taps "Got it / done 🎁" to request, owner approves to mark permanently fulfilled).
- **Surprises & Rewards:**
  - **Stars:** Server-side star totals, per-person breakdown, activity groups, pet XP progress bar, milestone ladder (`200` → `10,000`), and latest 30 star entries (no shop, no spending — stars only grow your pet (e.g. Junie) and unlock milestones automatically).
  - **Unlockables:** 4 sealed hidden notes written by your shared pet (e.g. Junie) in their own words, 8 full custom themes (Blush Rose & Berry Milkshake unlocked by default at the top, followed by Rose Gold, Soft Mint, Cotton Candy, Buttercup Honey, Lavender Dream, and Cozy Paws — pet-inspired theme with pawprint backdrop unlocked strictly at Pet Level 15 — transforming both Day and Night modes), and all 10 room & puppy treasures linked to The Room with progressive long-term milestones.
  - **Daily Surprise Box:** One sweet surprise every local day (compliment, safe shared memory, tiny romantic dare, or cozy love fact) with pure-CSS unwrap animation, partner opened status, and a spoiler-free keepsake archive.
  - **Badges:** 16 romantic & cozy badge medallions synced idempotently via `sync_rewards()` with earned/locked filters and centered detail popups.
- **Offline PWA Shell & Backup Export:**
  - Safe network-first app shell caching in `public/sw.js` (never caches Supabase API, Storage, Auth, Functions, or signed URLs), warm offline fallback page, 4 home-screen shortcuts, and a persistent offline write queue banner for safe text/mood/feeling/goal-water updates.
  - **Backup & Export (.zip):** Two separate zero-dependency RLS-safe ZIP downloads — **Export our memories & media (.zip)** (human-readable Markdown keepsakes + attached photos & voice notes, without website/database JSON) and **Full app backup (.zip)** (`data/*.json`, `manifest.json`, and signed-URL media downloads) with a gentle 30-day reminder and restore guide.
- **Notifications & Live Sync:** Always-on header 🔔 notification bell, per-module in-app & push toggles, timezone-aware quiet hours, optional phone Web Push (iOS 16.4+ Home Screen PWA & Android), and live Supabase Realtime with automatic polling fallback.
- **Privacy First:** Locked strictly to **2 accounts** via PostgreSQL Row Level Security (RLS), private storage buckets, no public sign-ups, and a built-in **Password help** flow so either person can help the other back in without relying on email resets.

---

## Step-by-Step Setup (Self-Hosting on GitHub Pages + Supabase)

Anyone can run their own private copy for free. Follow these steps in order — no guesswork required.

### What You Need
- A free **GitHub** account
- A free **Supabase** account ([supabase.com](https://supabase.com))
- **Node.js 20+** (only needed if you want to run locally or generate optional Web Push keys)

---

### Step 1: Fork This Repository
1. Click **Fork** in the top-right corner of this GitHub repository to create your own copy under your GitHub account.
2. *(Optional — only needed for local development)* Clone your fork to your computer:
   ```bash
   git clone https://github.com/<your-username>/<your-repo-name>.git
   cd <your-repo-name>
   ```

---

### Step 2: Create Your Supabase Project
1. Sign in to [supabase.com](https://supabase.com) and click **New project**.
2. Choose any project name, pick a region close to you, set a strong database password, and wait ~2 minutes for provisioning.
   - Leave **"Grant API access to new tables automatically"** **off** and keep the **Data API** **on**.
3. Open **Project Settings → API** and keep two values handy:
   - **Project URL** (looks like `https://abcdefghijkl.supabase.co`)
   - **anon public** key *(safe for the browser — RLS protects all data; **never** use the `service_role` key in the frontend)*

---

### Step 3: Run the Database Setup Queries (In Order)
Open **Supabase Dashboard → SQL Editor → New query**. Copy and paste each file below **one by one, in exact numerical order**, and click **Run** (if prompted, choose **"Run with RLS"**). Every file runs inside a single transaction and should report **Success**:

1. `supabase/migrations/0001_init.sql` — Core tables, Row Level Security policies, private storage buckets (`selfies`, `memories`, `voice`), and 24-hour selfie rules
2. `supabase/migrations/0002_nicknames_by_each_other.sql` — Mutual nickname RPC (`set_nickname`)
3. `supabase/migrations/0003_mood_weather_daily_notes.sql` — Mood & Weather + Daily Notes guards and 160 seeded daily questions
4. `supabase/migrations/0004_phase3_hardening.sql` — Gratitude kinds, final answers/reviews, soft-deleted note & storage RLS, feelings constraints
5. `supabase/migrations/0005_show_up_stars_world.sql` — Show Up, central stars engine, shared pet & milestone room unlocks
6. `supabase/migrations/0006_note_edit_delete_windows.sql` — 15-minute edit window, 48-hour delete window, and 24-hour post-delete note purge
7. `supabase/migrations/0007_wish_resolve_approval.sql` — Little Wish resolution approval RPCs
8. `supabase/migrations/0008_phase4_audit_polish.sql` — Server-side star totals, unified streak math, timezone-aware daily caps, per-person weather window
9. `supabase/migrations/0009_reach_out_notifications_realtime.sql` — Reach Out tables, guards, notification preferences, and Realtime publication
10. `supabase/migrations/0010_realtime_all_tables.sql` — Full Realtime table coverage and `REPLICA IDENTITY FULL`
11. `supabase/migrations/0011_events_feed_delete_sync.sql` — Automatic "Right now" feed cleanup when items are deleted
12. `supabase/migrations/0012_letter_paper_themes.sql` — Extra letter stationery themes (`mint` and `pet`)
13. `supabase/migrations/0013_fix_claim_first_login_realtime_loop.sql` — Prevents redundant profile updates on repeat sign-ins
14. `supabase/migrations/0014_corner_snapshot_rpc.sql` — Single-RPC home snapshot (`get_corner_snapshot`)
15. `supabase/migrations/0015_phase5_audit_polish.sql` — Owner-only `push_subscriptions` table, due-time notification tracking, Open Together letters, and voice note replay counts
16. `supabase/migrations/0016_flower_feeling.sql` — Adds the `'flower'` feeling type and includes chosen flower details in the live feed
17. `supabase/migrations/0017_time_capsule_memories.sql` — Hardens capsules, timeline milestones, and photo corkboard; seals `voice/capsules/` and soft-deleted memory photos; adds `onThisDayCount` to `get_corner_snapshot()`; enables Realtime & delete-sync triggers
18. `supabase/migrations/0018_capsule_edit_delete_window.sql` — Adds the 30-minute edit & delete window on newly sealed capsules (including removing attachments)
19. `supabase/migrations/0019_timeline_windows_corkboard_stickers.sql` — Enforces Timeline 24h edit / 48h delete windows, strips legacy corkboard pushpin sticker and caps stickers at 2, and adds `profiles.on_this_day_notified_day` for once-a-day On This Day push notifications
20. `supabase/migrations/0020_start_date_dec_22_2026.sql` — Sets "first day of us" (`app_settings.start_date`) to 22 December 2026 instead of waiting for both first sign-ins
21. `supabase/migrations/0021_on_this_day_notes_timeline_only.sql` — Restricts `get_corner_snapshot()`'s `onThisDayCount` to published notes and timeline milestones (excluding daily selfies and daily questions)
22. `supabase/migrations/0022_phase6_audit_hardening.sql` — Hardens Phase 6: per-person `opened_a_at`/`opened_b_at` & `notified_a_at`/`notified_b_at` on capsules, recipient-only unsealing, locked capsule storage delete after 30 min, content-free `capsule_sealed` feed sync, creator-only Timeline & Corkboard caption edits, unified `on_this_day_memories()`/`on_this_day_count()` RPCs, server-clock `purge_expired_soft_deleted_memories()`, and extracted `snapshot_reach_out()`/`snapshot_memories()` helpers
23. `supabase/migrations/0023_play_together_adventures.sql` — Hardens Phase 7: scoped hidden-until-both `quiz_answers` (`unique (question_id, about_id, answered_by)`), column-sealed `puzzles` (`get_coop_puzzles()` / `solve_coop_puzzle()`) + `puzzle_messages`, hidden-until-both `this_or_that_choices`, guarded `goals` + `water_goal()` (preserving selfie auto-watering), `bucket_places`, role-scoped `adventure_ideas` ratings, `wishlist_items` safe `https://` links + partner `got_it`, `bucket/` & `adventures/` storage policies, curated seeds, `snapshot_play_adventures()` inside `get_corner_snapshot()`, and Realtime + `REPLICA IDENTITY FULL`
24. `supabase/migrations/0024_phase7_romantic_polish.sql` — Adds `'romantic'` quiz category, replaces 7 generic unanswered seeded quiz questions with 12 romantic ones, adds 14 cute romantic This or That pairs, and expands `adventure_ideas` categories (including `'romantic'`, `'date_night'`, `'travel'`, `'movies'`, `'games'`, and `'other'`)
25. `supabase/migrations/0025_wishlist_windows_irreversible_reveal.sql` — Enforces Secret Wishlist 24-hour edit/delete windows, locks edits once revealed, and makes revealing irreversible (with confirmation prompt in the UI)
26. `supabase/migrations/0026_adventure_ideas_shared_delete.sql` — Lets either member delete any `adventure_ideas` card (including long-distance friendly and completed cards)
27. `supabase/migrations/0027_wishlist_fulfill_approval.sql` — Adds owner-approval flow (`request_wishlist_fulfill` / `respond_wishlist_fulfill`) and irreversible completion for revealed Secret Wishlist items
28. `supabase/migrations/0028_remove_coop_puzzles.sql` — Removes Co-op Puzzles (`puzzles` & `puzzle_messages` tables, RPCs, triggers, Realtime entries, `puzzlesUnsolved` snapshot key, and stale `puzzle_solved` feed rows) while keeping previously earned `star_ledger` XP intact
29. `supabase/migrations/0029_phase7_audit_hardening.sql` — Phase 7 audit hardening: consolidates `award_stars_capped()`, revokes direct DELETE on locked `quiz_answers`/`this_or_that_choices`, blocks deleting completed/pending wishlist items, adds `wishlistFulfillPending` to `snapshot_play_adventures()`, enables cross-owner storage cleanup for deleted `adventures/` & `bucket/` photos, and locks direct `goals` progress updates behind `olc.goal_water`
30. `supabase/migrations/0030_surprises_rewards_polish.sql` — Phase 8 Surprises & Rewards: adds `profiles.accent_theme`, `get_star_breakdown()`, safe `pick_daily_surprise_memory()`, `open_daily_surprise(date)`, updates `evaluate_room_unlocks()` (preserving all 10 `ROOM_ITEMS` + 4 love notes + 5 accent palettes), adds `sync_rewards()` (16 badges), adds `snapshot_surprises()` inside `get_corner_snapshot()`, and adds `daily_surprises` & `badges_earned` to `supabase_realtime`
31. `supabase/migrations/0031_phase8_pet_voice_themes_avatar.sql` — Phase 8 polish: switches pre-written Daily Surprise lines to the shared pet's voice (e.g. Junie), upgrades custom themes to 2 defaults (`Blush Rose`, `Lavender Dream`) + 4 unlockable full themes (`Soft Mint`, `Buttercup Honey`, `Berry Milkshake`, `Rose Gold`), widens `profiles.avatar`, and adds `memories/avatars/<uid>/*` storage RLS policies
32. `supabase/migrations/0032_progressive_unlocks_and_themes.sql` — Progressive long-term unlocks & new themes: switches default themes to `Blush Rose` & `Berry Milkshake`, adds `Cotton Candy` and pet-inspired `Pawprint Cozy` (Pet Level 15 only), scales pet XP to `250 XP/level`, and paces room items, accessories, hidden notes, themes, and badges for long-term shared use
33. `supabase/migrations/0033_phase8_audit_hardening.sql` — Phase 8 audit hardening: enforces unlocked custom themes via BEFORE UPDATE trigger on `profiles` (resetting stale locked themes to `'blush'`), restricts `pick_daily_surprise_memory()` to `kind = 'sweet'` notes + `gratitude_items`, adds empty-timezone safety to `evaluate_room_unlocks()`/`sync_rewards()`, and prevents timing hints from partner's sealed future capsules
34. `supabase/migrations/0034_audit_hardening.sql` — Full audit hardening (Stages 1–2): idempotent `water_goal(p_goal_id, p_request_id)`, `notes_guard()` timestamp safety, server-side delete guards (bloomed goals & partner-answered quiz/pair items), `daily_surprises` delete/restore scrubbing, internal `quiet_push_queue`, owner-only Realtime `module_seen` + `wishlist_items.revealed_at`, `profiles_timezone_guard()`, and O(n) `show_up_streak_summary()`
35. `supabase/migrations/0035_romantic_upgrades.sql` — Full audit Stage 4 romantic upgrades (`v0.8.8`): `anniversary_first_notes()` RPC, `goodnight_tucks` table (RLS member-only SELECT, Realtime) + quiet `tuck_partner_in()` RPC + `snapshot_goodnight()` inside `get_corner_snapshot()`, `complete_daily_surprise_dare()` RPC, `first_month_recap()` & advisory-locked single-entry `save_first_month_to_timeline()` RPCs, and nullable `letters.seal_initial` column preserved in `letters_guard()`
36. `supabase/migrations/0036_phase9_qa_fixes.sql` — Phase 9 QA function privilege lockdown: revokes inherited `PUBLIC`/`anon` execute privileges on 7 `SECURITY DEFINER` functions from `0001_init.sql` and revokes `authenticated` execute on trigger `limit_profiles()`, leaving `ping()` as the only `anon`-callable public function.
37. `supabase/migrations/0037_v091_cozy_extras.sql` — `v0.9.1` cozy extras: `playlist_items` table (strict `https://` links only, Realtime, creator-only edit, either-member delete), `year_in_review()` & advisory-locked `save_year_in_review_to_timeline()` RPCs, and service-role-only `profiles.evening_nudge_notified_day` for the optional evening nudge push.

---

### Step 4: Create the Two Accounts & Lock Down Sign-Ups
1. In Supabase, open **Authentication → Users**, click **Add user → Create new user**, enter the first person's email and password, and check **Auto Confirm User**. Repeat for the second person.
2. Open **SQL Editor → New query** and run:
   ```sql
   select public.setup_two_profiles();
   ```
   It should return `"Done: both profiles are ready."` *(It refuses to run unless there are exactly two accounts.)*
3. Turn **off** public sign-ups in **Authentication → Sign In / Providers** ("Allow new users to sign up" → **OFF**). Nobody else can ever create an account.

---

### Step 5: Deploy the Edge Functions
This project includes 4 self-contained Edge Functions under `supabase/functions/`:

| Function Name | File | Verify JWT | Required? | Secrets Needed | Purpose |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `cleanup-selfies` | `supabase/functions/cleanup-selfies/index.ts` | **OFF** | Required | `CLEANUP_SECRET` | Deletes expired 24h selfie photos, calls `purge_expired_soft_deleted_memories()`, & sweeps orphaned storage files (selfies, notes, voice + capsule voice, letters, capsule photos, timeline, corkboard, bucket, adventures) |
| `reset-other-password` | `supabase/functions/reset-other-password/index.ts` | **ON** | Recommended | *None* | **Password help:** lets either person set a temporary password if the other forgets theirs |
| `send-push` | `supabase/functions/send-push/index.ts` | **ON** | Optional (Web Push) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Delivers lock-screen push notifications to subscribed phones |
| `notify-due` | `supabase/functions/notify-due/index.ts` | **OFF** | Optional (Web Push) | `CLEANUP_SECRET` + `VAPID_*` | Sends spoiler-free push alerts when delayed letters or capsules arrive |

#### 1. Add Edge Function Secrets
In **Supabase Dashboard → Edge Functions → Secrets**:
- Add `CLEANUP_SECRET` with any long, random passphrase you make up (you'll reuse this exact phrase in Step 6).
- *(Optional — only if you want phone Web Push notifications)* Generate a free VAPID key pair once on your computer:
  ```bash
  npx web-push generate-vapid-keys
  ```
  Then add these three secrets in **Edge Functions → Secrets**:
  - `VAPID_PUBLIC_KEY` = the generated Public Key
  - `VAPID_PRIVATE_KEY` = the generated Private Key
  - `VAPID_SUBJECT` = `mailto:your-email@example.com`

#### 2. Deploy Each Function
- **Via Supabase Dashboard (no CLI needed):**
  1. Go to **Edge Functions → Deploy a new function → Via Editor**.
  2. Name the function **exactly** as shown in the table above (e.g. `cleanup-selfies`), paste the full contents of its `index.ts` file, and click **Deploy**.
  3. Open the function's **Details / Settings** and set **Verify JWT** to match the table above (**OFF** for `cleanup-selfies` and `notify-due`; **ON** for `reset-other-password` and `send-push`).
- **Or via Supabase CLI:**
  ```bash
  supabase functions deploy cleanup-selfies --no-verify-jwt
  supabase functions deploy reset-other-password
  supabase functions deploy send-push
  supabase functions deploy notify-due --no-verify-jwt
  ```

---

### Step 6: Schedule the Background Jobs
1. Open `supabase/cron.sql` from this repository.
2. Replace the three placeholders with your own values:
   - `YOUR_PROJECT_URL` → your Supabase Project URL (e.g. `https://abcdefghijkl.supabase.co`)
   - `YOUR_ANON_KEY` → your Supabase `anon public` key
   - `YOUR_CLEANUP_WORD` → the exact `CLEANUP_SECRET` passphrase you set in Step 5
3. Paste the updated SQL into **Supabase Dashboard → SQL Editor → New query** and click **Run**.

#### Verify your scheduled cron jobs (important!)
After running `cron.sql`, run this query in the SQL Editor to confirm no placeholder words were left behind:
```sql
select jobname, schedule, command from cron.job;
```
Look carefully at the `command` column:
- If you see uppercase placeholders like `YOUR_PROJECT_URL`, `YOUR_ANON_KEY`, or `YOUR_CLEANUP_WORD`, that scheduled job is **not** working yet (delayed letters, time capsules, and hourly photo cleanup won't run).
- Re-run that job with your real Project URL, `anon public` key, and `CLEANUP_SECRET` directly inside the SQL Editor (never commit or paste those values into Git or screenshots).

This schedules `cleanup-selfies-hourly` (every hour) and `notify-due-every-5m` (every 5 minutes).

#### Upgrading from an earlier release
- **Upgrading from v0.6.5:** Run migrations **`0023` through `0029`** in order in **SQL Editor → New query** (choose **Run with RLS**), then redeploy **`cleanup-selfies`** (**Verify JWT OFF**) and **`send-push`** (**Verify JWT ON**). Push notifications for Phase 7 modules start **opt-in (OFF)** by default in Settings → Notifications.
- **Upgrading from v0.7.9:** Run **`supabase/migrations/0029_phase7_audit_hardening.sql`** in **SQL Editor → New query** (choose **Run with RLS**). No Edge Function code changed in `0.7.10` (redeploy `cleanup-selfies` and `send-push` only if you haven't redeployed them since `0023`/`0028`).
- **Upgrading from v0.7.10:** Run **`supabase/migrations/0030_surprises_rewards_polish.sql`**, **`supabase/migrations/0031_phase8_pet_voice_themes_avatar.sql`**, and **`supabase/migrations/0032_progressive_unlocks_and_themes.sql`** in order in **SQL Editor → New query** (choose **Run with RLS**). If you use Web Push notifications or automated cleanup, also redeploy **`send-push`** (**Verify JWT ON**) and **`cleanup-selfies`** (**Verify JWT OFF**, now sweeping unused `memories/avatars/` photos) so the new `surprise|badge|unlock` tags and updated default push settings match your app (Push defaults **ON** for all Memories, Know-Me Quiz & Us Trivia, Adventures except Adventure Wheel, and all Surprises & Rewards; `This or That` and `Adventure Wheel` remain optional).
- **Upgrading from v0.8.2:** Run **`supabase/migrations/0032_progressive_unlocks_and_themes.sql`** and **`supabase/migrations/0033_phase8_audit_hardening.sql`** in order in **SQL Editor → New query** (choose **Run with RLS**). No Edge Function changes are needed for `0.8.3`–`0.8.4`.
- **Upgrading from v0.8.3:** Run **`supabase/migrations/0033_phase8_audit_hardening.sql`** in **SQL Editor → New query** (choose **Run with RLS**). No Edge Function changes are needed for `0.8.4`.
- **Upgrading from v0.8.4:** Make a backup first, then run **`supabase/migrations/0034_audit_hardening.sql`** and **`supabase/migrations/0035_romantic_upgrades.sql`** in order in **SQL Editor → New query** (choose **Run with RLS**). Redeploy **`send-push`** (**Verify JWT ON**), **`notify-due`** (**Verify JWT OFF**), and **`cleanup-selfies`** (**Verify JWT OFF**) so quiet-hours summaries, updated push defaults, and safer orphan sweeps are active.
- **Upgrading from v0.8.8 / v0.8.9 to v0.9.0:** Run **`supabase/migrations/0036_phase9_qa_fixes.sql`** in **SQL Editor → New query** (choose **Run with RLS**). It is idempotent and safe on live data. No Edge Function redeploys are required for `0.9.0`.
- **Upgrading from v0.9.0 to v0.9.1:** Run **`supabase/migrations/0037_v091_cozy_extras.sql`** in **SQL Editor → New query** (choose **Run with RLS**). Optionally redeploy **`notify-due`** (**Verify JWT OFF**) if you want Web Push alerts for the optional evening "thinking of you" nudge (default OFF).

---

### Step 7: Publish for Free on GitHub Pages
1. In your forked GitHub repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_ANON_KEY` = your Supabase `anon public` key
   - `VITE_VAPID_PUBLIC_KEY` = *(optional)* your VAPID Public Key from Step 5
2. Go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. Open the **Actions** tab, select **Deploy to GitHub Pages**, and click **Run workflow** (or push any commit to `main`).
4. Once the green checkmark finishes, copy your live URL (`https://<your-username>.github.io/<your-repo-name>/`).
5. In **Supabase Dashboard → Authentication → URL Configuration**, set **Site URL** to that live GitHub Pages URL.

> **Keeping Supabase awake:** The included `.github/workflows/keepalive.yml` workflow pings your database every 3 days so Supabase's free tier doesn't pause from inactivity. Note that GitHub automatically pauses scheduled workflows after **60 days with no commits** — if you go 2+ months without pushing, re-enable **Actions → Keep Supabase awake** or point a free external cron monitor at `POST $SUPABASE_URL/rest/v1/rpc/ping`.

---

### Step 8: Run Locally (Optional)
If you want to customize the app or run it on your laptop:
1. Copy `.env.example` to `.env` in the project root.
2. Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from **Supabase → Project Settings → API** (Step 2), plus optional `VITE_VAPID_PUBLIC_KEY`.
3. Install dependencies and start the dev server:
   ```bash
   npm install
   npm run dev
   ```
4. Open the local address printed in your terminal.

---

### Step 9: Install on Your Phone (PWA) & First Sign-In
- **iPhone / iPad (Safari, iOS 16.4+):** Open your GitHub Pages URL in Safari → tap **Share → Add to Home Screen → Add**. Open the app from the Home Screen icon, then turn on push notifications in **Settings → Notifications** if configured.
- **Android (Chrome / Samsung Internet):** Open your GitHub Pages URL → tap the browser menu → **Install app** / **Add to Home screen**.
- **First sign-in:** The first time each person signs in, they'll choose what to be called (editable later in **Settings → Profile**). The "days of us" counter counts from **22 December 2026** (`app_settings.start_date`).

---

## First 15 Minutes After Deploying

1. **Double-check privacy:** In Supabase → **Authentication → Users**, confirm strictly **2** accounts exist, and in **Authentication → Sign In / Providers**, confirm public sign-ups are **OFF**.
2. **Add to both phones' Home Screens:** Open your live GitHub Pages URL on each phone (iPhone Safari: **Share → Add to Home Screen**; Android Chrome: menu → **Install app**). Launch from the new icon.
3. **Sign in & personalize:** Sign in on both phones, choose what to be called, and confirm your timezones in **Settings → Profile** (plus optional **Goodnight mode** hours in **Settings → Theme**).
4. **Enable optional phone alerts:** If you added VAPID keys in Steps 5 & 7, open **Settings → Notifications**, turn on push alerts, and send a quick test notification to make sure lock-screen banners arrive.
5. **Make your first memory & test backup:** Snap your first daily selfie in **Show Up**, send a warm feeling in **Reach Out**, and open **Settings → Backup & Export** to download a quick test copy of both ZIPs so you know where they live.

---

## Backup & Restore Guide
Open **Settings → Backup & Export** for two separate ZIP options:

1. **Export our memories & media (.zip)** — downloads `our-little-home-memories-YYYY-MM-DD.zip`, containing only the memories you've added (without website settings or database JSON):
   - `README.txt` — human-readable summary of included sections, item counts, and any skipped expired files.
   - `memories/*.md` — clean Markdown keepsakes with display names (sweet things, little wishes, gratitude & love notes, answered questions, weekly reviews, letters, time capsules, voice notes, timeline milestones, corkboard captions, bucket list, adventures, goals, wishlist, promises, comfort menu, mood journal, and answered/custom quiz & This or That items).
   - `photos/` and `voice-notes/` — attached photos and voice recordings linked straight from the keepsake files.
2. **Download full backup (.zip)** — downloads `our-little-home-backup-YYYY-MM-DD.zip` (a gentle reminder appears every 30 days):
   - `manifest.json` — version, export date, record counts, and any skipped expired files (such as 24-hour selfies).
   - `data/*.json` — readable JSON exports of your **34 active tables** (**strictly excluding** ephemeral per-user read markers `module_seen`, internal server tables `goal_water_requests` & `quiet_push_queue`, secret `push_subscriptions`, and dropped Co-op Puzzles).
   - `media/selfies/`, `media/memories/`, and `media/voice/` — downloaded photos and voice clips matching their original Supabase Storage paths.
3. **Privacy note:** Because both exports run with your own signed-in permissions (RLS), sealed future letters/capsules, private drafts, and hidden partner wishlist items stay protected and are excluded until they unlock or reveal.
4. **To restore:** Unzip your full backup archive (`our-little-home-backup-YYYY-MM-DD.zip`), import any needed `data/*.json` rows via Supabase Table Editor or SQL, and upload the files from `media/` back into their matching private Storage buckets (`selfies`, `memories`, `voice`).

> **Reminder when zipping this project folder:** Always exclude `.env`, `.env.local`, `*.personal.*`, `_test_tools/`, `dist/`, `node_modules/`, `.git/`, and `*.zip` so secrets never leak.

---

## Troubleshooting
- **Supabase paused after inactivity / GitHub Actions 60-day schedule pause:** The included `.github/workflows/keepalive.yml` pings Supabase every 3 days, **but GitHub automatically pauses scheduled workflows after 60 days with no commits.** To prevent pausing:
  1. Either make a tiny commit or click **Actions → Keep Supabase awake → Run workflow** once every ~60 days, **or**
  2. Set up a free external cron monitor (such as Cron-job.org or UptimeRobot) sending `POST $SUPABASE_URL/rest/v1/rpc/ping` with your `apikey: $SUPABASE_ANON_KEY` header every few days.
- **Can't sign in or forgot password:** Use the built-in **Settings → Security → Password help** flow from the other person's account, or reset the password in **Supabase Dashboard → Authentication → Users**.
- **Photos not uploading (especially iPhone HEIC):** Photos are converted to JPEG/WebP in your browser automatically. If a photo fails, check your internet connection, confirm it's under 25 MB, and ensure Storage policies from migrations `0001`–`0037` are applied.

---

## Development Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Vite development server |
| `npm run lint` | Run ESLint across the codebase |
| `npm run typecheck:functions` | Type-check Supabase Edge Functions |
| `npm test` | Run the full Vitest unit & component test suite |
| `npm run build` | Type-check and build the production bundle (`dist/`) |
| `npm run zip:release` | Create a clean, secret-free release ZIP (`our-little-home-vX.Y.Z.zip`) |

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router v7
- **Backend:** Supabase (PostgreSQL + Row Level Security, Auth, Realtime + Presence, Private Storage, Deno Edge Functions, `pg_cron` + `pg_net`)
- **Hosting & CI:** GitHub Pages & GitHub Actions
