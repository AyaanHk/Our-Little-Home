# PROJECT SPEC: "Our Little Corner" (private two-person website)

> **How to use this file:** The user will upload this document in a new chat and say something like "build this." the ai model should treat this file as the complete brief. Do not ask the user to re-explain the idea. Ask only the short list of questions in **Section 2**, then build, test, and deliver as described in Sections 14 to 17.

---

## 1. What this project is

A **private, installable web app** (works in the browser and can be added to the phone's home screen) for exactly **two people**: the user and his girlfriend. It is a cute, interactive space they open daily to check in on each other and keep a lasting record of their time together.

It is **not** a public website and **not** a generic dating or relationship app. It is a small, personal, habit-forming "world" built from modules, each with submodules, wrapped in a soft, cozy, low-key romantic theme.

**Core goals**
1. Build a daily habit of checking in (mood, selfie, question, notes).
2. Log what each person finds sweet, and what they wish could be better, in a gentle way.
3. Make it fun and interactive (shared pet, games, surprises), not just logs.
4. Keep memories forever (nothing is lost between visits or devices).
5. Look and feel cute, sweet and romantic without "couple" or "dating" language.
6. Work flawlessly on phones and laptops.
7. Be accessible **only** to the two of them.

---S

## 2. Questions to ask the user at the start (keep it to one short message)

Ask these together, then build. Use sensible defaults if the user says "you decide."

1. **Display names / nicknames** for both people (used in the UI).
2. **The date to count from** (for "days together" style counters, shown softly as "days of us" or similar).
3. **Mascot / pet species**: bunny, cat, bear, or cloud (default: bunny).
4. **Time zones**: are they in the same time zone? (Store a time zone per person regardless.)
5. **Does the user already have accounts** on GitHub and Supabase? (If not, give step-by-step setup in the deploy guide. The user is a beginner at deploying.)

---

## 3. Hard rules and decisions already made by the user

**Included:** every module in Section 7.

**Explicitly excluded (do NOT build):**
- ❌ Inside Jokes Dictionary
- ❌ Furniture Shop (no shopping UI of any kind; decorations unlock automatically through milestones instead)

**Language rule:** The UI copy must **not** contain words that scream "couple" or "dating." Avoid: *couple, dating, date night, boyfriend, girlfriend, partner, relationship, romantic, lovers, soulmate*. Use soft, cozy words instead (*us, our, little, tiny, cozy, sweet, together, you and me, our corner*). A word like "love" or ❤️ may appear sparingly in tiny touches, but never as branding.

**Other firm requirements from the user:**
- Theme: very cutesy, sweet, romantic but low-key.
- A cutesy font and a cute color palette (specified in Section 5).
- A custom, interactive, appealing homepage (specified in Section 6).
- All modules and submodules **cleanly grouped and easy to reach**.
- **Private to the two of them** (login required, no public sign-up).
- **Permanent storage**: everything they add persists across sessions, devices and visits.
- **Flawless on mobile and desktop**, keeping the theme on both.
- **Debug and test everything** before delivering (Section 16).

---

## 4. Recommended tech stack and hosting (with reasons)

### 4.1 Recommended

| Layer | Choice | Why |
|---|---|---|
| Frontend | **React + Vite + TypeScript**, **Tailwind CSS**, **Framer Motion** for animation | Fast, mobile-friendly, great for animated, interactive UI |
| Backend / database / auth / file storage | **Supabase** (Postgres, Auth, Storage, Realtime) | One service gives accounts, a permanent database, private photo and voice storage, and live updates |
| Hosting (frontend) | **Cloudflare Pages** (alternatives: Netlify or Vercel) | Free static hosting, always on, no sleeping or spin-down |
| App format | **PWA** (installable, offline shell, web push) | Feels like an app on the phone; supports notifications |

### 4.2 How privacy is enforced (important)

"Private" must be enforced by the **database**, not only by hiding pages.
- **Disable public sign-ups** in Supabase Auth. Create exactly **two** accounts (email and password), one for each person.
- Turn on **Row Level Security (RLS)** on **every** table. Every policy must only allow users whose `auth.uid()` exists in the `profiles` table (which will contain exactly two rows).
- Storage buckets (photos, voice notes) are **private**. Serve files only through **signed URLs** with short expiry.
- Add `<meta name="robots" content="noindex,nofollow">` and a `robots.txt` that disallows everything.
- The whole app sits behind a login screen. Use persistent sessions ("stay signed in") so they are not logged out constantly.
- No third-party analytics or trackers.

### 4.3 About persistence and "will my data disappear?"

Data is stored in Supabase Postgres and Storage, so it **survives** page reloads, new devices and redeploys. Known free-tier realities (verified against current Supabase and Render documentation while writing this spec; **re-check at build time**, since limits change):

- **Supabase Free plan:** projects with too little activity over a week are **paused** (they can be restored, but it is an annoyance). Free tier includes roughly 500 MB database, 1 GB file storage, 5 GB bandwidth, and **no automatic backups**. The paid Pro plan (about $25/month) removes pausing and adds backups.
  - **Mitigation to build in:** (a) daily use naturally keeps it active; (b) include an optional **GitHub Actions scheduled "keep-alive" ping** (a small workflow that queries the database every few days); (c) include an in-app **"Export everything"** button (Section 12) so they can back up their data themselves; (d) tell the user plainly that Pro is the upgrade path if they want zero pausing risk and built-in backups.
  - **Photo budget:** compress all uploaded images client-side to WebP, max about 1600 px on the long edge, target under 300 KB. Cap voice notes at 60 seconds. This keeps 1 GB going for a long time.
- **Render (the user asked about it):** works, but is a weaker fit on free plans. Free web services **spin down after about 15 minutes idle** and take about a minute to wake, their **local filesystem is wiped** on restart or redeploy (so uploaded photos would be lost), and **free Postgres databases expire 30 days after creation** (with a 14-day grace period, then deleted). Not suitable for permanent storage on the free tier. Mention this to the user briefly and move on with the recommended stack.
- **Other options to mention only if asked:** Firebase (Auth + Firestore + Hosting, check current plan requirements for file storage), or Neon for a database that does not pause for a week.

### 4.4 Private-site alternatives (one line each, mention only if asked)
- Same stack with an extra hosting-level password (Cloudflare Access can restrict a site to two email addresses) as a second lock.

---

## 5. Visual design system

### 5.1 Vibe
Soft, cozy, storybook-like. Rounded everything, gentle shadows, pastel gradients, tiny sparkles, hand-drawn-feeling icons. Think "pastel stationery and a cozy bedroom," not "wedding website." No harsh black, no sharp corners.

### 5.2 Fonts (Google Fonts, with fallbacks)
- **Headings / buttons:** `Fredoka` (rounded, bubbly), fallback `"Baloo 2", system-ui, sans-serif`
- **Body text:** `Nunito` (soft, very readable), fallback `system-ui, sans-serif`
- **Handwritten accents** (letters, captions, sticky notes): `Caveat`, fallback `cursive`
- Self-host the fonts or use `font-display: swap` so text never flashes invisible.

### 5.3 Color palette (CSS variables; define all of them)

| Token | Hex | Use |
|---|---|---|
| `--cream` | `#FFF8F0` | page background (light mode) |
| `--blush` | `#FFD6E0` | primary soft pink, cards |
| `--rose` | `#F4A6BC` | borders, highlights |
| `--berry` | `#E8799A` | primary buttons, key accents |
| `--lavender` | `#E4D9FF` | secondary cards |
| `--periwinkle` | `#B9B4F5` | secondary accents |
| `--butter` | `#FFF1B8` | sticky notes, stars |
| `--peach` | `#FFD9C0` | warm accents |
| `--mint` | `#D4F1E4` | success, "done" states |
| `--sky` | `#CFE8FF` | weather and calm accents |
| `--plum` | `#5B4466` | main text (never pure black) |
| `--plum-soft` | `#8A7394` | secondary text |

- **Dark ("night") mode:** deep plum background `#2B2234`, cards `#3A2F47`, text `#F6EAF2`, same pastel accents slightly desaturated. Follow the system setting, plus a manual moon/sun toggle. The user's theme choice is saved.
- Ensure text contrast meets WCAG AA (adjust `--plum` weights on pastel backgrounds if needed).

### 5.4 Shapes, motion and sound
- Corner radius 20 to 28 px on cards; fully rounded pill buttons and tabs.
- Soft layered shadows with a pink tint (e.g. `0 8px 24px rgba(232,121,154,.18)`).
- Micro-interactions: buttons squish slightly on press; hearts and sparkles float up on success; cards bob gently on hover or tap; page transitions are soft fades or slides.
- **Respect `prefers-reduced-motion`**: replace animations with simple fades.
- Optional tiny, soft sound effects (a gentle "pop" or chime), **off by default**, toggle in settings. Never autoplay anything loud.
- Emojis may be used as icons, but prefer a consistent custom SVG icon set where practical. Use one style throughout.

---

## 6. Homepage design ("Our Little Town")

The homepage is an **illustrated, softly animated pastel town** where each module is a small building or landmark. It must be cute at first glance and instantly useful.

### 6.1 Desktop layout
- **Top bar:** site name (default "Our Little Corner"), small greeting ("Good morning, {name} ☁️"), both people's **mood orbs** side by side, a soft **days-of-us counter**, theme toggle and settings.
- **Hero area:** a horizontally framed SVG town illustration with gentle parallax. Drifting clouds, twinkling stars (at night mode), fluttering petals or snow depending on season. The **mascot/pet** wanders in the scene and reacts (waves, sleeps, bounces) based on today's state.
- **Buildings (clickable, each with a hover tooltip and a small badge for new items):**
  - 🌸 Cottage → **Daily Notes**
  - 📸 Photo Booth → **Show Up**
  - 🏡 Treehouse → **Our Little World** (pet and room)
  - 🎮 Arcade tent → **Play Together**
  - 🗺️ Lighthouse / map pin → **Adventures & Dreams**
  - 💌 Mailbox → **Reach Out**
  - 🔮 Little observatory or music box → **Time Capsule & Memories**
  - 🌤️ Weather vane → **Mood & Weather**
  - 🎁 Gift balloon → **Surprises & Rewards**
- **"Today" ribbon** under the hero: a row of cute checklist chips that tick off when done:
  `Mood ☁️ · Selfie 📸 · Question 💭 · Feed {pet} 🍓 · Surprise box 🎁`
  Both people's progress is visible (two small avatars per chip).
- **"Right now" feed (small):** latest happenings ("{name} sent you a hug 🤗", "A letter arrives tomorrow ✉️", "New capsule unlocks in 3 days").

### 6.2 Mobile layout (not just a shrunken desktop)
- The town becomes a **vertical, scrollable illustrated path** or a **2-column grid of bubble cards** with the town sky and mascot as a header. Whichever is chosen, tap targets are at least 44 px.
- **Bottom navigation bar** (thumb-friendly, rounded, floating): `Home · Today · Reach Out · Memories · More`. "More" opens the full module list.
- A **floating action button** (a small heart or star) opens quick actions: *send a feeling, add a note, post today's selfie.*
- Pull-to-refresh feel; no horizontal scrolling anywhere; safe-area insets respected (notches, home indicators).

### 6.3 Navigation inside modules
- Each module page has: a cute header banner, **pill tabs for its submodules**, and a back button.
- Breadcrumb or title always shows where you are. Modules are accessible from the homepage, the bottom nav ("More"), and a **global search / jump menu** (desktop: `Ctrl/Cmd+K`).

---

## 7. Modules and submodules (complete list)

Use soft, non-"couple" names. Suggested display names are given; behaviour is what matters.

### 7.1 🌸 Daily Notes (the log module)
1. **Sweet Things & Little Wishes (the log table).** One shared log where each entry has: author, date, **type** (`sweet 💗` = something nice/good about the other person, or `wish 🌱` = something that bothered me / I wish could be better), the text, and optional photo. Two views: **cards** (default, cute) and **table** (sortable and filterable by author, type, date, tag, status).
   - Wishes are written softly: the form prompt says "Something I'd love a little more of…" and has a tag: `tiny`, `medium`, `let's talk`. Wishes have a status (`open` → `talked about` → `resolved`) and a cute **"resolved" stamp** animation. Sweet things never need a status.
   - Entries about the other person are visible to both. (Optional private-draft toggle: a wish can be saved as a **draft only I can see** until I choose to share it.)
2. **Gratitude Jar.** A jar illustration. Each sweet entry (and any quick "thank you" note) drops in as a glowing star or paper heart. Tap the jar to pull out a **random old memory**. Jar fills visually over time.
3. **Question of the Day.** One question per day from a curated bank (gentle, fun, deep mix; at least 150 questions seeded; user can add their own). Answers are **hidden until both have answered**, then reveal together with a little animation. Past questions and both answers live in an archive.
4. **Weekly Review (Sundays).** Same three prompts for both: *a high, a low, something I want next week.* Hidden until both submit, then revealed together. Archive of past weeks.

### 7.2 📸 Show Up (daily selfie check-in)
Flow:
1. Each person uploads or takes a **selfie once per day**. A **"pose of the day"** prompt (e.g. "sleepy face," "hold up something blue," "peace sign with today's date written on paper") makes old or random photos harder to reuse. User can skip the pose prompt in settings.
2. The other person gets a notification and sees it in a **pending tray**.
3. They tap **✔ Confirmed** ("it's really you, today") or **↻ Try again** ("blurry / not today / not you"), with an optional reaction sticker and one-line comment.
4. **Two-sided reveal:** you cannot view their selfie until you have posted yours.
5. Confirmed selfies give the **daily reward** and feed the other modules.

**Submodules**
- **Today's Booth:** upload, preview, retake, pending/confirmed status.
- **Faces Over Time:** calendar grid of confirmed selfies (tap a day to enlarge) and a "this day last month" strip.
- **Streaks & Grace:** the shared **Show Up streak** counts days where **both** are confirmed. It is **forgiving**: one automatic **grace day** per week, and a missed day shows "we'll pick it back up 🌱," never a harsh "streak broken" message.
- Image validation: must be a camera image or an uploaded image file; compress; reject non-image files; accept iPhone HEIC by converting to JPEG/WebP client-side. Basic checks only; the human confirmation is the real verification. (No face-recognition or biometric processing; the other person is the verifier.)

**What a confirmed selfie triggers** (the cross-module links):
- Feeds the **pet** its daily meal (needs both people's confirmed selfies that day).
- Adds a **water drop to the Goals Garden** plants.
- Adds to the **Show Up streak** and earns **stars** (Section 7.9).
- Adds the photo to **Faces Over Time** (and optionally to the Photo Corkboard).

### 7.3 🏡 Our Little World (shared pet and room)
- **Pet Corner:** a shared pet (species chosen at setup; also acts as the site mascot). Name it together. Stats: *fullness, sleepiness, happiness, level.* Daily actions: **feed** (auto when both selfies are confirmed, or manually with "snacks" earned), **pet/cuddle** (tap animation), **play** (tiny mini-game), **sleep** (night mode lullaby animation).
  - **Never dies or suffers.** If neglected for days it becomes "sleepy" and "waiting for you," with cute sad-sleepy animations, never guilt-trip language. Returning cheers it up.
- **The Room:** a cozy scene that shows the pet's room. **No shop.** Decorations and items **unlock automatically** through milestones (streaks, levels, badges, anniversaries). Seasons change the room: fairy lights in winter, petals in spring, etc., and it follows the real calendar.
- **Season & Weather Scene:** the room window shows the real time of day and season (and optionally real weather if both consent to a location; location is optional and off by default).

### 7.4 🎮 Play Together
1. **Know-Me Quiz ("How well do you know me?").** Each person answers questions **about the other**, then the real answers are revealed side by side. Scoring, heart or star rewards, categories (favorites, memories, "what would I do," silly). Custom questions allowed. Hidden-until-both logic applies.
2. **Co-op Puzzles.** Each person sees **half of a clue or picture** (e.g. two halves of a jigsaw or riddle) and must describe it to the other (via a built-in chat bubble). A small set of seeded puzzles plus a way to add more.
3. **This or That.** Swipe through "would you rather / this or that" pairs. When both choose the same option: heart burst and a "match" counter. Mismatches are shown with a funny reaction. Both can add custom pairs.
4. **Us Trivia.** Questions **auto-built from their own data** (timeline events, bucket list, favorites). Example: "Where was our first call?" Multiple choice, scored, replayable.

### 7.5 🗺️ Adventures & Dreams
1. **Bucket List Map.** A stylized map with pins for places they want to go. Add a place (name, optional coordinates or searchable text, note). Pins show a "visited" stamp once done, with date, photo and notes. Offline-friendly: use a lightweight vector or simple stylized map (do not require a paid maps key; use free OpenStreetMap-based tiles or a custom SVG world map).
2. **Adventure Wheel (idea spinner).** A spin wheel of ideas both can add. Categories (cozy, outdoors, food, creative, long-distance-friendly). Filter by category or "long-distance-friendly." After doing one: mark **"we did this!"**, add photos, and both give 1 to 5 hearts. A "done" list shows history and average ratings.
3. **Goals Garden.** Shared goals shown as **plants**. Each goal has a target and progress; plants grow through stages as progress increases. Confirmed selfies and manual check-offs "water" the plants. Completed goals bloom into flowers that stay in the garden permanently.
4. **Secret Wishlist.** Each person keeps a wishlist (things they'd love: gifts, experiences). **Items are hidden from the other person by default** (so surprises stay surprises) and can be revealed individually or by occasion. Mark items as "got it / done."

### 7.6 💌 Reach Out
1. **Send-a-Feeling Buttons.** One-tap sends of: hug 🤗, miss you 💭, proud of you ⭐, thinking of you ☁️, good luck 🍀, kiss 💋 (optional), "call me" 📞. Each plays a unique full-screen or floating animation on the receiver's screen and sends a push notification. The history shows what was sent and whether it was seen.
2. **Little Promises (coupons).** Create redeemable cards ("one free hug," "you pick the movie," "a long call," "breakfast surprise"). Give them to the other person; they tap **redeem**, which notifies the giver. Cards have an optional expiry and a "fulfilled" stamp.
3. **Mailbox (delayed letters).** Write a letter with a chosen **delivery time** (later today, tomorrow morning, a specific date). The letter appears in the other person's mailbox at that time with a mailbox-flag animation and notification. Handwriting font and stationery themes; optional photo attachment.
4. **Voice Note Drawer.** Record a voice note (max 60 s) in-browser and leave it on a shelf. The receiver gets a notification and can replay it anytime. Optional caption. Mark favorites.

### 7.7 🔮 Time Capsule & Memories
1. **Capsule Vault.** Write notes, add a photo, or attach a voice note, then **lock until a chosen date**. A visible **countdown** is shown on the locked capsule (content hidden, genuinely hidden by the database until unlock, not just in the UI). Unlocking triggers a gentle celebration and notification. Can be addressed to the other person, to both, or to your future self.
2. **Timeline Path.** A scrollable path or constellation of milestones (first chat, first call, inside moments, trips). Add events with title, date, emoji, description and photo. Key anniversaries auto-appear.
3. **Photo Corkboard.** A corkboard where photos can be dragged, rotated and pinned, with captions in the handwriting font and sticker decorations. Positions persist. Touch-friendly drag on mobile.
4. **On This Day.** Resurfaces items from the same date in earlier months or years (selfies, notes, timeline events, answers). Shows on the homepage when something exists.

### 7.8 🌤️ Mood & Weather
1. **Check-in Orb.** Each person picks a daily mood by choosing a color and a shape (a little blob, cloud or flower that changes expression) plus an optional one-line note. Both orbs show on the homepage so each can see how the other is doing without asking.
2. **Our Weather (the forecast).** Each person picks "today's weather" (☀️ sunny, ⛅ partly cloudy, ☁️ cloudy, 🌧️ rainy, ⛈️ stormy, 🌈 rainbow, ❄️ snowy). The combined view generates a cute **"forecast for the two of us"** (e.g. "Sunny with a chance of cuddles"), plus a small history chart over weeks.
3. **Battery Meter.** A quick social-energy or stress indicator (0 to 100, shown as a cute battery). The other person sees it so they know when to give space or extra care. Optional one-line "what would help."
4. **Comfort Menu.** Each person keeps a list of "things that help me when I'm down" (a food, a song, a type of message). The other can pick from it and send it as a **care package** (sends a feeling plus a note).

### 7.9 🎁 Surprises & Rewards
1. **Stars (the only currency).** Earned from daily actions (mood, selfie confirmed, question answered, pet fed, notes). Stars **only** drive level-ups and automatic unlocks. There is **no store.**
2. **Unlockables.** Milestones (streaks of 7 / 30 / 100 days, pet levels, 100 days of us, etc.) automatically unlock hidden messages, new room decorations, new pet accessories, new stationery, new themes.
3. **Daily Surprise Box.** One random item per day: a compliment, a memory from their own data, a tiny challenge ("send a silly selfie"), or a fun fact.
4. **Badges.** Cute achievement badges with funny names (e.g. "Night Owl Duo," "Quick Replies," "Garden Keepers"). A badge shelf shows earned and locked badges.

### 7.10 ⚙️ Settings and extras (small but required)
- Profile and nickname, avatar emoji or photo.
- Time zone per person (daily rollover uses each person's own zone).
- Notification preferences (per type, quiet hours).
- Theme: light, night, auto; reduce motion; sound on or off.
- **Export everything** (Section 12), **sign out**, change password.
- "About this corner": version number.

---

## 8. How the modules connect (summary of cross-links)

```
Confirmed selfie ──► feeds Pet ──► Pet level / happiness ──► Stars
        │                               │
        ├──► waters Goals Garden        └──► Unlocks (room items, accessories)
        ├──► Show Up streak ──► Badges / Unlocks
        └──► Faces Over Time ──► On This Day / Corkboard

Daily Question / Weekly Review / Mood orb / Notes ──► Stars ──► Pet + Unlocks
Timeline events + Bucket list + Favorites ──► Us Trivia questions
Sweet Things ──► Gratitude Jar ──► Daily Surprise Box (memory of the day)
Mood orbs + Battery + Weather ──► Homepage mascot behaviour and "Our Weather"
Send-a-Feeling / Letters / Voice notes / Promises ──► Notifications + Right-now feed
Capsules / Letters (scheduled) ──► Unlock events ──► Homepage "Right now" feed
```

Design these as a **central "events" mechanism** (one function or table, e.g. `award_stars(user, reason)` and `emit_event(type, payload)`) so every module's rewards, badges and homepage feed read from the same source. Avoid duplicating reward logic across modules.

---

## 9. Data model (starting point for the SQL migration)

Create a single migration file (`supabase/migrations/0001_init.sql`) with all of this, RLS enabled, and a seed script. Every table has `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()`, and (where relevant) `author_id uuid references auth.users`.

- `profiles` (id = auth user id, display_name, nickname, timezone, avatar, push_subscriptions jsonb, role 'a'|'b')
- `app_settings` (single row: site_name, start_date, pet_species, pet_name, theme defaults)
- `notes` (author_id, kind 'sweet'|'wish', body, tag 'tiny'|'medium'|'lets_talk'|null, status, is_draft, photo_path, resolved_at)
- `gratitude_items` (author_id, body, source_note_id)
- `questions` (id, text, category) · `daily_question_assignments` (date, question_id) · `question_answers` (question_id, author_id, body)
- `weekly_reviews` (week_start, author_id, high, low, next_week, submitted_at)
- `selfies` (author_id, day date, storage_path, pose_prompt, status 'pending'|'confirmed'|'retry', confirmed_by, confirmed_at, reaction, comment)
- `pet_state` (species, name, fullness, happiness, sleepiness, level, xp, last_fed_at, accessories jsonb)
- `room_unlocks` (item_key, unlocked_at)
- `goals` (title, target, progress, plant_type, stage, completed_at)
- `bucket_places` (title, lat, lng, status, visited_on, note, photo_path)
- `adventure_ideas` (title, category, long_distance_ok, status, done_on, rating_a, rating_b, photo_path)
- `wishlist_items` (owner_id, title, link, note, revealed bool, got_it bool)
- `feelings` (from_id, to_id, type, seen_at)
- `promises` (from_id, to_id, title, description, expires_at, redeemed_at)
- `letters` (from_id, to_id, body, photo_path, deliver_at, opened_at)
- `voice_notes` (from_id, to_id, storage_path, duration_s, caption, favorited)
- `capsules` (author_id, to ('a'|'b'|'both'|'self'), body, photo_path, voice_path, unlock_at, opened_at)
- `timeline_events` (title, event_date, emoji, description, photo_path)
- `corkboard_items` (photo_path, caption, x, y, rotation, z, stickers jsonb)
- `moods` (author_id, day, orb_color, orb_shape, note, weather, battery, battery_note)
- `comfort_items` (owner_id, text)
- `quiz_questions` (text, category, created_by) · `quiz_answers` (question_id, about_id, answered_by, answer, guess)
- `this_or_that_pairs` (option_a, option_b, created_by) · `this_or_that_choices` (pair_id, user_id, choice)
- `puzzles` (title, data jsonb, half_a jsonb, half_b jsonb)
- `badges_earned` (badge_key, earned_at)
- `star_ledger` (user_id, amount, reason, ref_table, ref_id)
- `events_feed` (type, actor_id, payload jsonb) → powers the homepage "Right now" feed
- `daily_surprises` (day, kind, content jsonb)

### 9.1 Server-side logic that **must** live in the database (not just the UI)
- **Hidden-until-both reveals** (question answers, weekly reviews, know-me quiz, two-sided selfie reveal): enforce with RLS or `security definer` functions or views so the other person's content is physically unreadable until both have submitted.
- **Capsule and letter locking:** content must not be selectable before `unlock_at` / `deliver_at` (RLS using `now()`).
- **Secret wishlist:** unrevealed items readable only by the owner.
- **Draft wishes:** readable only by the author until shared.
- **Stars, streaks, and pet feeding:** computed in SQL functions or Edge Functions to avoid double-awarding (idempotent via unique constraints on `(user, reason, ref)`).
- **"Day" boundaries:** use each user's stored time zone; the shared streak uses the later of the two to roll over, so neither is penalised by the other's zone.

### 9.2 Storage buckets
`selfies`, `memories` (corkboard, timeline, notes photos), `voice` (voice notes, capsule audio). All private, signed URLs only, per-file size limits, allowed MIME types restricted.

---

## 10. Notifications

- **In-app:** badges on buildings and a notification bell with unread items (always works).
- **Web push (PWA):** for hugs and feelings, selfie pending or confirmed, letter delivered, capsule unlocked, question answered, promise redeemed. Implement with a service worker, VAPID keys and a Supabase Edge Function.
- **Platform notes (tell the user):** on iPhone, push notifications only work after the site is **added to the Home Screen** (iOS 16.4 or later). Include a friendly in-app "install me" helper with steps for iPhone and Android.
- Per-type toggles and **quiet hours** in settings. Never send notifications for trivial actions in a spammy way (batch where sensible).
- Scheduled items (letters, capsules, daily question, reminders): use Supabase scheduled functions (`pg_cron`) or a scheduled Edge Function.

---

## 11. Real-time behaviour

Use Supabase Realtime for: feelings arriving, selfie confirmations, orb and weather updates, the pet reacting, and the Right-now feed, so the other person's actions appear live without refreshing. Fall back gracefully (polling on focus) if realtime disconnects.

---

## 12. Backups and data safety

- **Export everything:** Settings button that downloads a ZIP: JSON (or CSV) of every table plus all photos and voice files. Include a "last exported" reminder in a gentle monthly nudge.
- Soft-delete or "undo" for accidental deletions (e.g. 10-second undo toast) on notes, photos and timeline events.
- Never hard-delete the other person's content; users can only delete their own entries.
- Document how to restore from an export in the README.

---

## 13. Quality, accessibility and performance requirements

- **Responsive** from 320 px to 2560 px wide; test breakpoints at 360, 390, 768, 1024, 1440. No horizontal scroll, no overlapping or clipped elements, no tiny tap targets (min 44 px).
- **PWA:** manifest with cute icon set (maskable), splash colors matching the theme, offline shell with a friendly "you're offline, sweet things are saved and will sync" screen. Queue writes made offline and sync them when back online where feasible.
- **Performance:** Lighthouse targets of 90+ on Performance and Accessibility, 100 on Best Practices where feasible. Lazy-load images and heavy modules, route-level code splitting, image thumbnails for grids, skeleton loaders (cute ones).
- **Accessibility:** semantic HTML, labels on all inputs, focus rings, keyboard navigation, `aria-live` for reveals and notifications, alt text for key images, contrast AA, reduced motion respected, no information conveyed by color alone (e.g. weather also has icon and text).
- **Empty states:** every list has a cute empty state with the mascot and a gentle prompt.
- **Errors:** friendly, specific messages ("couldn't save that, trying again"), never raw stack traces. Retry buttons.
- **Safe-area and iOS quirks:** `viewport-fit=cover`, `100dvh` not `100vh`, no 300 ms tap delay, prevent input zoom (font-size at least 16 px on inputs), handle the iOS keyboard covering fixed bars.
- **Security:** RLS everywhere, signed URLs, no secrets in the client (only the public anon key), env vars documented, input sanitised, file type and size validation, rate-limit sensitive actions, strong password requirement and session persistence.

---

## 14. Repository structure and deliverables

Deliver as a single project folder (and as a downloadable zip):

```
our-little-corner/
├─ README.md                 ← setup + deploy guide in plain language for a beginner
├─ .env.example              ← all variables, with comments
├─ package.json, vite.config.ts, tailwind.config.ts, tsconfig.json
├─ public/                   ← icons, manifest, robots.txt, service worker
├─ src/
│  ├─ app/                   ← routing, layout, providers
│  ├─ components/            ← shared cute UI (buttons, cards, tabs, modals, orbs, jar…)
│  ├─ modules/
│  │   ├─ daily-notes/  show-up/  our-little-world/  play-together/
│  │   ├─ adventures/   reach-out/  memories/  mood-weather/  surprises/  settings/
│  ├─ lib/                   ← supabase client, events/stars, time utils, image compression
│  ├─ styles/                ← tokens (CSS variables), globals
│  └─ assets/                ← illustrations (SVG), sounds (optional), seed data
├─ supabase/
│  ├─ migrations/0001_init.sql   ← tables + RLS + functions
│  ├─ seed.sql                   ← questions, quiz, this-or-that, puzzles, badges, surprises
│  └─ functions/                 ← edge functions (push, scheduled jobs)
├─ .github/workflows/keepalive.yml  ← optional Supabase keep-alive ping
└─ tests/                    ← unit + e2e (Playwright) tests
```

**README must include, in plain beginner language and in order:**
1. What you need (a computer, free accounts: GitHub, Supabase, Cloudflare Pages / Netlify / Vercel).
2. Create the Supabase project; **turn off public sign-ups**; create the **two user accounts**; run `0001_init.sql` and `seed.sql`; create the three private storage buckets; copy the URL and anon key.
3. Fill `.env` from `.env.example`.
4. Run locally (`npm install`, `npm run dev`).
5. Deploy to Cloudflare Pages (or Netlify / Vercel) with environment variables.
6. Add the app to the phone's home screen (iPhone and Android steps) and enable notifications.
7. How to back up (Export) and how to restore.
8. How to change names, dates, questions, colors.
9. Troubleshooting (login problems, paused project, photos not uploading).
10. Free-tier limits and the upgrade path (Section 4.3).

---

## 15. Build order (suggested phases)

1. Project scaffold, design tokens, fonts, layout shell, bottom nav and desktop nav, **login + RLS + two-user setup**.
2. Homepage (town illustration, Today ribbon, orbs, mascot).
3. **Mood & Weather** (orbs, weather, battery, comfort menu) and **Daily Notes** (log, jar, question of the day, weekly review).
4. **Show Up** (selfies and confirmation) + **events/stars engine** + **Our Little World** (pet, room, unlocks).
5. **Reach Out** (feelings, promises, mailbox, voice drawer) + notifications + realtime.
6. **Time Capsule & Memories** (vault, timeline, corkboard, on this day).
7. **Play Together** and **Adventures & Dreams**.
8. **Surprises & Rewards** (badges, daily box, unlocks), settings, export, PWA polish.
9. Full QA pass (Section 16), fixes, README, deliver.

If the build is too large for a single response, build phase by phase, **testing each phase before moving on**, and tell the user clearly what is done and what remains. Never present unfinished work as finished.

---

## 16. Testing and debugging checklist (mandatory before delivering)

the ai model must **actually run** these (build, lint, tests, automated browser checks) wherever the environment allows, and state honestly anything that could not be verified (for example anything needing the user's real Supabase project or real phone push).

**Build and code health**
- [ ] `npm run build` succeeds with zero errors; TypeScript strict passes; ESLint passes; no console errors or warnings in dev or production build.
- [ ] No unused dependencies; no secrets committed; `.env.example` complete.

**Functional (each module and submodule)**
- [ ] Every feature in Section 7 works end to end: create, read, update, delete (where allowed), persist after reload, persist after sign out and in, appear for the other person.
- [ ] Hidden-until-both reveals cannot be bypassed (try reading via the API as the other user).
- [ ] Capsule and letter content is unreadable before unlock or delivery time (test via direct API calls).
- [ ] Streak, grace-day, star and pet-feeding logic: test edge cases (midnight rollover, different time zones, double-submits, missed days, retry after "try again").
- [ ] Selfie flow: upload, compress, pending, confirm, retry, two-sided reveal; HEIC image; very large image; wrong file type.
- [ ] Voice notes: record, stop, replay on iOS Safari and Chrome (permission denied handled gracefully).
- [ ] Offline and flaky network: friendly states, queued writes sync, no duplicate entries.
- [ ] Export produces a valid ZIP with all data and files.

**Security and privacy**
- [ ] Sign-ups are disabled; unauthenticated users see only the login screen and receive no data (verify by calling the API with the anon key alone: every table returns nothing).
- [ ] A third (test) user, if one could somehow exist, is blocked by RLS.
- [ ] Storage files are not accessible without a signed URL.
- [ ] `robots.txt` and `noindex` present; no analytics or trackers.

**Responsive and visual**
- [ ] Automated screenshots (Playwright) at 360, 390, 768, 1024, 1440 px for the homepage and every module page, in light and night modes; check for overflow, overlap, clipped text, broken images.
- [ ] Tested in Chrome, Safari (including iOS Safari behaviour as far as possible, e.g. `100dvh`, safe areas, input zoom) and Firefox.
- [ ] Theme consistent everywhere: fonts load, palette used correctly, rounded shapes, no default browser-styled controls.

**Accessibility and performance**
- [ ] Lighthouse run on mobile and desktop; fix issues until targets in Section 13 are met or report exceptions honestly.
- [ ] Keyboard-only navigation works; reduced-motion mode works; contrast checked.

**Content and copy**
- [ ] Search all UI strings for banned words (Section 3: *couple, dating, boyfriend, girlfriend, partner, relationship, romantic, soulmate*) and replace them.
- [ ] Seed content is warm, kind and appropriate; no placeholder "lorem ipsum" anywhere.

**Final**
- [ ] Fresh install test: follow the README from scratch on a clean checkout to confirm the instructions actually work.

---

## 17. How the model should deliver and communicate

1. Ask the Section 2 questions once, then proceed.
2. Build phase by phase, testing as described. Fix bugs before presenting.
3. Deliver the zip/folder plus a **short, honest summary**: what was built, what was tested and how, what could not be verified without the user's real accounts (Supabase project, real devices, push notifications), and any known limitations.
4. Give the user a **tiny "first 15 minutes" checklist** to get online (accounts, run migration, deploy, install on phones).
5. Keep the tone warm and simple; the user is not an experienced deployer. No jargon without a one-line explanation.
6. Do not add features that were excluded (Inside Jokes Dictionary, Furniture Shop). Suggest additions only after delivering the full spec, as optional extras.

---

## 18. Optional polish ideas (only after the core is done and tested)

- A one-time **onboarding tour** with the mascot.
- **Seasonal events** (cozy winter, spring blossoms, a soft birthday mode) that auto-switch the homepage scene.
- **Anniversary mode:** on special dates the town fills with floating balloons and a hidden message unlocks.
- **Shared playlist shelf** (links only, no streaming-service integration needed).
- **"Our Year in Review"** auto-generated yearly recap from their own data (selfie mosaic, most-used feelings, goals completed, favorite answers).
- **Widget-style quick-add** shortcuts on the phone home screen (PWA shortcuts).
- **Gentle "nudge" mode:** if one person has not checked in by evening, the other can send a soft "thinking of you" prompt rather than any automatic alert.

---

*End of spec. Version 1.0.*
