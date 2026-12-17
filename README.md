# Our Little Home

A tiny private website for two. React + Vite + Tailwind on the front, Supabase for the database, sign-in and storage, GitHub Pages for hosting. Everything here runs on free plans.

> **Build status:** Phase 5 of 8 done (version 0.5.10): foundation, nicknames and passwords, the illustrated home town, Mood & Weather, Daily Notes, Show Up (daily selfie check-in), central stars & unlocks engine, Our Little World (pet, room, season & weather), **Reach Out** (Send a Feeling with Hold-to-Hug, Little Promises tickets, Mailbox with wax seals, postmarks & Open Together, Voice Note Drawer with cassette waveforms & replay counts), **Notifications** (in-app bell + per-device read state + preferences + optional Web Push + scheduled due-time letter/capsule notifier), and **Supabase Realtime + Presence**. See "What works today" at the bottom.

## Selfies: how they work

- Selfies are **never compressed or resized**. The original file is uploaded as is. (iPhone HEIC photos are converted to a maximum-quality JPEG, because browsers can't show HEIC.)
- Every selfie photo is **deleted from the website and storage 24 hours after it was posted**. The database enforces this even if the cleanup job is late: after 24 hours nobody can open the file.
- Each revealed selfie has a **Save to my phone** button and a countdown ("disappears in 13h"). Android saves straight to the gallery. On iPhone, websites can't write into Photos directly, so the button opens the share sheet and you tap **Save Image**.
- Only the photo goes away. The small record (which day, confirmed or not, the reaction) stays, so streaks, stars and the puppy keep working.
- A selfie that the other person never confirmed within 24 hours becomes "try again".
- All other photos (notes, corkboard, timeline) are still compressed to WebP, about 300 KB or less.

## Setup, step by step

You need: a GitHub account (you have this), a free Supabase account, and Node.js 20 or newer on your laptop.

### 1. Create the Supabase project
1. Go to supabase.com, sign up (the "Continue with GitHub" button is easiest) and click **New project**.
2. Name it anything, choose a region close to you, and save the database password somewhere safe.
3. Wait a minute or two while it sets up.

### 2. Create the tables, rules and storage
1. In your project, open **SQL Editor** and click **New query**.
2. Open `supabase/migrations/0001_init.sql` from this folder, copy everything, paste it in, and click **Run**. It should say "Success". This also creates the three private storage buckets.
   - It is all-or-nothing: if anything goes wrong, nothing is half-created, and you can simply run it again.
   - **Started over / ran an older version?** If you have saved nothing real yet, first run `supabase/reset_before_launch.sql` (**DANGER:** it permanently destroys all tables, data, functions, triggers, and storage policies created by `0001`–`0008` while keeping your two sign-in accounts), then re-run `0001` through `0008` in order, followed by `select public.setup_two_profiles();`. **Never** run `reset_before_launch.sql` on a live production database.
   - When creating the project, leave "Grant API access to new tables automatically" **off** and keep the Data API **on**. The setup file works either way.

### 3. Connect the app
1. In Supabase, open **Project Settings > API**.
2. Copy `.env.example` to a new file called `.env`.
3. Paste the **Project URL** after `VITE_SUPABASE_URL=` and the **anon public** key after `VITE_SUPABASE_ANON_KEY=`. Never use the `service_role` key here.

### 4. Create the two accounts
1. In Supabase, open **Authentication > Users**, click **Add user > Create new user**, enter your email and a password, and tick **Auto Confirm User**. Do the same for her.
2. Back in **SQL Editor**, run: `select public.setup_two_profiles();`. It should say "Done: both profiles are ready." (It refuses to run unless there are exactly two accounts.)
3. Turn **off** public sign-ups: in **Authentication**, find the sign-in / providers settings and switch off "Allow new users to sign up". Now nobody else can ever make an account.

### 5. Turn on the 24-hour selfie cleanup
1. Open **Edge Functions > Deploy a new function > Via Editor**. Name it exactly `cleanup-selfies`, paste the contents of `supabase/functions/cleanup-selfies/index.ts`, and deploy.
2. In the Edge Functions **Secrets** area, add a secret named `CLEANUP_SECRET` with any long made-up phrase as its value.
3. Open `supabase/cron.sql`, replace `YOUR_PROJECT_URL`, `YOUR_ANON_KEY` and `YOUR_CLEANUP_WORD` (the same phrase as in the previous step), then run it in the SQL Editor. This schedules the cleanup every hour.
4. To check it works: post a test selfie, then in SQL Editor run `update public.selfies set image_expires_at = now() - interval '1 minute';` and wait for the next full hour. The photo should be gone and the row should remain.

### 6. Run it on your laptop
```
npm install
npm run dev
```
Open the address it prints. Sign in. The first time each of you signs in, you'll be asked what to be called (changeable later in Settings). The "days of us" counter starts on the day you have **both** signed in.

### 7. Put it online (GitHub Pages)
1. Create a new GitHub repository and push this folder to it (branch `main`).
2. In the repo: **Settings > Secrets and variables > Actions > New repository secret**. Add `SUPABASE_URL` (the Project URL) and `SUPABASE_ANON_KEY` (the anon public key).
3. In the repo: **Settings > Pages > Source: GitHub Actions**.
4. Push any change. The **Deploy to GitHub Pages** action builds and publishes it. Your address is shown in the Pages settings.
5. In Supabase **Authentication > URL Configuration**, set the Site URL to that address.
6. The **Keep Supabase awake** action (`.github/workflows/keepalive.yml`) pokes the database every 3 days so the free project never pauses.
   - **60-day GitHub Actions pause caveat:** GitHub automatically disables scheduled (`cron`) workflows after **60 days with no repository commits/activity**. If you go 2+ months without pushing code, either:
     - Open **Actions → Keep Supabase awake** and click **Enable workflow** (or run it manually),
     - Push a small commit every ~6 weeks to keep the 60-day window fresh, or
     - Set up a free external cron ping (e.g., cron-job.org or UptimeRobot) to `POST` `$SUPABASE_URL/rest/v1/rpc/ping` with your anon key headers every 3 days so you don't depend solely on GitHub Actions.

## Updating to a newer version
1. Unzip the new zip. Copy your `.env` file into the new folder, then push the new files to your GitHub repo. The site rebuilds and republishes itself.
2. If the note that came with the zip lists a new SQL file, open a **New query** in the Supabase SQL Editor, paste that file (and only that one), and Run. Run each numbered file once, in order.

### Version 0.1.1: nicknames and password help
- **Run `supabase/migrations/0002_nicknames_by_each_other.sql`** (once). It makes nicknames something the *other* person gives you.
- **Nicknames:** Settings > Profile has "A nickname for ...". The other person sees it as the name the home screen greets them with.
- **Change your own password:** Settings > Security.
- **Password help (if someone forgets):** one more one-time step.
  1. In Supabase open **Edge Functions > Deploy a new function > Via Editor**.
  2. Name it exactly `reset-other-password`, paste in `supabase/functions/reset-other-password/index.ts`, and deploy. Leave the "verify JWT" setting on. It needs no secrets.
  3. Now if she forgets her password, you open Settings > Security > "Help ... get back in", set a temporary password, and tell her. She signs in with it and chooses her own. It works the other way round too.
  - There is no "email me a reset link" on purpose: Supabase's built-in email sender is very limited on free projects, so a forgotten-password email may never arrive.
  - Anyone who is signed in as one of you can use this, so keep your phones locked.

## Commands
- `npm run dev`: run locally
- `npm test`: unit tests (selfie handling, save-to-phone, countdown, date maths, password rules, mood/weather/notes/jar/review logic, both edge functions, copy and styling rules)
- `npm run build`: production build
- `npm run lint`: code checks

## Tests for the privacy rules
`supabase/tests/rls_test.sql` checks the privacy rules: strangers see nothing, answers and weekly reviews stay hidden until both have submitted (and become final once revealed, with `DELETE` revoked so they cannot be rewritten), letters and capsules stay sealed, draft and soft-deleted wishes/notes stay private (both in `public.notes` and in the `memories` storage bucket) and shared wishes cannot revert to drafts, wish status changes go through `set_wish_status`, gratitude jar `kind` (`gratitude` / `love`) is validated up to 280 characters, weekly reviews enforce a lower date bound, care packages and feelings validate `type` and prevent resetting `seen_at` back to `NULL`, mood check-ins merge safely and reject out-of-range days, selfies reveal only after you post yours, the 24-hour life can't be extended, and expired photos can't be opened. It is designed to run against a throwaway PostgreSQL instance with Supabase's `auth` and `storage` parts stubbed, both with and without automatic table grants. Re-run it only on a throwaway copy, never on your live project.

### Version 0.2.0: the town
- **No database changes this time.** Just update the code (copy the files in, commit and push).
- New: the illustrated town on the home screen (tablet and desktop), a sky header with the puppy on phones, both mood orbs in the top bar, the "today" ribbon, a "right now" feed, small "new" badges on buildings, and the floating heart with quick actions on phones.
- The ribbon, orbs, badges and feed already read the real tables. They stay empty or unticked until the modules that fill them are built (mood in Phase 3, selfies in Phase 4, and so on).

### Version 0.3.0: Mood & Weather + Daily Notes
- **Run `supabase/migrations/0003_mood_weather_daily_notes.sql`** once in a **New query** in Supabase SQL Editor, click **Run**, and choose **"Run with RLS"** when asked. Nothing is deleted.
- **No new edge functions** are needed for this update.
- New:
  - **Mood & Weather:** Check-in Orb (8 moods with faces + 5 shapes + note, updating the top bar and Today ribbon), Our Weather (combined forecast + 8-week history grid), Battery Meter (0–100 energy slider + "what would help" + gentle low-battery nudge), and Comfort Menu (your comfort list with 10-second Undo, plus sending and receiving care packages).
  - **Daily Notes:** Sweet Things & Little Wishes (cards and sortable/filterable table, compressed WebP photos, private drafts, wish statuses with a "resolved" stamp, and 10-second Undo delete), Gratitude Jar (glowing jar of sweet things + quick thank-yous, tap to pull a memory), Question of the Day (160 seeded questions, hidden-until-both reveal, archive, and add your own), and Weekly Review (Sunday window with week-long catch-up, hidden-until-both reveal, and archive).

## Manual Steps Required for This Update (v0.3.4)

Follow these steps in order after pulling or copying the `v0.3.4` changes. No data is deleted when applying `0004_phase3_hardening.sql`.

### Step 1: Install updated dependencies (security fixes)
This update upgrades `react-router-dom` (to v7, resolving the `react-router` open-redirect and ReDoS advisories) and dev tooling (`vite`, `@vitejs/plugin-react`, `vitest`) so `npm audit` reports 0 vulnerabilities.
```
npm ci
```
(Or `npm install` if you prefer.)

### Step 2: Apply database migration `0004_phase3_hardening.sql`
Run the SQL migrations in order (`0001` → `0002` → `0003` → `0004`). If your live project already has `0001` through `0003` applied, run **only `0004_phase3_hardening.sql`**:
1. Open your Supabase Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/0004_phase3_hardening.sql` from this repository, copy the entire file, and paste it into the editor.
3. Click **Run** (if prompted, choose **"Run with RLS"**). It runs inside a single transaction (`begin; ... commit;`) and should report **Success**.
4. What this migration safely updates:
   - Adds `gratitude_items.kind` (`'gratitude'` | `'love'`) and backfills any existing `'Love you: '` entries without losing text.
   - Revokes `DELETE` on `question_answers` and `weekly_reviews` so final answers and reviews cannot be rewritten.
   - Tightens `public.notes` `SELECT` RLS so soft-deleted notes stay hidden from the other person while the author keeps Undo access.
   - Tightens `storage.objects` policies for the `memories` bucket so `notes/` photos belonging to drafts or soft-deleted notes cannot be read by the other person.
   - Adds a lower date bound on `weekly_reviews`, constrains `feelings.type`, and prevents `feelings.seen_at` from being reset back to `NULL`.
5. **Important:** Do **NOT** run `supabase/reset_before_launch.sql` on your live database—it wipes all data and is only for resetting an unused test project before launch.

### Step 3: Verify live Storage policies in Supabase Dashboard
1. In your Supabase Dashboard, go to **Storage → Policies** and locate the **`memories`** bucket (under `storage.objects`).
2. Visually confirm that:
   - **`memories+voice: open`** (`SELECT`) is present and restricts paths under `notes/` so only the owner's folder (`(storage.foldername(name))[2] = auth.uid()::text`) or photos linked to a published, non-deleted row in `public.notes` (`not n.is_draft and n.deleted_at is null`) can be read.
   - **`memories+voice: upload`** (`INSERT`) is present and restricts `notes/` uploads to the uploader's own `notes/<auth.uid()>/...` folder.
   - No older permissive `SELECT` policy remains on the `memories` bucket that would bypass the `notes/` restriction.

### Step 4: Edge Functions
**No Edge Function redeployments are required for `v0.3.4`.** Neither `cleanup-selfies` nor `reset-other-password` was modified.

### Step 5: Run local verification checks
Before pushing or deploying, confirm everything passes locally:
```
npm run lint
npm test
npm run build
npm audit
```
Every command should succeed with zero errors (and `npm audit` should report `0 vulnerabilities`). After deploying, optionally do a quick sanity check in the app:
- Tuck a 280-character love note into the Gratitude Jar and confirm it saves and displays with the `💞 love note` badge.
- Check that Weekly Review opens a confirmation dialog before submitting.
- In Notes → Table view on a narrow mobile screen, verify the **Sort by** dropdown and direction button sort the list.
- Send a care package and verify the Home **Right now** item links straight to **Mood & Weather → Comfort Menu** and the unread badge appears on **Mood & Weather**.

### Step 6: Version sync, clean repo & delivery zip hygiene
- `package.json`, `package-lock.json`, `src/lib/version.ts`, `public/sw.js`, and `README.md` are all synced to `0.5.10`.
- Complete SQL migration sequence (run once, in order):
  1. `supabase/migrations/0001_init.sql` — core tables, RLS, storage buckets, 24h selfie rules
  2. `supabase/migrations/0002_nicknames_by_each_other.sql` — `set_nickname()` RPC
  3. `supabase/migrations/0003_mood_weather_daily_notes.sql` — Mood & Weather + Daily Notes guards & seeded questions
  4. `supabase/migrations/0004_phase3_hardening.sql` — gratitude `kind`, revoke DELETE on final answers/reviews, soft-deleted note & storage RLS, feelings constraints
  5. `supabase/migrations/0005_show_up_stars_world.sql` — Show Up, central stars engine, pet & room unlocks
  6. `supabase/migrations/0006_note_edit_delete_windows.sql` — 15-min edit window, 48-hour delete window, 24-hour post-delete `purge_deleted_notes()` + hourly pg_cron job
  7. `supabase/migrations/0007_wish_resolve_approval.sql` — Little Wish resolution ownership, finality, and `request_wish_resolve()` / `respond_wish_resolve()` approval RPCs
  8. `supabase/migrations/0008_phase4_audit_polish.sql` — `star_total()`, unified `show_up_streak_summary()` + `show_up_streak_days()`, timezone-aware `interact_pet()`, 5/local-day note & gratitude star caps, 24-char `pet_name` CHECK, per-person `profiles.weather_window`
  9. `supabase/migrations/0009_reach_out_notifications_realtime.sql` — Reach Out tables, guards, star caps, `notification_prefs`, and Realtime publication
  10. `supabase/migrations/0010_realtime_all_tables.sql` — full Realtime table coverage & `REPLICA IDENTITY FULL`
  11. `supabase/migrations/0011_events_feed_delete_sync.sql` — automatic `events_feed` cleanup on source row deletion
  12. `supabase/migrations/0012_letter_paper_themes.sql` — `'mint'` and `'pet'` stationery paper themes
  13. `supabase/migrations/0013_fix_claim_first_login_realtime_loop.sql` — prevents redundant `profiles` Realtime writes on repeat logins
  14. `supabase/migrations/0014_corner_snapshot_rpc.sql` — single-RPC `get_corner_snapshot()` consolidating home/corner reads
  15. `supabase/migrations/0015_phase5_audit_polish.sql` — owner-only `push_subscriptions` table (migrating existing subscriptions), `letters.notified_at` & `capsules.notified_at`, `letters.open_together`, `voice_notes.listened_at` & `play_count` + `mark_voice_note_played()`, server-clock `get_corner_snapshot()` with Warmth Jar counts, and `todays_question()` duplicate-answer fix
  16. `supabase/migrations/0016_flower_feeling.sql` — adds `'flower'` feeling type and stores `feelings.item` in `events_feed.payload`
- `.gitattributes` enforces LF line endings across text/code files and `.gitignore` excludes local dependencies, build output, and scratch folders (`README.md` and `changes.md` are tracked in Git).
- **Clean delivery zip checklist:** Before zipping this folder to share or back up, exclude:
  - `node_modules/`
  - `_test_tools/`
  - `dist/`
  - `coverage/`
  - `.env` and `.env.local`
  - `.git/`
  - any `*.zip` files

### Step 7: Manual browser & real-device QA checklist
Automated unit tests do not cover live Supabase, real phones, or full browser click-throughs. After deploying `v0.3.4`, run through these checks manually:

- **End-to-End Browser Click-Through:**
  - [ ] Upload a photo to a **draft** wish note, verify the other account cannot view the note or photo, then publish the wish and verify both become visible.
  - [ ] Delete a note and test the **Undo** toast—including triggering a second status toast right after to confirm Undo is not lost.
  - [ ] Test wish status buttons (`open` → `talked about` → `resolved`), Gratitude Jar submissions (both thank-you and love notes up to 280 characters), Weekly Review confirmation dialog + final submit, and **Load more** pagination on Notes and Jar.
- **Night-Mode Visual Check:**
  - [ ] Switch to **Night** mode and inspect Home plus all 8 Phase 3 tabs on a narrow phone viewport (320px–390px) for contrast, wrapping, and spacing.
- **Real Device & Safari Check:**
  - [ ] Test on a real mobile phone (including iOS Safari): verify 44px+ touch targets (including the top-left site name link), smooth scrolling, photo uploads, and airplane-mode / offline behavior (confirming the friendly connection-error screen appears instead of "This corner is private").
- **Uncovered Areas Audit:**
  - [ ] Test Login, Settings (including the `reset-other-password` Edge Function), Town Art, and Push Notifications on your live Supabase project.
  - [ ] Run a quick search across `src/` to confirm no API keys, `service_role` keys, or secrets were accidentally added.

### What is ready for Phase 4
- Database & storage hardening (`0004_phase3_hardening.sql`) and matching RLS tests (`supabase/tests/rls_test.sql`) are complete.
- Notes and Gratitude Jar paginate in 50-item pages so background polls only refresh the latest page.
- Route-level and tab-level code splitting (`React.lazy` + `<Suspense>`) splits Home, Today, Daily Notes, Mood & Weather, and Settings into separate chunks.
- `src/lib/feed.ts` already de-duplicates overlapping `events_feed` feeling events against `recentFeelings` for Phase 4, and preserves all Phase 4 selfie helpers (`selfieExpiry.ts`, `saveToPhone.ts`, `image.ts`).
- Planned Phase 5 Reach Out feeling types (`'miss-you'`, `'kiss'`, `'call-me'`) are documented in `src/lib/feed.ts`, `src/components/RightNow.tsx`, and `0004_phase3_hardening.sql` for activation when Phase 5 launches.

## Version 0.4.0 (Phase 4): Show Up, Stars & Our Little World

Follow these two simple steps after getting the `v0.4.0` files (nothing is deleted):

### Step 1: Run `supabase/migrations/0005_show_up_stars_world.sql` once in Supabase
1. Open your Supabase Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/0005_show_up_stars_world.sql`, copy the entire file, and paste it into the editor.
3. Click **Run**, and when prompted choose **"Run with RLS"**. It runs in a single transaction (`begin; ... commit;`) and should report **Success**.
4. **No new Edge Functions** are needed — `cleanup-selfies` already handles 24-hour selfie photo deletion automatically.

### Step 2: Commit & push to GitHub Pages
1. Run `git add .`, `git commit -m "v0.4.0 - Phase 4 Show Up, Stars, and Our Little World"`, and `git push`.
2. Wait for the green tick in GitHub **Actions** (`Deploy to GitHub Pages`).
3. Open your live site and check **Settings → About** — it should say **Version 0.4.0**.

### Quick "try it" checklist
- Open **Show Up → Today's Booth**, upload a selfie from both accounts, and confirm each other's selfie (try adding a reaction sticker + note).
- Watch stars get awarded automatically, Biscuit get auto-fed, and the **Cozy rug** unlock in **Our Little World → The Room**.
- Visit **Our Little World → Pet Corner** to feed Biscuit a snack, cuddle, play the treat mini-game, tuck Biscuit in, or equip unlocked accessories (they appear on Biscuit in the Home town too!).
- Check **Show Up → Faces Over Time** (calendar + tap a day) and **Streaks & Grace**, plus **Settings → Profile** to toggle the daily pose prompt.

## Manual Steps Required for Version 0.4.1 (Phase 4 Audit & Polish)

Follow these steps in order after pulling the `v0.4.1` changes. Nothing active is deleted.

### Step 1: Check whether `0006` and `0007` are already applied on your live Supabase project
Open **Supabase Dashboard → SQL Editor → New query** and run this read-only check:
```sql
select
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'purge_deleted_notes') as has_0006,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'request_wish_resolve') as has_0007,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'star_total') as has_0008;
```
- If `has_0006` is `false`, run `supabase/migrations/0006_note_edit_delete_windows.sql` (New query → paste → Run → **Run with RLS**).
- If `has_0007` is `false`, run `supabase/migrations/0007_wish_resolve_approval.sql` (New query → paste → Run → **Run with RLS**).

### Step 2: Run migration `0008_phase4_audit_polish.sql`
1. Open **Supabase Dashboard → SQL Editor → New query**.
2. Paste the entire contents of `supabase/migrations/0008_phase4_audit_polish.sql`.
3. Click **Run** and choose **"Run with RLS"**. It runs inside a single transaction (`begin; ... commit;`) and should report **Success**.
4. **Never** run `supabase/reset_before_launch.sql` on your live project.

### Step 3: Verify RLS & SQL functions on a throwaway Postgres (optional, never on live)
If you maintain a local scratch Postgres instance with `auth`/`storage` stubs, run `supabase/tests/rls_test.sql` after applying `0001`–`0008` and confirm it prints `ALL PRIVACY AND SELFIE-RULE CHECKS PASSED`.

### Step 4: Redeploy BOTH modified Edge Functions
Both Edge Functions were updated in `v0.4.1` and must be redeployed:
- **`cleanup-selfies`** (`supabase/functions/cleanup-selfies/index.ts`): now sweeps orphaned selfie files (>24h) and orphaned note photos in `memories/notes/` (>24h) in addition to expired selfies. Keep your existing `CLEANUP_SECRET` secret intact.
- **`reset-other-password`** (`supabase/functions/reset-other-password/index.ts`): now rate-limits resets (3 per 15 minutes), invalidates the other person's existing sessions globally via the Admin API, and logs a `password_reset` event in `events_feed`.

**Via Supabase Dashboard:**
1. Open **Edge Functions → `cleanup-selfies` → Code**, replace with `supabase/functions/cleanup-selfies/index.ts`, and click **Deploy**.
2. Open **Edge Functions → `reset-other-password` → Code**, replace with `supabase/functions/reset-other-password/index.ts`, and click **Deploy** (keep "Verify JWT" enabled).

**Or via Supabase CLI:**
```bash
supabase functions deploy cleanup-selfies --no-verify-jwt
supabase functions deploy reset-other-password
```

### Step 5: Track `README.md` & `changes.md` in Git and push to deploy
`README.md` and `changes.md` were removed from `.gitignore` so they are tracked going forward:
```bash
git add .
git commit -m "v0.4.1 - Phase 4 audit implementation and polish"
git push
```
Wait for the green tick in **GitHub Actions → Deploy to GitHub Pages** (which now runs `npm run lint`, `npm test`, and `npm run build`), then verify **Settings → About** shows **Version 0.4.1**.

## Manual Steps Required for Version 0.5.0 (Phase 5 — Reach Out, Notifications & Realtime)

Follow these steps in order after pulling the `v0.5.0` changes. Nothing active is deleted.

### Step 1: Run migration `0009_reach_out_notifications_realtime.sql`
1. Open your **Supabase Dashboard → SQL Editor → New query**.
2. Open `supabase/migrations/0009_reach_out_notifications_realtime.sql`, copy the entire file, and paste it into the editor.
3. Click **Run** and choose **"Run with RLS"**. It runs inside a single transaction (`begin; ... commit;`) and should report **Success**.
4. **Never** run `supabase/reset_before_launch.sql` on your live project.

### Step 2: Check Realtime (quick visual check)
Migration `0009` automatically adds the live tables (`feelings`, `selfies`, `moods`, `pet_state`, `room_unlocks`, `promises`, `letters`, `voice_notes`, `events_feed`) to Supabase Realtime.
- You can optionally verify this in **Supabase Dashboard → Database → Replication** (or **Publications → `supabase_realtime`**). Even if Realtime ever disconnects, the app automatically falls back to gentle polling.

### Step 3 (Optional): Turn on phone Web Push notifications
In-app notifications (the header 🔔 bell) and live Realtime updates work immediately with **zero** extra secrets. If you also want phone push notifications:
1. On your laptop, generate a free VAPID key pair once:
   ```bash
   npx web-push generate-vapid-keys
   ```
   This prints a **Public Key** and a **Private Key**.
2. In **Supabase Dashboard → Edge Functions → Secrets**, add three secrets:
   - `VAPID_PUBLIC_KEY` = the Public Key
   - `VAPID_PRIVATE_KEY` = the Private Key
   - `VAPID_SUBJECT` = `mailto:your-email@example.com` (any contact email)
3. Deploy the new `send-push` Edge Function:
   - **Via Dashboard:** open **Edge Functions → Deploy a new function → Via Editor**, name it `send-push`, paste `supabase/functions/send-push/index.ts`, leave **Verify JWT** ON, and click **Deploy**.
   - **Or via CLI:** `supabase functions deploy send-push`
4. Add `VITE_VAPID_PUBLIC_KEY=<your Public Key>` to:
   - your local `.env` file, and
   - your GitHub repo **Settings → Secrets and variables → Actions → New repository secret** (named `VITE_VAPID_PUBLIC_KEY`).
5. On iPhone/iPad (iOS 16.4+), open the site in Safari, tap **Share → Add to Home Screen**, open it from the Home Screen icon, and tap **Turn on push on this device** in **Settings → Notifications**.

### Step 4: Commit & push to GitHub Pages
```bash
git add .
git commit -m "v0.5.0 - Phase 5 Reach Out, Notifications, and Realtime"
git push
```
Wait for the green tick in **GitHub Actions → Deploy to GitHub Pages**, then open your live site and confirm **Settings → About** shows **Version 0.5.0**.

## Manual Steps Required for Version 0.5.10 (Phase 5 Audit, Polish & Experience Upgrades)

Follow these steps in order after pulling the `v0.5.10` changes. No active data is deleted; existing push subscriptions are automatically migrated to the new owner-only `public.push_subscriptions` table.

### Step 1: Check which migrations (`0010`–`0015`) are applied on your live Supabase project
Run this read-only check in **Supabase Dashboard → SQL Editor → New query**:
```sql
select
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'promises_cleanup_events_trg') as has_0011,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'get_corner_snapshot') as has_0014,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'mark_voice_note_played') as has_0015;
```
Run any missing migrations in order (`0010` → `0011` → `0012` → `0013` → `0014` → `0015`) in **SQL Editor → New query → Run** (choose **"Run with RLS"**). Each file runs in a single atomic transaction. **Never** run `supabase/reset_before_launch.sql` on a live database.

### Step 2: Deploy / redeploy Edge Functions
Three Edge Functions need to be deployed (they share `supabase/functions/_shared/webpush.ts`):
1. **`send-push`** (`supabase/functions/send-push/index.ts`, **Verify JWT: ON**): reads/prunes `public.push_subscriptions`, enforces Web Push host allow-list, and removes silent dismiss pushes.
2. **`cleanup-selfies`** (`supabase/functions/cleanup-selfies/index.ts`, **Verify JWT: OFF**, uses `CLEANUP_SECRET`): table-driven orphan sweep now also cleans orphaned `voice/` clips and `memories/letters/` photos (>24h).
3. **`notify-due`** (NEW — `supabase/functions/notify-due/index.ts`, **Verify JWT: OFF**, uses `CLEANUP_SECRET` + existing `VAPID_*` secrets): sends spoiler-free due-time push alerts for delayed letters and Phase 6 time capsules while respecting quiet hours.

**Via Supabase CLI:**
```bash
supabase functions deploy send-push
supabase functions deploy cleanup-selfies --no-verify-jwt
supabase functions deploy notify-due --no-verify-jwt
```

### Step 3: Schedule the `notify-due` cron job (every 5 minutes)
Open `supabase/cron.sql`, replace `YOUR_PROJECT_URL`, `YOUR_ANON_KEY`, and `YOUR_CLEANUP_WORD`, and run the `notify-due-every-5m` `cron.schedule(...)` block in **Supabase Dashboard → SQL Editor** (keep your existing `cleanup-selfies-hourly` job).

### Step 4: Push to GitHub Pages & verify on real devices
1. Commit and push to `main`. Wait for **Deploy to GitHub Pages** (runs `lint`, `typecheck:functions`, `test`, `build`).
2. Confirm **Settings → About** shows **Version 0.5.10** (and no "database update waiting" banner).
3. On iOS Safari (Home Screen PWA) and Android Chrome: re-verify **Settings → Notifications → Send test push**, tap a notification to confirm in-app navigation without a full page reload, and test Hold-to-Hug, Wax-Seal + Postmark letters, Open Together presence, and Voice Note cassette playback.

## What works today (Phase 5)
- Sign-in, private two-person access, "this corner is private" screen for anyone else
- Pastel design system, day and night modes, mobile bottom bar, desktop nav, Ctrl/Cmd+K jump menu
- Home: an illustrated, softly animated town (clouds, sun and moon, stars at night, season particles, a wandering puppy wearing equipped accessories that sleeps late at night). Each building opens its module. On phones it becomes a sky header and bubble cards.
- Today ribbon (mood, selfie, question, feed the puppy, surprise box), mood orbs with faces, "right now" feed (feelings, care packages, confirmed selfies, pet meals, room unlocks, promises, voice notes), badges and the quick-action heart
- **Mood & Weather:** Check-in Orb, Our Weather + 8-week history, Battery Meter, and Comfort Menu with care packages
- **Daily Notes:** Sweet Things & Little Wishes (with photos, drafts, statuses and table view), Gratitude Jar, Question of the Day (160 seeded questions), and Weekly Review
- **Show Up:** Today's Booth (uncompressed selfies, 24-hour countdown, two-sided reveal, confirm/retry with reaction stickers & notes, Save to device), Faces Over Time (monthly calendar + this day last month), Streaks & Grace (1 automatic grace day per week)
- **Our Little World:** Pet Corner (live stats, cuddle, snack, treat-catching mini-game, tuck in, inline rename, automatic accessory unlocks), The Room (illustrated scene with 7 automatic milestone decorations — no shop), Season & Weather window (with optional opt-in Open-Meteo live weather)
- **Reach Out:** Send a Feeling (7 tactile buttons + live floating arrival overlay + seen status), Little Promises (redeemable coupon cards with starter presets, optional expiry, fulfilled stamp), Mailbox (delayed letters with 5 stationery themes, Caveat handwriting, sealed countdowns, compressed photo attachments), Voice Note Drawer (60-second in-browser recorder with Safari/Chrome codec detection, audio file fallback, on-demand playback, favourites)
- **Notifications & Realtime:** Always-on header notification bell, per-type preferences + timezone-aware quiet hours, optional Web Push (`public/sw.js` + `send-push` Edge Function) with iPhone/Android Add to Home Screen guide, and a single live Supabase Realtime channel with automatic polling fallback
- **Central server-side Stars & Unlocks engine** (`0005` + `0008` + `0009`, idempotent `star_ledger` with timezone-aware daily caps + automatic milestone unlocks + safe Goals Garden water hook)
- Settings: your name, a nickname for each other, Show Up pose prompt toggle, notifications & quiet hours, change your password, help the other person back in, theme
- Full database with privacy rules, private storage buckets, 24-hour selfie rules and hourly cleanup

Not built yet: Time Capsule & Memories (Phase 6), Play Together & Adventures & Dreams (Phase 7), Surprises & Rewards tabs, export ZIP, and offline PWA shell (Phase 8).
