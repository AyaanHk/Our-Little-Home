# Our Little Corner

A tiny private website for two. React + Vite + Tailwind on the front, Supabase for the database, sign-in and storage, GitHub Pages for hosting. Everything here runs on free plans.

> **Build status:** Phase 3 of 8 done (version 0.3.0): foundation, nicknames and passwords, the illustrated home town, Mood & Weather, and Daily Notes. See "What works today" at the bottom.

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
   - **Started over / ran an older version?** If you have saved nothing real yet, first run `supabase/reset_before_launch.sql` (it wipes everything the setup created but keeps your two sign-in accounts), then run `0001_init.sql` again. Never run the reset once you're really using the site.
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
6. The **Keep Supabase awake** action pokes the database every 3 days so the free project never pauses.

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
`supabase/tests/rls_test.sql` checks the privacy rules: strangers see nothing, answers and weekly reviews stay hidden until both have submitted (and become final once revealed), letters and capsules stay sealed, draft wishes stay private and shared wishes cannot revert to drafts, wish status changes go through `set_wish_status`, care packages cannot be altered by the receiver, mood check-ins merge safely and reject out-of-range days, selfies reveal only after you post yours, the 24-hour life can't be extended, and expired photos can't be opened. It was run against PostgreSQL with Supabase's `auth` and `storage` parts stubbed, both with and without automatic table grants, and every check passed. Re-run it against your real project only on a throwaway copy, never on the live one.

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

## What works today (Phase 3)
- Sign-in, private two-person access, "this corner is private" screen for anyone else
- Pastel design system, day and night modes, mobile bottom bar, desktop nav, Ctrl/Cmd+K jump menu
- Home: an illustrated, softly animated town (clouds, sun and moon, stars at night, season particles, a wandering puppy that sleeps late at night). Each building opens its module. On phones it becomes a sky header and bubble cards.
- Today ribbon (mood, selfie, question, feed the puppy, surprise box), mood orbs with faces, "right now" feed (including care packages), badges and the quick-action heart
- **Mood & Weather:** Check-in Orb, Our Weather + 8-week history, Battery Meter, and Comfort Menu with care packages
- **Daily Notes:** Sweet Things & Little Wishes (with photos, drafts, statuses and table view), Gratitude Jar, Question of the Day (160 seeded questions), and Weekly Review
- Settings: your name, a nickname for each other, change your password, help the other person back in, theme
- Full database with privacy rules, private storage buckets, 24-hour selfie rules and hourly cleanup
- Selfie and photo handling code (uncompressed selfies, save to phone, countdown), unit tested

Not built yet: Show Up (selfie booth), Our Little World (pet and room), stars/streaks/badges engine, Play Together, Adventures & Dreams, Reach Out (feelings, promises, mailbox, voice drawer), Time Capsule & Memories, Surprises & Rewards, notifications, realtime, offline mode and export.
