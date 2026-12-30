# Changes — Version 1.0.0 (Full Audit Release — All Stages Complete)

- **Migrations `0038` through `0044`:** Verified idempotent across all 7 PGlite checks (`Mode A x2`, `Mode B x2`, `Idempotency 2x`, `Upgrade 0033->latest`, `Reset full rebuild`).
- **Trust & Core Fixes (`C-01`–`C-13`, `T-04`):** Year in Review unfinished-year guard, badge celebration order, promise banner confirm, Home memory quote parsing, star reason labels, warm human copy & American spelling, single pet name default, Hold Hands heartbeat, private `corner-live` Realtime channel, persistent drafts, accurate recaps, While You Were Away human labels, quiz verdict RPC, notification parity & push throttling, fixed-clock timezone tests.
- **Look, Love & Special Dates (`UI-01`–`UI-11`, `UI-15`–`UI-17`, `CP-01`–`CP-07`, `N-01`, `N-02`, `R-03`, `R-04`, `R-06`, `R-10`, `S-06`, `S-07`, `S-10`, `S-14`, `S-15`, `S-24`):** Paper depth tokens across all 13 Day & Night themes (WCAG AA >= 4.5:1), button family & CuteSwitch, desktop layout & sticky Us panel, phone Home polish & customizable bottom bar, real-time sky gradients, content packs, unified check-in sheet, romantic questions & reviews, moods that answer back, custom feelings & overlays, `Our Dates`, milestones, Next Visit countdown with dual clocks, seasonal moments, and `<LoveBurst />` celebrations.
- **Memories & Together (`N-03`–`N-08`, `UI-12`, `UI-13`, `R-05`, `R-11`, `S-04`, `S-11`–`S-13`, `S-16`, `S-17`, `S-21`, `S-22`, `S-25`–`S-27`, `S-30`–`S-40`):** DB-enforced `reactions` + private Favorites shelf, `"Open when…"` sealed letters, envelope shelf, ticket-mask promises, real voice waveform peaks, dual opt-in Photo Booth strips, EXIF-stripping 2048px selfies, Timeline 30d edit + `other_side`, Corkboard washi tape + slideshow, On This Day expansion, Date Planner + `.ics` export, Bucket List editing/clustering/trail, Adventure Wheel 40 starters/emoji slices/edit/undo, Goals Garden `auto_water`/hourly water/undo, Secret Wishlist private claims & unlimited pre-reveal edits, planted hidden surprises, 100 Reasons I Love You, Comfort chips, Notes search, Jar undo, Open-Meteo city search, Playlist search/nudge/hearts.
- **World, Extras & Delivery (`N-09`–`N-14`, `R-01`, `R-02`, `R-07`–`R-09`, `R-12`–`R-14`, `K-01`–`K-13`, `S-01`–`S-03`, `S-08`, `S-09`, `S-28`, `S-29`, `S-41`, `T-01`–`T-08`, `UI-14`, `UI-18`–`UI-23`):** Offline IndexedDB cache, error log & Copy details, Safari native HEIC skip, chunk splitting, `sync:webpush` script, Draw Together canvas, Memory Slideshow, Watch Together countdown, 5 seasonal themes + Match My Love + Text Scale, printable Story Book, RLS-safe `search_home()`, storage meter, SW update toast, dusk front-door Login (zero names/photos pre-login), `LittleMe` SVG avatars, pup companion picker & treat high score, framed Our Little Vows, Goodnight tuck-in ritual, Touch Through Screen, Year in Review tap-through story + PNG export, dynamic tab title, Feb bow favicon, 11:11 wish, logo heart rain, `"You're both here 🥹"`, `DEPLOY_AND_UPDATE_GUIDE.md`, and `docs/BACKUP_RESTORE.md`.

---

> **Release note (`v0.8.4` → `v0.8.8`):** Versions `0.8.5`, `0.8.6`, `0.8.7`, and `0.8.8` were built and verified locally as four separate staged passes (Full Audit Stages 1–4) and are published together in a single commit at `v0.8.8` rather than pushed one by one. `0.9.0` remains reserved for Phase 9.

# Changes — Version 0.9.1 (Cozy Extras: Pet Tour, Evening Nudge, Shared Playlist & Year in Review)

- **One-Time Pet Onboarding Tour (`src/components/PetOnboardingCard.tsx`, `src/app/HomePage.tsx`, `src/modules/settings/SettingsTabs.tsx`):**
  - Gentle inline welcome card inside Home's `.home-moment` slot (never auto-opens a modal on load!) with **"Show me around 🐾"** and **"Skip"**, plus a 4-stop pet-voiced `<PetTourSheet>` walking through Today's ribbon, Quick Actions & Reach Out, Memories & Backup, and Unlockables.
  - Persists completion per user (`olc-pet-tour-done|<userId>`) and can be replayed anytime via **"Take {pet}'s tour again 🐾"** in **Settings → About**.
- **Optional Gentle Evening "Thinking of You" Nudge (`src/components/EveningNudgeCard.tsx`, `src/modules/settings/NotificationsTab.tsx`, `src/lib/notifications.ts`, `src/lib/romantic.ts`, `supabase/functions/notify-due/index.ts`):**
  - Strictly **OFF by default**; opt in via **Settings → Notifications → Gentle evening nudge 🌙** with a custom local time (default `20:30`).
  - Shows a warm dismissible card on Home after your chosen time (hides automatically once Goodnight mode begins).
  - Optional Web Push support in `notify-due` (respects quiet hours, stamps service-role-only `profiles.evening_nudge_notified_day` so it fires at most once per local day).
- **Shared Playlist Shelf (`src/modules/our-little-world/OurPlaylistTab.tsx`, `src/lib/playlist.ts`, `supabase/migrations/0037_v091_cozy_extras.sql`):**
  - New **Our Playlist** tab inside **Our Little World** for sharing songs that remind you of each other — **strict `https://` links only** (blocks `http://`, `javascript:`, `data:`, embedded credentials, and zero iframes/embeds/trackers).
  - Vibe filter chips (`Romantic`, `Cozy`, `Late night`, `Road trip`, `Happy`, `Nostalgic`, `Other`), service badges (`Spotify`, `Apple Music`, `YouTube Music`, `SoundCloud`, etc.), creator-only edit, either-member remove with inline confirm, live Realtime sync (`REALTIME_TABLES`: `31 → 32`), and included in both Backup (`34` tables) & Memories Keepsakes (`memories/our-playlist.md`).
- **Our Year in Review (`src/modules/memories/YearInReviewTab.tsx`, `supabase/migrations/0037_v091_cozy_extras.sql`):**
  - New **Year in Review** tab inside **Time Capsule & Memories** powered by server-side `public.year_in_review(p_year)` — aggregates strictly published, unlocked, non-deleted items (warmth sent, sweet notes, selfie days, best streak, stars, wishes, gratitude, opened letters/capsules, voice notes, timeline/corkboard, playlist songs, places, adventures, goals, badges, top mood/feeling, and favorite sweet note).
  - Year selector (`start_year`..`current_year`) + advisory-locked single-entry **`save_year_in_review_to_timeline(p_year)`** button.
- **Database & RLS (`supabase/migrations/0037_v091_cozy_extras.sql`, `reset_before_launch.sql`, `rls_test.sql` Section 49):**
  - Single atomic, idempotent, Mode A & B safe migration (`playlist_items` + `playlist_items_guard()`, `year_in_review()`, `save_year_in_review_to_timeline()`, and service-role-only `profiles.evening_nudge_notified_day`).
  - Synced `supabase/reset_before_launch.sql` (`0001`–`0037`) and added **Section 49** to `supabase/tests/rls_test.sql`.
- **Version sync:** Bumped to **`0.9.1`** across `src/lib/version.ts`, `package.json`, `package-lock.json` (both fields), `public/sw.js` (`sw-version` & `SHELL_CACHE`), and `README.md`.

# Changes — Version 0.9.0 (Phase 9 Pre-Launch Release Candidate)

- **Database & RLS Hardening (`0036_phase9_qa_fixes.sql`, `reset_before_launch.sql`, `rls_test.sql` Section 48, `.github/workflows/sql-rls.yml`):**
  - Locked down **7 `SECURITY DEFINER` helper/countdown functions** left executable by `PUBLIC`/`anon` from `0001_init.sql` (`can_view_selfie`, `i_answered_question`, `i_submitted_review`, `i_answered_quiz`, `i_posted_selfie`, `upcoming_capsules`, `upcoming_letters`), re-granting them explicitly to `authenticated` and `service_role`.
  - Revoked direct `EXECUTE` on trigger function `limit_profiles()` from `public`, `anon`, and `authenticated` (Mode B auto-grant hardening), keeping harmless keep-alive `ping()` as the **only** `anon`-callable public function across all 155 functions.
  - Synced `supabase/reset_before_launch.sql` to `0001`–`0036`, added **Section 48** (including catalog-wide `anon` & trigger privilege assertions) to `supabase/tests/rls_test.sql`, and aligned `storage.foldername(text)` in `.github/workflows/sql-rls.yml` with `_test_tools/stub_base.sql`.
- **Snapshot vs Legacy Fallback Lockstep (`src/lib/cornerData.ts`, `src/lib/coreInfra.test.tsx`):**
  - Aligned `loadCornerDataLegacy` and `loadSundayRecap` with `get_corner_snapshot`: added `.neq('type', 'capsule_sealed')` on `events_feed`, selected `open_together` on `letters`, `listened_at`/`play_count` on `voice_notes`, and `opened_a_at`/`opened_b_at` on `capsules`, and fetched non-care-package `weekFeelingsCount` for Sunday recaps (with regression test).
- **WCAG 2.5.3 Label-in-Name Accessibility Fixes:**
  - Updated `GoodnightCard.tsx` (`Hide goodnight card`, `Sweet — dismiss morning tuck-in note`, emoji `aria-hidden="true"`), `FirstMonthRecapCard.tsx` (`Hide our first month recap`), `WhileYouWereAwayCard.tsx` (`Got it — dismiss while you were away summary`), `TownHero.tsx` (building tooltip emoji `aria-hidden="true"`), and `HomePage.tsx` (mobile grid tile `aria-label` uses `m.shortName ?? m.name` to match visible short labels like `"Our World"`), with regression test in `src/components/RomanticHome.test.tsx`.
- **Fresh-Install Docs & Launch Readiness:**
  - Audited and updated `README.md` for `v0.9.0`: replaced removed floating heart mention with **More** sheet quick actions, aligned `10` automatic room & puppy treasures, updated Secret Wishlist approval wording, updated Stars milestone ladder (`200` → `10,000`) & generic pet wording, listed all 8 themes in exact order with Cozy Paws at Pet Level 15, added migration `0036_phase9_qa_fixes.sql` and `v0.8.8`/`v0.8.9` → `v0.9.0` upgrade note, clarified the 33-table Backup ZIP exclusions, added `npm run zip:release`, and added a beginner-friendly **"First 15 Minutes After Deploying"** guide.
  - Updated `PHASE9_REAL_DEVICE_LAUNCH_CHECKLIST.md` to reference all 36 migrations (`0001`–`0036`).
- **Verification Summary (Sections 4.0–4.7):**
  - `npx tsc --noEmit`, `npm run typecheck:functions`, `npm run lint` — all passed (0 errors, 0 warnings).
  - `npx vitest run` — **70/70 test files, 366/366 tests passed** (including 5-file `0.9.0` version sync test).
  - `npm run build` (mock env) — succeeded with `0` `.map` files and `0` `heic2any` in `dist/precache-manifest.json`.
  - PGlite 7-check DB & RLS suite — **7/7 passed (36 migrations)**; 37 tables (0 without RLS), 31 realtime tables, 0 `anon`/`PUBLIC` table grants, only `ping()` callable by `anon`.
  - Headless Chrome QA — **410/410** layout combos (0 issues/errors), **256/256** WCAG AA ≥ 4.5:1 contrast checks (`missing: 0`), keyboard/focus-trap/reduced-motion/Night checks passed.
  - Lighthouse (gzip): Login `/` Mobile `94/100/100` & Desktop `100/100/100`; Signed-in Home `/` Desktop `100/100/96` (only mock `wss://mock.supabase.co` console error).
  - Secrets/tracker scan: **0** secrets, **0** trackers; `npm audit --omit=dev`: **0 vulnerabilities**; clean release ZIP built via `npm run zip:release` with zero leaked local/secret files.
- **Version sync:** Bumped to **`0.9.0`** across `src/lib/version.ts`, `package.json`, `package-lock.json` (both fields), `public/sw.js` (`sw-version` & `SHELL_CACHE`), and `README.md`.
- **Deferred post-launch `v1.1` ideas (Section 18, not built in `v0.9.0`):** One-time friendly pet onboarding tour, optional evening "thinking of you" nudge, shared playlist shelf (`https://` links only), and "Our Year in Review" annual recap page.

# Changes — Version 0.8.9 (Design & Mobile Polish + Configurable Goodnight Mode)

- **Foundations (Part 1):**
  - Separated surfaces with a soft `--line` border and subtle `--plum`-tinted shadows on `.card`, replacing hard-coded pink `shadow-soft`/`shadow-lift` in `tailwind.config.ts` so all 8 themes (including Mint, Cotton Candy, and Night) glow naturally.
  - Added `.btn-quiet` (`--bg` fill + `--primary`-tinted border) for secondary buttons sitting on `bg-card2` surfaces (`GoodnightCard`, `WhileYouWereAwayCard`, `DayMilestoneBanner`, `FirstMonthRecapCard`, `ModuleRoute`, `NotificationBell`).
  - Unified type scale (12px minimum across the app except the tiny `Avatar` done tick; Fredoka for section headings, Caveat ≥ 22px for emotional notes/quotes/celebrations), normalized stray `18–26px` radii to `16px`/`24px`, and switched `.card` to `p-4 sm:p-6`.
  - Fixed duplicate `@keyframes pulse` (`lamp-pulse` vs `skeleton-pulse`), deduplicated landscape `.sky-header` rules, and added `animation-fill-mode: backwards` to `.garnish-item` so delayed snowflakes never freeze cut off at the top.
- **Mobile Home Redesign (Part 2):**
  - Reordered Home cleanly in one shared DOM order: `SkyHeader`/`TownHero` → `HoldHandsPill` → single `.home-moment` card → `TodayRibbon` → `WhileYouWereAwayCard` → `On This Day` + `our places` (3×3) + `RightNow` (latest 3 + `"See all of today →"`).
  - `SkyHeader`: left-masked particles (`sky-header-particles`), 45% cloud opacity in `slice` mode, `text-wrap: balance` 12px thought bubble, `28px` Caveat `"day N of us"`, `<p>` greeting (single `<h1>` on page), and tighter `192px` height.
  - `HoldHandsPill`: `"Press & hold {name}'s hand 🤍"` idle label, `bg-blush` + `--primary` border, `touch-action: none` and `-webkit-touch-callout: none`.
  - `.home-moment`: shows at most one moment card at a time below `1024px` (dismissing reveals the next); compact single-row morning tuck card; non-overlapping milestone sparkles; `formatShortDate` on First Month Recap.
  - `TodayRibbon` & `Avatar`: progress count (`"2 of 5 done"` / `"all done 💗"`), Fredoka heading, bordered unfinished chips, `12px` tick placed outside bottom-right for `size < 28` avatars with `8px` gap, 1-column fallback below `360px`, and fixed `layout="cards"` class string.
  - `WhileYouWereAwayCard`: prioritized order (letters → capsules → feelings → notes → wishes → mood), flat divided list, 2-line wrapping text, max 3 rows initially with `"Show N more"`.
  - `On This Day`: handwritten quote leads above a clean footer row; wrapped `line-clamp-2` so no third line bleeds below the ellipsis.
  - Places grid: sleek **3×3** tiles (`lg:hidden`) using `ModuleDef.shortName` with 44px emoji circles, accessible blurbs/counts, top-right corner badges, and `"our places"` heading.
- **Header, Navigation & Page Frame (Part 3):**
  - Removed the floating heart FAB (`src/components/Fab.tsx` + `.app-fab*` CSS) and moved its 3 Quick Actions (`Send a feeling`, `Add a note`, `Post today's selfie`) to the top of the **More** sheet.
  - Bottom nav: added Reach Out & Memories badges, highlighted **More** on secondary routes, `12px` labels, softened active state (`bg-card2 text-primary font-bold`), flush bottom safe-area backdrop, and removed excess Home bottom padding.
  - `ModuleRoute`: flat single-row phone header with `shortName`, hidden emoji/subtitle below `640px`.
  - `PillTabs`: `w-max` on `<ul>` (restores 16px right gap on last tab) + CSS `mask-image` scroll fades over gradient backgrounds; lighter `.filter-chip` style for filters.
  - Top bar: wrapped `<OrbPair />` in a `<Link>` to Mood & Weather; dropped filled circles behind phone bell & theme icons.
  - Short landscape (`max-height: 540px`): shows `SkyHeader` + labelled 3×3 places grid instead of unlabelled town drawings; raised/capped desktop puppy thought bubble.
- **Other Pages Polish (Part 4):**
  - Compact `56px` puppy in `EmptyState` when `bare`; applied `bare` inside existing cards (`Mailbox`, `Promises`, `SendFeeling`, `VoiceDrawer`, `FacesOverTime`).
  - `Settings → Theme`: locked themes keep full text contrast with dashed borders, `🔒`, and dimmed swatches only; added **Goodnight mode 🌙** start/end time picker (default `23:00–06:00`).
  - `Settings → Notifications`: module name + in-app switch + chevron on one row; module push switch inside expanded drawer.
  - `Reach Out`: `Warmth jar` banner only on Send a Feeling (presence pill on all tabs when online), `"because…"` moved below feeling tiles, 2-column Promises preset grid.
  - `Daily Notes`: Cards/Table switch and Filters button on one row.
  - `Faces Over Time` month buttons ≥ `44×44px`; `Adventure Wheel` `"All"` chip ≥ `44×44px`.
- **Version sync:** Bumped to **`0.8.9`** across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

# Changes — Version 0.8.8 (Full Audit Stage 4 — Romantic Upgrades)

- **Database & RLS (`0035_romantic_upgrades.sql`, `reset_before_launch.sql`, `rls_test.sql` Section 47):**
  - **(R1)** Added `public.anniversary_first_notes()` RPC returning each member's earliest surviving non-draft `'sweet'` note (blocks drafts, deleted notes, strangers, and `anon`).
  - **(R2)** Added `public.goodnight_tucks` table (RLS member-only SELECT, revoked direct writes, Realtime publication) + quiet `public.tuck_partner_in(p_night_day date)` RPC (1 per person per night, zero push spam) + `public.snapshot_goodnight(p_day)` merged into `get_corner_snapshot()` (`REALTIME_TABLES` `30 → 31`).
  - **(R5)** Added `public.complete_daily_surprise_dare(p_surprise_id uuid)` RPC idempotently appending `auth.uid()` to `content->'completed_by'` on `'challenge'` surprises.
  - **(R8)** Added DB-side `public.first_month_recap()` RPC (aggregates month-1 hugs/warmth, top mood color, favorite sweet note, and best consecutive streak without >1,000-row client caps) and advisory-locked `public.save_first_month_to_timeline()` RPC so strictly one Timeline row is ever created even if both tap simultaneously.
  - **(R10)** Added nullable `public.letters.seal_initial` (`1–2` chars, whitespace normalized to `null`) and preserved it inside `letters_guard()` so older letters stay untouched.
- **Romantic UI Upgrades (`R1–R10`, all soft, optional, dismissible, reduced-motion safe, WCAG ≥ 4.5:1):**
  - **(R1)** Real calendar anniversary brings drifting hearts in the town/sky header, a tiny party hat on the puppy, and a sealed same-day keepsake envelope quoting each person's first sweet note (`DayMilestoneBanner`, `Pup`, `Particles`).
  - **(R2)** Gentle goodnight dim (11 PM–6 AM local; after midnight maps to yesterday's night) with `"Tuck {name} in 🌙"`, morning `"{name} tucked you in at {time}"` banner, and two cozy blankets on the sleeping puppy when both tuck each other in (`GoodnightCard`, `Pup`).
  - **(R3)** Once-per-local-day `"While you were away"` summary card on Home listing only unlocked/visible happenings — hidden when quiet and never reveals sealed/hidden items (`WhileYouWereAwayCard`, `src/lib/romantic.ts`).
  - **(R4)** Matching dawn / day / sunset / night sky gradients (`data-sky`) across `TownHero` and `SkyHeader`, keeping `SkyHeader` text ≥ 4.5:1 across all 8 themes in Day & Night.
  - **(R5)** `"I did it 💗"` button on Tiny Dare surprises and `"We did this 💗"` stamp on both today's card and completed Past Surprises (`DailySurpriseBoxTab`).
  - **(R6)** Ephemeral `"Hold {name}'s hand"` live heart pill when both are online (Supabase Realtime broadcast — zero DB storage), pointer press-and-hold + keyboard toggle, gentle edge glow pulse, and guarded vibration (`HoldHandsPill`, `CornerData`).
  - **(R7)** Optional `"because…"` line (`maxLength={280}`) on `SendFeelingTab`, saved to `feelings.note` (including offline queue) and shown warmly in Recent feelings & `FeelingOverlay`.
  - **(R8)** `"Our first month"` recap card unlocked 1 calendar month after `start_date` (`2027-01-22`), dismissible on Home and always available in `Memories → On This Day`, with single-entry `"Save to our Timeline"` button (`FirstMonthRecapCard`).
  - **(R9)** Softer waiting wording across quiz, This or That, daily question, weekly review, mailbox, capsules, wishlist, wishes, badges, unlockables, and theme cards (`"Saving your spot until {name} gets here ☁️"`, `"Still ours to find ✨"`).
  - **(R10)** Reusable `<WaxSealHold />` press-and-hold (plus tap & keyboard) wax-heart seal stamped with sender's initial when sealing/opening letters in `MailboxTab`; older letters without `seal_initial` still open cleanly.
- **Extra P5 Tap-Target Polish:** Raised remaining `40 px` controls (`NotesTab` Cards/Table, `SecretWishlistTab` filter pills, `CozyDateTimePicker` arrows, and `ThemeTab` `"See unlock milestones →"`) to ≥ `44 px`.
- **Backup & Version Sync:** Added `goodnight_tucks` to `EXPORT_TABLES` and synced version **`0.8.8`** across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`. (`0.9.0` stays reserved for Phase 9.)

# Changes — Version 0.8.7 (Full Audit Stage 3 — Room to Breathe)

- **Both Phone & Desktop:**
  - **(B1)** Added `<ModuleHeaderAction>` portal in `ModuleRoute.tsx` and removed redundant repeated page-title banner cards across 11 tabs (`CapsuleVaultTab`, `TimelinePathTab`, `CorkboardTab`, `OnThisDayTab`, `BucketListMapTab`, `AdventureWheelTab`, `GoalsGardenTab`, `SecretWishlistTab`, `KnowMeQuizTab`, `ThisOrThatTab`, `UsTriviaTab`), saving ~100 px vertically on phones while keeping primary action buttons right in the header.
  - **(B2)** Renamed the second `"today"` heading on Home (`RightNow.tsx`) to `"right now"`.
  - **(B3)** Replaced `<fieldset><legend>` on `ThemeTab` (`"How should it look?"`) with `<section aria-labelledby>` + `<h2>` so the heading sits cleanly inside the card.
  - **(B4)** Styled `"Initial only"` on Profile as a soft button (`btn-soft`) with an active ring so it doesn't compete with `"Upload photo"`.
- **Phone Improvements:**
  - **(P1)** Hidden the floating heart FAB on `/settings` routes and added passive scroll shrink/fade (respects `prefers-reduced-motion`).
  - **(P2)** Moved the Notifications module expand/collapse chevron into the main header row (removed the tall bottom arrow strip).
  - **(P3)** `KnowMeQuizTab` shows unanswered questions first and collapses previously-answered questions behind `"Past answered questions (N)"` (keeping questions answered in the current session visible).
  - **(P4)** Hid `<OrbPair />` visually below `360 px` so the app title displays without clipping at `320 px`, and arranged Home's Today chips into a tidy 2-column grid on phones.
  - **(P5)** Enlarged small tap targets (`quiz-reaction-btn`, `"Read full note"`, wheel filters/actions, `"Clear removed"`, `"Show all"`) to ≥ 44 px.
  - **(P6)** `WeatherTab` collapses to 2 weeks by default until older history exists, with a `"Show all 8 weeks"` toggle.
- **Desktop & Laptop Improvements:**
  - **(D1)** `HomePage` shows the first line of the top `On This Day` memory in Caveat handwriting inside the Home card.
  - **(D2)** Added `.field-cap` (`max-width: 560px`) to standalone long text inputs (`QuestionTab`, `ReviewTab`).
  - **(D3)** Paired `SecurityTab`, `AboutTab`, `JarTab`, and `OrbTab` into balanced two-column desktop layouts (`lg:grid-cols-2`).
  - **(D4)** Moved the puppy's thought bubble above his head inside `<Wanderer />` so it travels with him and never covers his paws.
  - **(D5)** Stacked `"Recent star moments"` under `"Where our stars came from"` in the right column of `StarsTab`.
  - **(D6)** Aligned every feeling button's emoji on the same horizontal baseline in `SendFeelingTab`.

# Changes — Version 0.8.6 (Full Audit Stage 2 — Fix Real Bugs & Edge Cases)

- **Database & RLS (`0034_audit_hardening.sql`, `reset_before_launch.sql`, `rls_test.sql` Sections 46d–46h):**
  - **(S2)** `pick_daily_surprise_memory()` now includes `source_table` and `source_id`, backfills existing memory surprises, and adds delete/update/restore triggers across `notes`, `gratitude_items`, `timeline_events`, `wishlist_items`, and `bucket_places` so deleted memories are gently scrubbed (`"This memory was tucked away ☁️"`) and restored if undone.
  - **(S11)** Added internal `public.quiet_push_queue` table (counts/types only — zero private text) for single morning quiet-hours summary delivery.
  - **(S18 / S10)** Added `wishlist_items.revealed_at` (+ trigger), owner-only Realtime `public.module_seen` table, updated `snapshot_play_adventures()`, `snapshot_reach_out()`, and `get_corner_snapshot()` to count only unread notes, promises, and revealed wishes, and added `latestPartnerNoteAt`.
  - **(M3)** Added `profiles_timezone_guard()` validating `profiles.timezone` against `pg_timezone_names` (and safely resetting any invalid row to `'UTC'`).
  - **(M8)** Rewrote the all-time best-streak loop in `show_up_streak_summary()` to an O(n) single-pass sliding window matching the exact weekly-grace semantics (including Sunday→Monday ISO week boundaries).
- **Edge Functions & Notifications:**
  - **(S11)** Aligned all 3 parity files (`src/lib/notifications.ts`, `_shared/webpush.ts`, `send-push/index.ts`) so `unlockables`, `surpriseBox`, and `badges` keep in-app alerts ON and phone push **OFF** by default. Hidden no-op push switches for `streaks`, `room`, `trivia`, `unlockables`, and `badges` in `NotificationsTab.tsx`. `send-push` now queues quiet-hours types into `quiet_push_queue`, and `notify-due` atomically claims and sends one gentle morning summary (`"Good morning ☀️"`).
  - **(S15)** `cleanup-selfies` now orders paginated reference queries by `id` ascending and aborts the entire orphan sweep if any table lookup fails.
- **App Bug Fixes, Contrast & Cleanup:**
  - **(S1)** Real calendar anniversary matching (`anniversaryBannerForDay` using `addMonthsClamped`) in `DayMilestoneBanner.tsx` (handles leap years and Feb 29 start dates).
  - **(S3)** Timezone-aware dates & filenames in `exportZip.ts` (`runFullExport`, `runMemoriesExport`, and Markdown keepsakes) and `GoalsGardenTab.tsx`.
  - **(S4)** Separate offset paging ordered by `created_at desc, id desc` in `JarTab.tsx` (never skips duplicate timestamps past 100 items); `NotesTab.tsx` auto-loads remaining pages whenever a filter/search is active.
  - **(S8)** `NoteCard.tsx` now passes custom profile photo avatars to `<Avatar>`.
  - **(S9)** Parameterized `biscuitEmptyCopy()` with the live pet name across `NotificationBell`, `MailboxTab`, `PromisesTab`, `SendFeelingTab`, `VoiceDrawerTab`, and `ModuleRoute`.
  - **(S10)** `NotificationBell.tsx` checks `latestPartnerNoteAt` timestamps instead of comparing UTC date strings against local `day`.
  - **(S12)** `CornerData.tsx` calls `sync_rewards()` once per user per local day on app open and toasts newly earned badges.
  - **(S13)** Fixed all 5 low-contrast areas (calendar numbers in night mode, Today chip avatar initials, `"Locked"` badges, locked treasure hints, and Score/Matches chips in night mode) so text stays full opacity and meets WCAG AA ≥ 4.5:1 across all 8 themes in Day & Night.
  - **(S14)** `AuthProvider.tsx` unsubscribes this device's push subscription, removes its `push_subscriptions` row, clears per-user local drafts, and calls `supabase.auth.signOut({ scope: 'local' })`.
  - **(S16)** Added inline confirmations before `Redeem 🎟️` (`PromisesTab`) and `"Back to dreaming"` (`BucketListMapTab`), per-user note draft persistence (`NoteComposer`, `"I kept your words safe 💗"`), and quiet-hours save on blur / button (`NotificationsTab`).
  - **(S17)** `pickVoiceMimeType()` now prefers `audio/mp4` (`.m4a`) before `audio/webm` for older iPhone compatibility while keeping existing `.webm` clips playable.
  - **(S18)** Visiting Daily Notes, Little Promises, or Secret Wishlist marks `module_seen` so badges clear cleanly and count unread items only (`REALTIME_TABLES` `29 → 30`).
  - **(M1–M10)** Added `cron.job` check guide to `README.md`, zero-dependency `scripts/make-release-zip.mjs` (`npm run zip:release`), removed unused `isRoomItemKey`, `unlockedAccentThemes`, and `mood_note` queue kind, corrected Lavender Dream on `STAR_LADDER` (`7,500` stars), added keyboard arrow-key panning + `+`/`-` zoom + `Home` center on `AvatarCropSheet.tsx` (keeping the 4 visual arrow buttons removed per user preference), and fixed `_test_tools/harness.mjs` to use `'olc-theme'`.

# Changes — Version 0.8.5 (Full Audit Stage 1 — Protect Our Words)

- **Database & RLS (`0034_audit_hardening.sql`, `reset_before_launch.sql`, `rls_test.sql` Section 46):**
  - **(C3)** Added internal `public.goal_water_requests` table and replaced `water_goal(uuid)` with idempotent `water_goal(p_goal_id uuid, p_request_id uuid default null)` so retries never double-water while keeping 1-arg compatibility and no ambiguous overload.
  - **(C3 / M3 preview)** Updated `notes_guard()` to reject future `created_at > now() + 5m`, clamp slight clock skew to `now()`, preserve past timestamps on queued offline inserts, and block modifying `created_at` on `UPDATE` (draft publishing still resets `created_at` to `now()`).
  - **(C5)** Added server-side delete guards: bloomed goals stay forever (`goals_delete_guard`), and `security definer` triggers (`quiz_questions_delete_guard`, `this_or_that_pairs_delete_guard`) block deleting questions or pairs once the other person has answered them.
- **Data Safety & Offline Reliability:**
  - **(C1)** `AuthProvider.tsx` now keeps the current screen and typed edits alive during temporary refresh failures (showing the compact offline/degraded banner instead of replacing the app), skips redundant `SIGNED_IN` reloads for the same ready user, and caches sanitized profile/settings per user for offline cold starts (cleared on sign-out and lost membership).
  - **(C2)** Honest Full Backup & Memories ZIP exports (`exportZip.ts`, `BackupExportTab.tsx`): total table failure throws and downloads nothing; partial table or unexpected media failure downloads with a clear warning naming missing tables/files and does NOT update the last-backed-up timestamp; expected expired 24-hour selfies are separated from real failures.
  - **(C3)** Pre-generated client UUIDs before first insert across `NoteComposer`, `JarTab`, `SendFeelingTab`, and `GoalsGardenTab` (`p_request_id`); single-flight `flushOfflineQueue` + `syncPromiseRef`; permanent server rejections drop cleanly with a gentle notice; temporary errors (including expired JWT) stay queued; auto-sync on app open; **Discard** button with confirmation; `OrbTab` forwards real errors to `isLikelyOfflineError()`.
  - **(C6)** Added build-time `dist/precache-manifest.json` generator in `vite.config.ts` (excluding `heic2any` and source maps) and updated `public/sw.js` to precache the real app shell, keep the old cache until install finishes, and serve the cozy offline page instead of a blank screen if an entry script is missing.
- **Layout & Small Fixes:**
  - **(C4)** Switched phone ↔ desktop layout breakpoint to `1,024 px` (`lg:`) across `Layout.tsx`, `Fab.tsx`, and `TodayRibbon.tsx`, shortened `"Time Capsule & Memories"` to `"Memories"` in the desktop nav, and tightened desktop nav gaps so `"More places"` stays inside the page column.
  - **(C5)** Added inline `"Delete / Keep"` confirmations across `GoalsGardenTab`, `KnowMeQuizTab`, `ThisOrThatTab`, `BucketListMapTab`, `AdventureWheelTab`, and `SecretWishlistTab`; hid Delete on bloomed goals and partner-answered quiz/pair items.
  - **(S5)** `PillTabs.tsx` scrolls the active tab horizontally without moving the page vertically and renders soft edge fades.
  - **(S6)** Softened `@keyframes stamp-in` from `scale(2.2)` to `scale(1.3)` and clipped overflow on promise coupons and note cards.
  - **(S7)** `TheRoomTab.tsx` filters unlock reveals to room items and formats labels via `unlockableMetaFor()` so raw code keys never appear.
- **Version sync:** Bumped to `0.8.5` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.8.4 (Phase 8 Audit Hardening & Polish)

- **Database & RLS Hardening (`0033_phase8_audit_hardening.sql`, `reset_before_launch.sql`, `rls_test.sql` Section 45):**
  - Added `profiles_accent_theme_guard()` BEFORE UPDATE trigger on `public.profiles` enforcing that non-default themes exist in `public.room_unlocks`, plus one-time cleanup resetting any stale locked themes (such as prior `lavender`) to `'blush'`.
  - Updated `public.pick_daily_surprise_memory()` to filter `notes` strictly to `kind = 'sweet'` (never surfacing unresolved `wish` notes) and union `public.gratitude_items`.
  - Added null/empty `timezone` guards (`coalesce(nullif(btrim(p.timezone), ''), 'UTC')`) in `evaluate_room_unlocks()` and `sync_rewards()`, and excluded partner's still-sealed future capsules from `v_capsules` so `capsule_dreamer` gives no timing hints.
- **Offline Write Queue, Service Worker & Bug Fixes:**
  - Wired `enqueueOfflineAction()` into all 5 safe offline write paths (`OrbTab`, `NoteComposer`, `JarTab`, `SendFeelingTab`, `GoalsGardenTab`), added `OFFLINE_QUEUE_EVENT` live banner updates, passed UUID `id` for server-side duplicate protection (`23505`), and fired `sendPushNotice()` after successful reconnect syncs.
  - Fixed `public/sw.js` static-asset offline fetch handler to return `Response.error()` instead of `undefined`, and added a cozy inline SVG heart/paw icon to `OFFLINE_HTML`.
  - Fixed `DayMilestoneBanner.tsx` (live pet name + async hydration honoring prior dismissal), theme save rollback on error in `UnlockablesTab.tsx` & `SettingsTabs.tsx`, HEIC pre-conversion & inverted nudge arrows in `AvatarCropSheet.tsx` / `ProfileTab`, `name`/`nick` sync in `ProfileTab`, redundant `sync_rewards()` avoidance + `CornerData.refresh()` in `BadgesTab.tsx`, unmount timer cleanup & push notice in `DailySurpriseBoxTab.tsx`, and `STAR_LADDER` step 3 aligned to `2,000` stars.
- **Desktop & Mobile UI Polish + Romantic Upgrades:**
  - Fixed invisible active badge pills in Desktop Nav (`.nav-badge-active`), surfaced unread badges on the mobile `More` button and inside the `All our little places` sheet, and softened `PetThemeBackdrop` opacity (`opacity-20 md:opacity-25 xl:opacity-45`).
  - Refined `StarsTab` (2-column desktop hero + latest 10 recent entries toggle), `BackupExportTab` (shared privacy banner, side-by-side desktop cards, cozy monthly keepsake snapshot reminder, and `Day N of us` in Memories ZIP `README.txt`), `DailySurpriseBoxTab` (`max-w-2xl` centered stage, stacked mobile reveal, `"Unwrapped together today 💞"` shimmer pill, and `"Send a hug about this 🤗"` shortcut), `UnlockablesTab` (`grid-cols-1 min-[360px]:grid-cols-2`, wax-seal hover tilt, lined stationery paper + pawprint signature, and pet-voiced toast), `BadgesTab` (equal-height medallions, `.badge-earned-halo`, and handwritten `"Earned together on {date} ✨"`), and `ProfileTab` (2-column desktop layout, 6×2 mobile emoji grid, and 2-col mobile avatar actions).
- **Cleanup & Docs:** Removed stale pre-v0.7.10 screenshots from `docs/screenshots/` and `README.md`, added a Troubleshooting section noting GitHub Actions' 60-day schedule auto-pause, corrected the v0.8.3 Cotton Candy note below (`3,500 stars or 45-day streak`), and synced version `0.8.4` across all 5 tracked files.

---

# Changes — Version 0.8.3 (Progressive Unlocks, Cotton Candy & Pawprint Cozy Pet Theme)

- **Migration `0032_progressive_unlocks_and_themes.sql` (plus `reset_before_launch.sql` & `rls_test.sql` Section 44):**
  - Updated `profiles.accent_theme` CHECK to support all **8 full custom themes**: `blush`, `berry_milk`, `lavender`, `mint`, `buttercup`, `cotton_candy`, `pet_paws`, and `rose_gold`.
  - Switched the **2 default unlocked themes** at the top to **Blush Rose** & **Berry Milkshake** (removing obsolete `theme_berry_milk` unlock row).
  - Scaled shared pet XP from `50` → **`250` XP per level** (`award_stars()` + existing `pet_state.level` recalculation) so Pet Level 15 lands around **1.2–1.5 months** of almost-daily shared use.
  - Rebalanced `evaluate_room_unlocks()` and `sync_rewards()` so the first 2–3 items unlock early while room treasures, pet accessories, hidden pet notes, custom themes, the star ladder (`200` → `10,000`), and badges grow progressively over months.
- **2 New Full Day & Night Themes (`src/styles/tokens.css`, `src/styles/globals.css`, `src/components/PetThemeBackdrop.tsx`):**
  - **Cotton Candy** (`cotton_candy`, unlocked at 3,500 stars or 45-day streak): dreamy pastel blue & blush-pink palette in both Day and Night modes.
  - **Pawprint Cozy** (`pet_paws`, unlocked strictly at **Pet Level 15**): warm caramel-cream palette with subtle repeating pawprint/heart background pattern and a decorative corner `<Pup>` wearing the pet's real equipped accessories (`aria-hidden`, `pointer-events-none`, reduced-motion safe).
- **UI & Tests:** Updated `world.ts`, `surprises.ts`, `StarsTab.tsx` (uses `XP_PER_LEVEL`), `UnlockablesTab.tsx` (pet backdrop hint), `Layout.tsx` (mounts `PetThemeBackdrop`), `PetThemeBackdrop.test.tsx`, `world.test.ts`, `surprises.test.ts`, `UnlockablesTab.test.tsx`, and `StarsTab.test.tsx`.
- **Version sync:** Bumped to `0.8.3` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.8.2 (Memories & Media Keepsake Export)

- **Separate Memories & Media Keepsake Export (`src/lib/exportZip.ts`, `src/modules/settings/BackupExportTab.tsx`):**
  - Added **`runMemoriesExport()`** and **`MEMORIES_EXPORT_TABLES`** to export only user-added keepsakes & media (`our-little-home-memories-YYYY-MM-DD.zip`) — **without** website config, system tables, `manifest.json`, or `data/*.json`.
  - Organizes readable Markdown keepsake files under `memories/` (Sweet Things, Little Wishes, Gratitude & Love Notes, answered Questions & Answers, Weekly Reviews, Letters, Time Capsules, Voice Notes, Timeline Milestones, Photo Corkboard, Bucket List, Adventures, Goals Garden, Wishlist, Little Promises, Comfort Menu, Mood Journal, and answered/custom Know-Me Quiz & This or That) using friendly display names resolved in memory.
  - Downloads all attached photos and voice notes into `photos/` and `voice-notes/` with collision-free filenames linked directly from each keepsake file, excludes soft-deleted items, and records any expired/unavailable files in `README.txt`.
  - Kept **Full App Backup (.zip)** right alongside it with independent `busyMode` locking and separate local-storage export timestamps so exporting memories does not reset the 30-day full backup reminder.
  - Updated `AboutTab` copy in `SettingsTabs.tsx` and documented both ZIP options in `README.md`.
- **Tests:** Extended `src/lib/exportZip.test.ts` and `src/modules/settings/BackupExportTab.test.tsx` covering the new memories & media export flow.
- **Version sync:** Bumped to `0.8.2` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.8.0 (Phase 8: Surprises & Rewards, Backup ZIP & PWA Polish)

- **Pet-Voiced Notes, Full Custom Themes & Custom Profile Photos (`0031_phase8_pet_voice_themes_avatar.sql`):**
  - Rewrote all 4 hidden Unlockables notes and all pre-written Daily Surprise Box lines (compliments, tiny dares, cozy facts) in the shared pet's own voice using the live pet name (e.g. `Junie`).
  - Upgraded accent palettes into **6 full custom themes** that transform **both Day (Light) and Night (Dark) modes** (`--bg`, `--card`, `--card2`, `--ink`, `--ink-soft`, `--line`, `--primary`, `--sky-top`, `--sky-bottom`, `--done`), removed Warm Peach & Pastel Sky, added **Buttercup Honey** & **Berry Milkshake**, unlocked **2 themes by default** (`Blush Rose` & `Lavender Dream`), and removed emojis from theme names in both Unlockables and Settings → Theme.
  - Added **custom profile photo upload** in Settings → Profile with an interactive **circular crop & zoom sheet** (`AvatarCropSheet.tsx` — drag/pan, zoom slider, keyboard nudge/center) and aggressive `192×192` WebP/JPEG compression (`<= 25 KB` target) stored in `memories/avatars/<uid>/*`, rendered via cached signed URLs inside `Avatar`, included in Backup ZIP exports, and swept cleanly by `cleanup-selfies`.
- **Database & Edge Functions (`0030_surprises_rewards_polish.sql`, `reset_before_launch.sql`, `rls_test.sql` Sections 42–43):**
  - Added `profiles.accent_theme` (`blush`, `lavender`, `mint`, `peach`, `sky`, `rose_gold`) with check constraints and own-row update grant, plus `profiles_avatar_len` and `profiles_timezone_len` checks.
  - Added `public.get_star_breakdown()` (server-side total, per-user totals, local-day earned stars, grouped reason totals, and latest 30 entries) to avoid PostgREST's 1,000-row cap.
  - Added `public.open_daily_surprise(date)` with 4 romantic kinds (`compliment`, safe real `memory`, `challenge`, `fact`), internal `pick_daily_surprise_memory()` strictly excluding drafts, soft-deleted rows, unrevealed wishlist items, and locked capsules/letters, idempotent `content->'opened_by'` tracking for `TodayRibbon`, and once-per-day 5-star awards via `award_stars_capped()`.
  - Updated `public.evaluate_room_unlocks()` preserving all 10 existing `ROOM_ITEMS` and adding 4 hidden romantic love notes (`love_note_1`–`love_note_4`) plus 5 bonus accent palettes (`theme_lavender`, `theme_mint`, `theme_peach`, `theme_sky`, `theme_rose_gold`).
  - Added `public.sync_rewards()` evaluating 16 romantic/cozy badges idempotently, emitting `badge_earned` events, and returning `{ badges, unlocks }`.
  - Added `public.snapshot_surprises()` merged into `get_corner_snapshot()` (exact 6 params preserved), kept rewards tables SELECT-only for `authenticated`, and added `daily_surprises` & `badges_earned` to `supabase_realtime` (`27 → 29` Realtime tables).
  - Updated `supabase/functions/_shared/webpush.ts`, `send-push/index.ts`, and `functions.test.ts` (3-way parity: flipped `unlockables`, `surpriseBox`, `badges` `DEFAULT_ITEM_BY_TYPE` to `true`, kept `DEFAULT_PUSH_BY_TYPE` `false`, extended `TAG_RE` with `|surprise|badge|unlock`).
- **Surprises & Rewards Module (`src/modules/surprises/`):**
  - Replaced stub `index.ts` with lazy-loaded `index.tsx` and 4 full tabs:
    - `StarsTab.tsx`: shared star balance hero, pet XP progress bar, activity breakdown, milestone ladder (`50` → `1,000`), and recent 30 star moments (no shop, no spending).
    - `UnlockablesTab.tsx`: hidden love-note envelopes (floating centered `Caveat` `Sheet`), bonus accent palette picker, and all 10 `ROOM_ITEMS` linked to The Room.
    - `DailySurpriseBoxTab.tsx`: illustrated gift box with pure-CSS bounce/sparkle unwrap animation, partner opened status pill, and spoiler-free past surprises archive.
    - `BadgesTab.tsx`: 16-badge romantic & cozy medallion shelf with scrollable Earned/Locked filter pills and centered detail `Sheet`.
- **Settings Completion & Export Everything ZIP (`src/modules/settings/`):**
  - Added `BackupExportTab.tsx` backed by zero-dependency pure-TS Store ZIP builder `src/lib/exportZip.ts` (32 active tables excluding dropped Co-op Puzzles and `push_subscriptions`, `.range()` pagination, signed-URL media downloads, `manifest.json`, 30-day gentle reminder, privacy notice, and restore guide).
  - Enhanced `ProfileTab` (avatar emoji picker + IANA timezone selector), `ThemeTab` (unlocked accent palette picker + soft UI sounds toggle + reduced-motion note), and `AboutTab` (PWA install status/prompt + backup status link). Kept `NotificationsTab` and `SecurityTab` intact.
- **PWA Offline Shell & Romantic Polish:**
  - Upgraded `public/sw.js` with `caches`-guarded `olc-shell-v0.8.0` offline shell (network-first HTML with warm fallback, stale-while-revalidate static assets, never caches Supabase or signed URLs, preserves all Web Push handlers).
  - Added 4 home-screen shortcuts to `public/manifest.webmanifest`.
  - Added `src/components/OfflineBanner.tsx` + `src/lib/offlineQueue.ts` (safe offline text/mood/feeling/goal-water queue with auto-sync toast) mounted in `Layout.tsx`.
  - Added WCAG AA-verified `data-accent` palettes (light & night) in `tokens.css` wired via `ThemeProvider.tsx`, plus yearly anniversary support and pure-CSS heart sparkles in `DayMilestoneBanner.tsx`.
- **Version sync:** Bumped to `0.8.0` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.10 (Phase 7 Audit Hardening & Polish)

- **Database & RLS Hardening (`0029_phase7_audit_hardening.sql`):**
  - Consolidated daily local-timezone star-cap logic into `public.award_stars_capped()` and refactored all 5 Phase 7 star triggers.
  - Dropped `"write own delete"` and revoked direct authenticated `DELETE` on locked `quiz_answers` and `this_or_that_choices` (preserving parent `ON DELETE CASCADE` and event cleanup).
  - Blocked deleting completed (`got_it = true`) or pending-approval (`fulfill_requested_by is not null`) wishlist items even within 24 hours, and added `wishlistFulfillPending` to `snapshot_play_adventures()`.
  - Extended Storage `"memories+voice: remove own"` so either member can remove unreferenced `memories/adventures/*` and `memories/bucket/*` photos after deleting a shared card.
  - Locked direct authenticated changes to `goals.progress`, `target`, `stage`, and `completed_at` behind transaction-local `olc.goal_water = '1'` inside `water_goal()` and `selfie_after_change()`.
  - Updated `supabase/reset_before_launch.sql`, `supabase/cron.sql` header comment, and `supabase/tests/rls_test.sql` (updated `35d`, added Section 41).
- **Play Together & Core Fixes:**
  - Fixed `buildUsTrivia()` distractor pools so Bucket List, Visited, and Secret Wishlist questions never offer another real valid answer as a distractor.
  - Fixed `ThisOrThatTab` heart-burst timing by checking partner choice immediately after `INSERT` under hidden-until-both RLS, hardened swipe gesture against diagonal scrolling/buttons, added Sync Meter (`>= 5` revealed) and `Mismatches` view, and tightened `All pairs` phone buttons.
  - Added `isQuizAnswerMatch()` (eliminating single-letter false matches), mode-scoped `drafts`/`rowError` (`${mode}:${q.id}`), scrollable mobile category rail, 2-column desktop grid, revealed-pair reaction stickers (`🥰`, `😂`, `🥹`), and one-tap `"Send a hug 🤗"` on `KnowMeQuizTab`.
  - Added cozy loading skeletons to all 3 Play Together tabs and Realtime auto-refresh on `UsTriviaTab`.
  - Wired `wishlistFulfillPending` into `CornerData`, `buildBadges()` (plus `thisOrThatWaiting` on Play Together), and `buildNotifications()`, and guarded `isDeletableNotificationKey()` against aggregate wishlist bell keys.
  - Strengthened `supabase/functions/tests/functions.test.ts` with full 30-key parity checks across `_shared/webpush.ts`, `send-push`, and `notify-due`.
- **Adventures & Experience Upgrades:**
  - Added stamped passport summary bar (`visited · dreaming` + clickable pastel stamps) on `BucketListMapTab`.
  - Added pure-CSS bloom petals celebration and handwritten `Caveat` completion caption on `GoalsGardenTab`.
  - Synced `canDeleteWishlistItem()` with `0029`, added unwrap ribbon on `Revealed for Me` decks, and updated approval toast to `"Wish came true! 🎁💗"`.
- **Mobile & Desktop Layout Polish:**
  - Fixed hero puppy `z z z` overlap on mobile (`Wanderer` `still` prop) and added time-of-day/activity puppy thought bubbles (`pupThoughtFor()`).
  - Compacted mobile heart FAB and increased `<main>` bottom clearance to `pb-40 md:pb-10`.
  - Added 8th flower (`Tulip 🌷`) for a balanced 4×2 mobile picker grid in `SendFeelingTab`.
  - Collapsed desktop header navigation to a single sleek row of 6 links + `More places ▾` popover (with Escape/outside-click close and adjusted `.bucket-map-wrap` `scroll-margin-top`).
  - Stretched desktop `TodayRibbon` to 5 even columns, paired `RightNow` + `On This Day` side-by-side on desktop Home, and gave `PromisesTab` & `SeasonWeatherTab` balanced 2-column desktop layouts (capping the window SVG height).
- **Version sync:** Bumped to `0.7.10` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.9 (Daily Notes Toolbar & Floating Popup Cards)

- **Daily Notes (`NotesTab.tsx`, `NoteCard.tsx`, `Sheet.tsx`, `src/styles/globals.css`):**
  - Replaced the berry composer button (`"Something sweet I noticed, or a tiny wish"`) with a distinct warm butter-peach (light) / twilight-lavender (night) **`+ Add note or wish ✍️`** rounded-rectangle button (`.btn-note-add`) so it clearly reads as an action rather than a selected module tab.
  - Replaced inline expandable/collapsible note cards with **floating centered popup windows** (`placement="center"`, extended to support `size="media"` as well as `size="default"`) triggered by **`Read full note ↗`** (or tapping clamped preview text, without interfering with embedded links).
  - Rebuilt the **`Cards` / `Table`** view switch as a clean segmented control (`.notes-view-toggle`) stacked full-width with equal columns on phone and right-aligned on laptop.
- **Version sync:** Bumped to `0.7.9` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.8 (Remove Co-op Puzzles)

- **Removed Co-op Puzzles across app, Edge Functions, and database (`0028_remove_coop_puzzles.sql`):**
  - Deleted `CoopPuzzlesTab.tsx` and `CoopPuzzlesTab.test.tsx`; removed the tab from `Play Together` (`Know-Me Quiz`, `This or That`, and `Us Trivia` remain untouched).
  - Removed Co-op Puzzles helpers/types (`CoopPuzzleRow`, `PuzzleMessageRow`, `normalizePuzzleGuess`), route (`PATHS.puzzles`), badge counter, feed item, Realtime subscriptions & delete-dismiss handler, `puzzlesUnsolved` snapshot field, and `puzzles` notification/push type (client + `send-push` + `_shared/webpush.ts`).
  - Added migration `supabase/migrations/0028_remove_coop_puzzles.sql` to delete stale `puzzle_solved` feed rows, update `snapshot_play_adventures()`, drop puzzle RPCs/triggers, remove both tables from `supabase_realtime`, and drop `puzzle_messages` & `puzzles` (preserving previously earned `star_ledger` XP).
  - Updated `supabase/reset_before_launch.sql`, `supabase/tests/rls_test.sql` (removed `35b`, added Section 40), and `README.md`.
- **Version sync:** Bumped to `0.7.8` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.6 (Adventure Wheel Responsive Layout & Selected Menu)

- **Sheet (`Sheet.tsx`):** Added optional `placement?: 'sheet' | 'center'` prop (default `'sheet'`) so dialogs can open as a floating centered card on phones as well as laptops.
- **Adventure Wheel (`AdventureWheelTab.tsx`, `src/styles/globals.css`):**
  - Centered the page container with consistent left-aligned headings, text, and filter pills while keeping the wheel centered inside its frame.
  - Compacted the top header bar (`Adventure Wheel` + `+ Add idea`) and placed the filter pills in a single horizontally scrollable row on phone and cleanly wrapped rows on laptop.
  - Moved the wheel higher and paired it with the `Showing:` active filter bar, clickable `🎡 x/y in wheel` bar (opening a floating centered selected-ideas menu with `Clear all` / `Select all`, checkboxes, `We did this!`, and `Delete`), `All` / `None` controls, and compact category-tagged spin result card (without the `We did this!` button).
  - Aligned **"Next to try"** cards in an even 2-column phone / 3-column laptop grid with left-aligned titles and right-aligned counts, and **"Done together"** cards stacked on phone / 2-column side-by-side on laptop with right-aligned ratings and single-line `Tap to rate ▸` links.
  - Added extra bottom padding on phone (`.adventure-wheel-page`) so the floating heart button clears the last card cleanly above the bottom navigation bar.
- **Version sync:** Bumped to `0.7.6` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.5 (Bucket List Map Locate & Pin Polish)

- **Bucket List Map (`BucketListMapTab.tsx`, `src/styles/globals.css`):**
  - Removed the **`Edit`** button (and edit flow) from bucket list place cards so only status stamping and creator-only **`Delete`** remain.
  - Clicking **`Locate`** on any card now smoothly scrolls the viewport up to the SVG map container (`.scroll-panel`, respecting `prefers-reduced-motion`).
  - Added a cute, compact, theme-matched downward-pointing **teardrop location pin** (`[data-pin-marker="teardrop"]`) with a soft halo and subtle pop-in animation on the selected/located pin, rendered above neighboring pins in both light and night themes.
- **Version sync:** Bumped to `0.7.5` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.4 (Secret Wishlist Decks, Dedicated Filter & Approval Flow)

- **Secret Wishlist (`SecretWishlistTab.tsx`, `0027_wishlist_fulfill_approval.sql`, `src/styles/globals.css`):**
  - Grouped wishes by occasion using **corner-fanned decks** (Anytime first, 2/1/0 fanned layers behind 1 front card); tapping a deck opens a popup **Sheet** listing all wishes in that occasion.
  - Compacted card padding & heights responsively for phones and desktops (`.wishlist-deck-card`, `.wishlist-item-card`).
  - Added owner-approval **irreversible fulfillment flow** (`request_wishlist_fulfill` / `respond_wishlist_fulfill`): partner clicks **`Mark as fulfilled 🎁`** (with confirmation) → owner approves via **`Approve & complete ✓`** (permanent, cannot be reversed) or declines via **`Not yet`**.
  - Replaced the shifting inline Filter button with a dedicated **`NotesTab`-style collapsible `<details>` Filter card** featuring a stationary summary header, dynamic scrollable occasion strip, status dropdown, and `Clear filters`.
- **Version sync:** Bumped to `0.7.4` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.3 (Adventure Wheel Decks & Wheel Selection)

- **Adventure Wheel (`AdventureWheelTab.tsx`, `src/styles/globals.css`):**
  - Renamed **"Up next"** to **"Next to try"** and centered the `"Picked for us"` result card content.
  - Grouped **"All"** view ideas by category as **corner-fanned deck cards** (3-card fan look for 3+ items, 2-layer for 2 items, single card for 1 item) with the category heading on top; tapping a deck opens a clean popup **Sheet** window showing all ideas in that category. Single-category views keep individual cards.
  - Added **per-idea checkboxes** (plus **All / None** and per-category **Select all / Unselect all**, persisted in `localStorage`) so users choose exactly which ideas go onto the spin wheel.
- **Version sync:** Bumped to `0.7.3` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.2 (Adventures & Dreams UX Polish)

- **Adventure Wheel (`AdventureWheelTab.tsx`, `0026_adventure_ideas_shared_delete.sql`):**
  - Compact **"Done together"** cards with small inline rating summary; tapping any card opens a clean rating Sheet (photo, average pill, 5-heart rating, partner rating, and Delete).
  - Delayed winner reveal until the 3.8s wheel animation stops, using `crypto.getRandomValues()` randomness + random extra spins.
  - Enabled **Delete** on all cards (both DB RLS via `0026` and UI — previously creator-only) and compacted **"Up next"** cards into a 2-per-row square grid on phones.
- **Goals Garden (`GoalsGardenTab.tsx`):** Added subtle flower-tinted pot & rim colors per plant type (`color-mix()`) and showed the flower emoji + name badge on every card in the Bloomed shelf.
- **Secret Wishlist (`SecretWishlistTab.tsx`, `src/lib/adventures.ts`):** Ordered **Anytime** wishes first (before named occasions) and added a dynamic, horizontally scrollable **Filter** icon strip that updates automatically as new occasions are added.
- **Version sync:** Bumped to `0.7.2` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.7.1 (Phase 7 Romantic Polish, Smart Map Naming & Linkify)

- **Romantic Quiz & This or That (`0024_phase7_romantic_polish.sql`):** Added `'romantic'` quiz category, safely removed 7 unanswered generic seeded quiz questions, added 12 closer romantic quiz questions, and added 14 cute romantic This or That pairs (cuddles, hugs, kisses, and cozy moments).
- **Bucket List Map smart naming & top-6 destinations (`src/lib/adventures.ts`, `BucketListMapTab.tsx`):** Reordered the default 6 suggested cities to **Bali, Maldives, Dubai, Istanbul, Paris, Santorini** (all other cities remain searchable), and added offline Haversine + geographic-region reverse lookup (`nearestPlaceForCoords`) so tapping anywhere on the SVG map automatically pre-fills a place name instead of leaving the title blank.
- **Expanded Adventure Wheel categories (`0024`, `src/lib/adventures.ts`, `AdventureWheelTab.tsx`):** Added `romantic`, `date_night`, `travel`, `movies`, `games`, and `other` categories alongside `cozy`, `food`, `outdoors`, and `creative`.
- **Goals Garden default target (`GoalsGardenTab.tsx`):** Changed the Plant Goal default/placeholder target from `7` to `10` to match the `"Take 10 sunset walks…"` placeholder.
- **Lighter placeholder styling (`src/styles/globals.css`):** Softened placeholder text globally across light & night themes using `color-mix()` + italic styling so placeholders clearly read as hints rather than entered text.
- **Auto-detected clickable links (`src/lib/linkify.ts`, `src/components/LinkedText.tsx`):** Added safe `http://`/`https://`/`www.` link rendering (underlined, styled, `target="_blank" rel="noopener noreferrer"`, stopping click propagation inside expandable cards) across Daily Notes (`NoteCard`, `JarTab`, `QuestionTab`, `ReviewTab`), Reach Out (`MailboxTab`, `PromisesTab`, `VoiceDrawerTab`), Memories (`TimelinePathTab`, `CapsuleRevealModal`, `OnThisDayTab`, `CorkboardTab`), Mood & Weather (`OrbTab`, `ComfortTab`), Co-op Puzzles chat, Bucket List notes, and Secret Wishlist notes.
- **Tests & version sync:** Added `linkify.test.ts`, `LinkedText.test.tsx`, `rls_test.sql` Section 36, updated Phase 7 / Memories / Notes tests, synced `0.7.1` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.
- **Secret Wishlist windows & irreversible reveal (`0025_wishlist_windows_irreversible_reveal.sql`, `SecretWishlistTab.tsx`):** Enforced 24-hour edit and delete windows (with live cutoff timer), locked edits once a wish is revealed, removed `"Hide again"`, and added a confirmation dialog making single and by-occasion reveals permanent (`rls_test.sql` Section 37).

---

# Changes — Version 0.7.0 (Phase 7 — Play Together & Adventures & Dreams)

## 1. Database, RLS & Edge Functions (`0023`)
- **Play Together hardening (`0023_play_together_adventures.sql`):** Scoped hidden-until-both `quiz_answers` (`unique (question_id, about_id, answered_by)` + `i_answered_quiz_about()`), locked submitted answers, column-sealed `puzzles` (`half_a`/`half_b`/`answer` revoked from direct `SELECT`, exposed via `get_coop_puzzles()` / `solve_coop_puzzle()`), new `puzzle_messages` clue chat table, hidden-until-both `this_or_that_choices` (`i_chose_this_or_that()`), and curated warm seeds (20 quiz questions, 24 This or That pairs, 6 puzzles).
- **Adventures & Dreams hardening (`0023`):** `goals_guard()` computing `stage` `0..4` + sticky `completed_at` + `water_goal()` RPC (preserving `0005` confirmed-selfie auto-watering), `bucket_places` coordinate & own-folder `bucket/<uid>/` rules, role-scoped `adventure_ideas` ratings + `adventures/<uid>/` folder rules, `wishlist_items` safe `https://` URL check + `occasion` + non-owner `got_it`-only update once revealed.
- **Snapshot, Realtime & Cleanup:** Added `snapshot_play_adventures()` merged backwards-compatibly into `get_corner_snapshot()`, added Phase 7 tables to `supabase_realtime` with `REPLICA IDENTITY FULL`, synced `supabase/reset_before_launch.sql` through `0023`, added Section 35 (`35a`–`35h`) to `supabase/tests/rls_test.sql`, extended `cleanup-selfies` `ORPHAN_TARGETS` for `memories/bucket/` & `memories/adventures/`, and extended `send-push` `TAG_RE` with 3-way notification default parity (items ON, push opt-in OFF).

## 2. Play Together Module (`src/modules/play-together/`)
- **Know-Me Quiz:** About-me and Guess-other modes, hidden-until-both reveal cards, score pill, category filters, and add custom question sheet.
- **Co-op Puzzles:** Half-clue view via `get_coop_puzzles()`, real-time clue chat (`puzzle_messages`), server-checked guessing via `solve_coop_puzzle()`, unlock celebration, and add custom puzzle sheet.
- **This or That:** Tap/swipe A-vs-B cards, hidden-until-both reveal, heart-burst match celebration, mismatch reaction, match counter, and add custom pair sheet.
- **Us Trivia:** Auto-built multiple-choice trivia from `timeline_events`, `bucket_places`, revealed `wishlist_items`, and `quiz_answers` (graceful empty state below 3 facts), score tracking, and replay.

## 3. Adventures & Dreams Module (`src/modules/adventures/`)
- **Bucket List Map:** Offline-friendly pastel SVG world map (no paid API keys or external tiles), tappable pins, city preset lookup, tap-to-place coordinates, visited date stamps, compressed photo uploads (`uploadWithRollback`), lightbox viewer, and C2 delete-then-storage cleanup.
- **Adventure Wheel:** Pure SVG animated spin wheel (CSS transform respecting `prefers-reduced-motion`, no `framer-motion`), category and long-distance filters, "We did this!" photo completion flow, role-scoped 1–5 heart ratings, and completed history with averages.
- **Goals Garden:** 5-stage illustrated SVG plant garden, manual "Water 🌱" RPC button, confirmed-selfie auto-watering note, permanent bloomed flower shelf, and add/delete goal controls.
- **Secret Wishlist:** Private-by-default items, safe `https://` link validation, individual and by-occasion reveals, and partner "Got it / done 🎁" toggle.

## 4. Tests & Version Sync
- Added `src/lib/play.test.ts`, `src/lib/adventures.test.ts`, and component tests for all 8 Phase 7 tabs.
- Synced version to `0.7.0` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.6.5

- **On This Day RPC fix:** Read `memory_date` (with `event_date` fallback) from `public.on_this_day_memories()` and avoid double-prefixing `note-`/`timeline-` IDs in [OnThisDayTab.tsx](src/modules/memories/OnThisDayTab.tsx).
- **Test cleanup:** Updated `OnThisDayTab.test.tsx` to match the SQL RPC column shape and replaced remaining `partner` wording in the three Phase 6 memory tab test files.
- **Version sync:** Bumped to `0.6.5` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.6.4 (Phase 6 Audit Hardening & Cutesy Upgrades)

## 1. Critical Fixes (C1–C6)
- **C1 (`cleanup-selfies`):** Unified multi-source `ORPHAN_TARGETS` so `voice` checks both `voice_notes.storage_path` and `capsules.voice_path`; added `orphanedCapsulePhotos` for `memories/capsules/` checking `capsules.photo_path`; aborts sweeping a target if any reference lookup fails.
- **C2 (`CapsuleVaultTab`):** Verifies `.delete().eq('id').select('id')` returns a row before deleting capsule storage files so a stale/expired delete never removes files still tied to a capsule.
- **C3 (`0022`, `notify-due`):** Added per-recipient `notified_a_at` / `notified_b_at` tracking on `capsules` so `'both'` capsules notify both recipients reliably (with safe legacy fallback).
- **C4 (`0022`, `CapsuleVaultTab`, `CapsuleCards`):** Added per-person `opened_a_at` / `opened_b_at` tracking on `'both'` capsules, enforced recipient-only unsealing in `capsules_guard()` and UI (`'self'` = author only, `'a'`/`'b'` = recipient role only, `'both'` = each person gets their own reveal).
- **C5 (`cornerData`, `memories`):** Updated `unlockedCapsulesWaiting` to include `'self'` and `'both'` capsules via `canUnsealCapsule()` and `!isCapsuleOpenedBy()`.
- **C6 (`image.ts`, all uploaders):** `compressImage()` detects Safari/iOS silent PNG fallback for WebP and switches immediately to JPEG, returning real MIME type and extension (`.jpg`/`.png`/`.webp`); all photo uploaders use `isPhotoFile`, `imageExtensionFor`, and `compressed.type`.

## 2. Security, Correctness & Spec Polish (S1–S17 & "Your Call")
- **Ownership & Storage (`0022`, `TimelinePathTab`, `CorkboardTab`):** Restricted timeline milestone edits and corkboard caption edits to the creator (DB + UI) while keeping corkboard arranging collaborative; tightened `"memories+voice: remove own"` to block API deletion of `capsules/` files once unlocked or past the 30-min window.
- **S1 (`0022`, `OnThisDayTab`, `cornerData`, `notify-due`):** Unified On This Day queries into `on_this_day_memories(p_day, p_tz)` and `on_this_day_count(p_day, p_tz)` (`security invoker`, no 400-row cap) with client fallback for older DBs/mocks.
- **S2 (`CorkboardTab`):** Loaded newest 80 pins (`order by z desc limit 80` reversed) and compacted layers `1..N` when `maxZ >= 950`.
- **S3 (`CorkboardTab`):** Sent only changed fields in DB updates (`x/y/z`, `rotation`, `stickers`, `caption`), dropping failed pending patches and reloading from DB on error.
- **S4 (`0022`, `noteCleanup`, `memoryCleanup`, `cleanup-selfies`):** Added server-clock `purge_expired_soft_deleted_memories()`, skipped active local Undo entries during fallback sweeps, and checked `.select('id')` on Undo restore.
- **S5 (`CornerData`, `time.ts`):** Added exact local 12:00 AM rollover refresh timer (`msUntilNextLocalMidnight`).
- **S6 (`CapsuleVaultTab`):** Added `"Load more"` pagination on Opened archive.
- **S7 (`0022`, `CornerData`):** Emits content-free `capsule_sealed` event on non-self capsule insert so the recipient's countdown updates live (excluded from `get_corner_snapshot` feed).
- **S8 (`0022`):** Added `timeline_events_sync_events_trg()` to update `events_feed` when milestone title/emoji changes.
- **S9 (`CapsuleComposer`):** Stops active microphone recording when closing the composer sheet.
- **S10 (`notifications`, `CapsuleCards`, `time.ts`):** Shows year on upcoming capsule dates when different from current year (`formatShortDateWithYearIfDifferent`).
- **S11 (`CorkboardTab`, `memories.ts`):** Added margin-aware clamping (`clampCorkboardCoordsWithMargin`) using measured board & pin sizes so edge pins never clip on 360px phones.
- **S12 (`TimelinePathTab`):** Added `"Remove photo"` button when editing a milestone with an existing photo and cleans up replaced/removed storage files after DB update succeeds.
- **S13 (`FeelingOverlay`):** Restored Escape dismiss and `"Later"` button.
- **S14 (`CapsuleComposer`, `TimelinePathTab`):** Switched error alerts from `text-berry` to `text-primary` for ≥4.5:1 contrast.
- **S15 (`ErrorBoundary`, `App.tsx`):** Wrapped router in a cozy `<ErrorBoundary>`.
- **S16 (`notify-due`):** Waits until local 9:00 AM before sending On This Day pushes.
- **S17 (`TimelinePathTab`, `CorkboardTab`):** Removed silent "milestone/photo was removed" follow-up push notices after Undo expiry.
- **Dependencies & Refactors:** Removed unused `framer-motion`; extracted `src/lib/id.ts` (`makeUuid`), split `CapsuleVaultTab.tsx` into `CapsuleComposer`, `CapsuleRevealModal`, and `CapsuleCards`, extracted `snapshot_reach_out()` / `snapshot_memories()` in `0022`, unified lowercase `"squeezed"` wording, and fixed dead ternary in `CozyDateTimePicker.tsx`.
- **Copy note:** `src/lib/copy.test.ts` remains intentionally removed per explicit user request (no banned-words list for the couple).

## 3. All 9 Cutesy & Experience Upgrades
1. **Vault Guard Pup** (`VaultGuardPup`): sleepy pet note on locked capsules, perking up within 24h of unlock.
2. **Wax-Heart Press-and-Hold Unseal** (`WaxHeartUnsealButton`): gentle heartbeat hold-to-unseal (with click/keyboard fallback).
3. **Open Together Glow:** `presence-glow` + `"You're both here — open together ✨"` for `'both'` capsules when online together.
4. **Next Star on the Path:** Faint `.timeline-next-star` preview at top of Timeline Path counting sleeps to the next anniversary.
5. **"Day N of us" Stamps:** Pill stamps on Timeline milestones, Capsule Reveal modal, and archive cards.
6. **Fresh Corkboard Pin Sparkle:** Tracks `olc:corkboard-last-visit:<uid>` to softly glow new pins from the other person.
7. **Hug from a Memory:** `"Send a hug from this memory 💭"` button on each On This Day card.
8. **Warmer Micro-copy:** `"Tucking it in…"`, `"The board's feeling a bit bare…"`, `"Our first echo is still growing 🌱"`.
9. **Goodnight Seal Copy:** After 10 pm, capsule submit reads `"Seal it and say goodnight 🌙"`.

---

# Changes — Version 0.6.3

- **On This Day:** Added expandable keepsake cards for long notes/descriptions and photo attachments (`Tap to expand ▾` / `Photo attached` badge, `items-start` grid).
- **Phone landscape UI:** Unstuck the top header in short landscape (`<= 540px` height), kept wide-landscape nav on one scrollable row, slimmed bottom nav/FAB/toasts, scaled heroes/modals/overlays/corkboard, and fixed `Sheet` `visualViewport` keyboard clamping.
- **Removed banned-word list:** Removed the remaining banned-word rule and checklist item from `Project_Spec_Our_Little_Corner.md` and updated `PHASE6_AUDIT_REPORT.md` (`src/lib/copy.test.ts` was already deleted in `0.6.1` with zero code/test dependencies left).
- **Version sync:** Bumped to `0.6.3` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.6.2

- **Capsule Vault:** Unsealing a capsule now immediately opens a cozy reveal popup showing its message, photo, and voice clip; the Opened archive shows minimal clickable cards that open the same popup.
- **On This Day (`0021_on_this_day_notes_timeline_only.sql`):** Excluded daily selfies and daily question answers across the database RPC, legacy fallback, `notify-due` push notifier, and UI; redesigned the view into 2-column tinted keepsake cards with subtle labels; long notes/descriptions (>200 chars or >4 lines) and photo-attached cards now start collapsed with `Tap to expand ▾` and a `Photo attached` badge.
- **Daily Notes (Cards view):** Long notes (>260 chars or >5 lines) and notes with photo attachments now start collapsed with a subtle `Tap to expand ▾` cue and `Photo attached` badge when collapsed, expanding in place to show the full note and photo.
- **Phone landscape UI:** Added short-height landscape rules (`@media (orientation: landscape) and (max-height: 540px)`) to unstick the top header so it scrolls away cleanly, keep wide-landscape nav on one scrollable row, slim the bottom nav/FAB/toasts with safe-area insets, scale the town hero and sky header proportionally, compact modals/overlays/corkboard/photos, switch `html, body, #root` to `min-height: 100%` with scrollable background on touch/landscape, and fix `Sheet` `visualViewport` max-height clamping when the keyboard is open.
- **Version sync:** Bumped to `0.6.2` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.6.1

- **Gratitude Jar:** Removed the 24-hour age preference in `pickMemory()` so every unseen item in the jar has an equal random chance while still avoiding repeats until all items have been seen.
- **Photo Corkboard:** Moved the pushpin and up to 2 corner stickers onto the outer corners of the Polaroid card (`top/left/right: -10px`) instead of the inner photo wrapper.
- **First day of us (`0020_start_date_dec_22_2026.sql`):** Fixed `app_settings.start_date` to `2026-12-22` (22 December 2026) and updated `claim_first_login()` so it no longer overwrites `start_date` when both accounts sign in; updated the `SkyHeader` fallback copy.
- **Copy rules:** Removed `src/lib/copy.test.ts` (the banned-words check).
- **Version sync:** Bumped to `0.6.1` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

---

# Changes — Version 0.6.0 (Phase 6: Time Capsule & Memories)

## 1. Database, Edge Functions & Core Data (`0017_time_capsule_memories.sql`)
- Note: Migration is named `0017_time_capsule_memories.sql` because `0015_phase5_audit_polish.sql` and `0016_flower_feeling.sql` already existed on `v0.5.10`.
- Hardened `capsules` (`title`, length/content checks, `capsules_guard()`, 2/local-day star cap, zero sealed-content leaks, delete-sync trigger), `timeline_events` (soft-delete RLS, length/date checks, 3/local-day star cap, delete-sync trigger), and `corkboard_items` (coordinate/rotation/z/stickers bounds, soft-delete RLS, collaborative arrange without hijacking owner/photo, 5/local-day star cap, delete-sync trigger).
- Updated `storage.objects` policies to seal `voice/capsules/<uid>/...`, hide soft-deleted `timeline/` and `corkboard/` photos, and enforce own-folder paths.
- Extended `get_corner_snapshot()` backwards-compatibly with `onThisDayCount` and capsule `title`/`"to"`, added all 3 tables to `supabase_realtime` with `REPLICA IDENTITY FULL`, synced `supabase/reset_before_launch.sql`, and added **Section 29 (`24a`–`24d`)** to `supabase/tests/rls_test.sql`.
- Extended `send-push` (`TAG_RE` with `timeline` and `corkboard`) and `cleanup-selfies` (>24h orphan sweep for `memories/timeline/` and `memories/corkboard/`), plus `functions.test.ts`.
- Added `src/lib/memories.ts`, `src/lib/memoryCleanup.ts`, `src/lib/memories.test.ts`, and wired `paths.ts`, `cornerData.ts`, `feed.ts`, `notifications.ts`, and `CornerData.tsx` (19 Realtime tables).

## 2. UI, Styling & Tests
- **HomePage:** Conditional **"On This Day 🌅"** card linking to `/memories/on-this-day` when `onThisDayCount > 0`.
- **CozyDatePicker:** Added optional `allowPast`, `placeholder`, `clearable`, `today`, and quick year navigation (`◀◀`, year `<select>`, `▶▶`).
- **Memories module (`src/modules/memories/`):** Lazy-loaded `CapsuleVaultTab`, `TimelinePathTab`, `CorkboardTab`, and `OnThisDayTab` (`index.tsx`), replacing the old stub.
- **Styles (`src/styles/globals.css`):** Added token-only / `color-mix()` styles for `.on-this-day-card`, `.capsule-ready`/`.capsule-reveal`, `.timeline-constellation`/`.timeline-anniversary`, and `.corkboard-surface`/`.cork-pin` with light/night support and `prefers-reduced-motion`.
- **Tests:** Added `CapsuleVaultTab.test.tsx`, `TimelinePathTab.test.tsx`, `CorkboardTab.test.tsx`, `OnThisDayTab.test.tsx`, and extended `CozyDateTimePicker.test.tsx`.
- **Version sync:** Bumped to `0.6.0` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `public/sw.js`, and `README.md`.

## 3. Refinements & Fixes (`0019_timeline_windows_corkboard_stickers.sql`)
- **Timeline Path:** Added 24-hour edit window and 48-hour (2-day) delete window (both client & DB via `timeline_events_guard()` + `timeline_events_delete_guard()`), and switched cards to collapsed-by-default titles with `"Tap to expand ▾"` to reveal date, story, photo, and Edit/Delete actions.
- **Photo Corkboard:** Removed `'pushpin'` from sticker choices (the default top-center pushpin stays on every pin), capped stickers at 2 placed on the top-left and top-right corners of the photo frame (`corkboard_stickers_max`), centered the `"Pinned by ... · position ... · tilt ..."` metadata line, and fixed drag-and-drop snap-back / stale-coordinate / native drag-ghost issues.
- **Gratitude Jar:** Fixed `pickMemory()` and `JarTab` so the jar cycles through unseen older AND newer memories instead of getting stuck on one old note.
- **Home Screen Feed:** Renamed `"right now"` to `"today"` and filtered events, feelings, and upcoming letter/capsule countdowns strictly to the current local calendar day (12:00 AM–11:59 PM).
- **Notifications:** Enabled Time Capsule & Memories in-app notifications by default and Push notifications ON by default for **Capsule Vault** and **On This Day** (synced across `notifications.ts`, `webpush.ts`, `send-push`, and `notify-due`); added once-per-local-day On This Day push delivery to `notify-due`.

---

# Changes — Version 0.5.10 (Phase 5 Audit, Polish & Experience Upgrades)

## 1. Critical Fixes (C1–C4)
- **Removed remote silent dismiss pushes (C1):** Deleted `sendPushDismiss`, the silent `action === 'dismiss'` push branch in `public/sw.js` and `supabase/functions/send-push/index.ts`, and its call sites so every Web Push shows a visible notification (preventing Safari iOS / Chrome silent-push revocation). Local in-app dismissal via Realtime DELETE remains active.
- **SQL & Test Tooling (C2):** Fixed `supabase/tests/rls_test.sql` Section 22c letter star cap assertion and the 1-in-161 `question_answers` flake (`todays_question()` now skips already-answered questions); added RLS coverage for migrations `0010`–`0015` (including Mode B privilege checks). Updated `_test_tools/stub_base.sql` (`owner_id`), `_test_tools/README.txt` (glob `0*.sql`), and `_test_tools/mockdb.mjs` (`get_corner_snapshot`, `mark_voice_note_played`, `push_subscriptions`).
- **Release Hygiene & Version Sync (C3):** Untracked `changes.md` from `.gitignore`, synced `supabase/reset_before_launch.sql` through `0015`, documented all manual SQL/Edge Function/cron steps in `README.md`, and synced `0.5.10` across `src/lib/version.ts`, `package.json`, `package-lock.json`, `README.md`, and `public/sw.js`.
- **Promise Expiry Timezone Fix (C4):** `PromisesTab.tsx` now computes expiry using `endOfLocalDayToIso()` (`zonedWallClockToDate`) in the creator's local timezone instead of UTC.

## 2. Architecture, Security & Efficiency (S1–S8 & Hardening)
- **Due-Time Delivery & Notifier (S1):** Added one-shot client `setTimeout` on `upcomingLetters` / `upcomingCapsules`, `notified_at` + partial indexes on `letters` & `capsules` (`0015`), and new scheduled `notify-due` Edge Function + `supabase/cron.sql` job.
- **Orphan Storage Sweep & Rollback (S2):** Refactored `cleanup-selfies` into a table-driven sweeper covering `selfies`, `memories/notes/`, `voice/`, and `memories/letters/`, and extracted shared `uploadWithRollback()` (`src/lib/storage.ts`).
- **Owner-Only Push Subscriptions (S3):** Created private owner-only `public.push_subscriptions` table with RLS, host/shape CHECK constraints, max 10 devices/user, and zero-data-loss migration from `profiles.push_subscriptions`; added Web Push host allow-list in `supabase/functions/_shared/webpush.ts`.
- **Bell Read State & Voice Played State (S4):** Added per-device `lastBellOpenedAt` (`localStorage`) in `NotificationBell` and `voice_notes.listened_at` + `play_count` via `mark_voice_note_played()` RPC.
- **Realtime & DB Efficiency (S5–S7):** Tuned `REALTIME_DEBOUNCE_MS = 400`, `SAFETY_POLL_MS = 300_000`, `FALLBACK_POLL_MS = 25_000`; added targeted `useRealtimeTables()` hook replacing all `eslint-disable react-hooks/exhaustive-deps` on `realtimeTick`; added self-echo guard for `profiles` Realtime writes; server `now()` used inside `get_corner_snapshot()`.
- **Pagination (S8):** Split inbox/sent queries in `MailboxTab` and added "Load more" pagination across `MailboxTab`, `VoiceDrawerTab`, and `SendFeelingTab`.
- **Voice, SW, A11y & Timezone Polish:** Extracted `useVoiceRecorder` (clean unmount, single-stop guard, 3s metadata timeout + `Infinity` rejection, `<audio onError>` URL re-sign, `aria-live="off"` timer); SW `notificationclick` now uses `postMessage({ type: 'olc-navigate' })` with React Router; VAPID `applicationServerKey` mismatch check on `enablePush()`; shared `useFocusTrap()` for `Sheet` & `FeelingOverlay`; `FeelingOverlay` defers while a `Sheet` or recording is active; two-pass DST-safe `zonedWallClockToDate()`; quiet-hours snapping for "Later today" letters; 320px header & bottom nav polish; unified branding (`src/lib/brand.ts`); Edge Function TypeScript check (`tsconfig.functions.json` + CI) and SQL RLS CI workflow.

## 3. Experience Upgrades (All 15)
1. **Biscuit delivers the mail:** Biscuit carries a tiny heart-sealed SVG envelope when unread mail, feelings, or voice notes are waiting.
2. **Wax-seal letters & postmarks:** Tactile wax-seal medallion on unopened delivered letters and round paw-print postmark on opened letters.
3. **The warmth jar:** Total warmth jar counter in Reach Out header + Sunday recap heart count (fetched in the same 1-RPC snapshot).
4. **Hold to hug:** Press-and-hold Hug button with ramping haptics sends a `"big hug"` burst.
5. **"You're both here" glow:** Realtime Presence indicator and warm glow in Reach Out when both are online together.
6. **Promise tickets:** Perforated ticket styling, fulfilled date stamp, and gentle "Promise of the week" expiry nudge.
7. **Voice notes as cassette ribbons:** Seeded pseudo-waveform bars, `🎧 New` unplayed badge, and replay count (`↻ N plays`).
8. **Biscuit-voiced empty states:** Rotating cozy Biscuit copy across Reach Out & Bell.
9. **Name-aware greetings & quiet-hours gentleness:** Time-of-day emoji (`🌙`, `☀️`, `☁️`, `✨`) and soft sleepy-hours copy.
10. **Day-count milestones:** One-time dismissible sparkle banner at days 50, 100, 200, and 365 of us.
11. **Lock-screen-friendly push copy:** Spoiler-free titles with emoji by type (`formatPushTitle`).
12. **Optional soft sounds:** Zero-file WebAudio chimes (`src/lib/sound.ts`) with Settings toggle (default off, respects reduced motion).
13. **Seasonal garnish:** Subtle drifting petals/leaves/snowflakes in day mode and fireflies in night mode on Reach Out.
14. **"Open together" letters:** Optional compose toggle (`letters.open_together`) that unlocks the seal when both are present online.
15. **Biscuit artwork icons & splash:** Crisp Biscuit PNG icons including dedicated maskable safe-zone icons, split `manifest.webmanifest` purposes, and `apple-mobile-web-app-status-bar-style`.

---

# Changes — Versions 0.5.1 – 0.5.9 (Phase 5 Refinements & DB Optimization)
- **0.5.1 – 0.5.7:** Full Realtime table coverage (`0010`), automatic `events_feed` delete sync (`0011`), `'mint'` and `'pet'` letter paper themes (`0012`), cozy calendar/time pickers, and per-submodule notification drawers.
- **0.5.8 – 0.5.9:** Eliminated the `claim_first_login` / `profiles` Realtime loop (`0013` + `AuthProvider` dedupe) and consolidated 18–20 parallel `loadCornerData` queries into 1 single `SECURITY INVOKER` RPC (`0014_corner_snapshot_rpc.sql`).

---

# Changes — Version 0.5.0 (Phase 5: Reach Out, Notifications & Realtime)

## 1. Database Migration & Privacy Hardening (`0009_reach_out_notifications_realtime.sql`)
- Extended `feelings_type_valid` in lockstep with `src/lib/feed.ts` to add `'miss-you'`, `'kiss'`, and `'call-me'`.
- Hardened `promises` (length checks, redemption finality & expiry guard, `promise_given`/`promise_redeemed` events, timezone-aware 3/day star cap).
- Hardened `letters` (`stationery` theme column, body length, future delivery & open finality guard, own-folder `letters/<uid>/` photo enforcement, 2/day star cap, zero body/photo leakage into `events_feed`).
- Hardened `voice_notes` (caption length, 1–60s & own-folder guard, `voice_note` event, 3/day star cap) and tightened `storage.objects` upload/remove policies for `letters/` and `voice`.
- Added per-person `profiles.notification_prefs` JSONB column and safely registered live tables on `supabase_realtime`.
- Updated `supabase/reset_before_launch.sql` and extended `supabase/tests/rls_test.sql` with Section 22.

## 2. Reach Out Module (`src/modules/reach-out/`)
- **Send a Feeling:** 7 tactile feeling buttons, seen/waiting history, and global `FeelingOverlay` floating celebration on arrival.
- **Little Promises:** Starter preset chips, custom coupon cards with optional expiry, redeem flow with `.stamp` fulfilled badge, and inline-confirmed removal for unredeemed own cards.
- **Mailbox:** Delayed letters with 5 stationery themes, Caveat handwriting preview, delivery presets & custom time, compressed WebP photo attachments, sealed `upcoming_letters()` countdowns, and envelope-open reveal.
- **Voice Note Drawer:** 60-second in-browser `MediaRecorder` with Chrome (`audio/webm`) and Safari/iOS (`audio/mp4`) codec detection, graceful audio file picker fallback, on-demand signed playback, favourites filter, and own-note + storage deletion.

## 3. Notifications & Supabase Realtime
- **In-app `NotificationBell`** in header with unread badge count, unified notification sheet, and one-tap "Mark feelings seen".
- **Settings → Notifications (`NotificationsTab.tsx`):** Per-type toggles, timezone-aware quiet hours (including overnight ranges), optional Web Push device subscribe/unsubscribe (`public/sw.js` + `supabase/functions/send-push/index.ts`), and collapsible iPhone/Android "Add to Home Screen" guide.
- **Supabase Realtime (`CornerData.tsx`):** Single `corner-live` channel with 400ms debounced refresh across all live tables and automatic fallback to 30-second visibility-aware polling when disconnected.

---

# Changes — Version 0.4.1 (Phase 4 Audit Implementation & Polish)

## 1. Critical Fixes
- **Orphaned selfie cleanup on retake (`TodaysBoothTab.tsx` + `cleanup-selfies`):**
  - Captures the previous `storage_path` before updating a pending/retry selfie row and deletes the replaced file from the `selfies` bucket once the update succeeds.
  - Extended `supabase/functions/cleanup-selfies/index.ts` to recursively sweep any `selfies` bucket objects older than 24 hours that are not referenced by `public.selfies`.
- **Server-side star total (`0008_phase4_audit_polish.sql` + `cornerData.ts` + `PetCornerTab.tsx`):**
  - Added `public.star_total()` RPC returning `coalesce(sum(amount), 0)` from `star_ledger` so star totals never hit PostgREST's 1000-row API cap.
  - Updated `CornerData` and `PetCornerTab` to use `star_total()` instead of downloading and summing every `star_ledger` row in the browser.
- **Reset script & documentation (`reset_before_launch.sql` + `README.md`):**
  - Updated `supabase/reset_before_launch.sql` to cover migrations `0001`–`0008` and drop all functions/triggers/policies/cron jobs introduced in `0005`–`0008`.
  - Updated `README.md` to remove the outdated `"no migrations beyond 0004"` note and document the full `0001`–`0008` migration sequence (including `request_wish_resolve` / `respond_wish_resolve` from `0007`).
- **"Catch the treats" countdown timer (`PetCornerTab.tsx`):**
  - Replaced the `caughtCount`-dependent `setTimeout` chain with a plain `setInterval` driven solely by `gameOpen` + a `caughtCountRef`, so rapid tapping never stalls or resets the 1-second countdown and the game always ends cleanly at `0`.

## 2. Data, UX, Mobile, Accessibility & Security Improvements
- **History row limits & unified streak math (`0008`, `FacesOverTimeTab.tsx`, `StreaksGraceTab.tsx`, `cornerData.ts`):**
  - `Faces Over Time` now runs a month-scoped query (`gte`/`lte` for the visible month + a targeted lookup for "this day last month") instead of a global 120-row cap.
  - Added `public.show_up_streak_summary()` in `0008` and backed `public.show_up_streak_days()` by it, giving server unlocks and `StreaksGraceTab` a single source of truth with zero 365-row cap.
- **Timezone-aware daily pet star reset (`0008`):**
  - Updated `interact_pet()` so daily snack, cuddle, and play star limits key on the caller's `profiles.timezone` local date rather than UTC.
- **Battery defaults (`moods.ts`, `moods.test.ts`):**
  - Changed `BATTERY_DEFAULT` from `70` to `50` and `BATTERY_STEP` from `5` to `1`.
- **Deleted note photo storage cleanup (`cleanup-selfies`):**
  - `cleanup-selfies` now triggers `purge_deleted_notes()` (best-effort) and sweeps unreferenced `memories/notes/` objects older than 24 hours via the Storage API (no direct SQL deletes on `storage.objects`).
- **Daily star caps for notes & gratitude (`0008`):**
  - Updated `note_stars_trg()` and `gratitude_stars_trg()` to cap star awards at 5 per local calendar day per person (keyed on `profiles.timezone`).
- **`pet_name` DB `CHECK` constraint (`0008`):**
  - Added `app_settings_pet_name_len` and `pet_state_name_len` (`char_length(...) <= 24` and non-blank) matching the 24-character client limit.
- **Season & Weather window scene + per-person live weather (`0008`, `SeasonWeatherTab.tsx`, `world.ts`):**
  - Upgraded the window SVG to depict time of day, current season, AND the shared/live weather forecast (sun rays, clouds, rain streaks, storm lightning, rainbow arc, snow, seasonal petals/leaves/sparkles).
  - Added per-person `profiles.weather_window` JSONB column so each person saves their own opt-in and location without overwriting the other; live Open-Meteo weather activates only once both people opt in.
  - Tracked form `dirty` state so background profile/settings refreshes never overwrite in-progress typing.
- **Selfie prefetch & 24h expiry tightening (`saveToPhone.ts`, `SignedImage.tsx`, `TodaysBoothTab.tsx`, `FacesOverTimeTab.tsx`):**
  - Exported `isAppleMobile()` and gated `TodaysBoothTab` background selfie prefetch behind it (Android and desktop download on Save click).
  - Added `expiresAt` support to `SignedImage` to block signing/rendering past 24h and cap signed URL TTLs to remaining lifetime.
- **Mobile calendar & accessibility (`FacesOverTimeTab.tsx`, `Sheet.tsx`, `TheRoomTab.tsx`):**
  - Adjusted `Faces Over Time` 7-column layout for 320px+ mobile touch ergonomics and replaced the single glyph with two color-coded dots per day (you + the other person).
  - Added a keyboard focus trap (`Tab` / `Shift+Tab` cycling, `Escape` close, focus restoration) to `Sheet`.
  - Handled `room_unlocks` fetch errors explicitly in `TheRoomTab` with `<LoadError>` + Retry instead of rendering an empty room.
- **Security & Keepalive (`reset-other-password`, `feed.ts`, `README.md`):**
  - Hardened `reset-other-password` to invalidate the other person's existing sessions globally via the Supabase Admin API and insert a `password_reset` event in `events_feed` (rendered in the "Right now" feed).
  - Documented the GitHub Actions 60-day scheduled workflow pause risk and mitigations for `keepalive.yml` in `README.md`.

## 3. Cleanup, Testing, CI & Phase 5 Prep
- Removed unused `NOTE_PURGE_DELAY_MS` (`notes.ts`) and redundant `weekLabel` re-export (`review.ts`).
- Cleaned up the stale `"Phase 4 prep"` dedupe comment in `feed.ts` and added synchronized Phase 5 lockstep comments in `feed.ts`, `0004_phase3_hardening.sql`, and `0008_phase4_audit_polish.sql`.
- Renamed `phase2.test.ts` → `homeAndTown.test.ts` and `phase3Hardening.test.tsx` → `coreInfra.test.tsx`.
- Added unit/component tests for `FacesOverTimeTab`, `StreaksGraceTab`, `TheRoomTab`, `SeasonWeatherTab`, `Sheet` focus trapping, `PetCornerTab` fast-tap countdown, and both Edge Functions.
- Deleted the empty root `tests/` directory.
- Added `npm run lint` to `.github/workflows/deploy.yml` and isolated `heic2any` in `vite.config.ts` to eliminate the chunk-size warning cleanly.
- Consolidated duplicate Phase 4 tab polling into `CornerData`.
- Extended `supabase/tests/rls_test.sql` with Section 21 covering all `0008` functions, constraints, caps, and policies.
- Removed `README.md` and `changes.md` from `.gitignore` so both are tracked in Git.

## 4. Cutesy / Lovey Upgrades
- **Dark-mode stars pill contrast (`globals.css`, `PetCornerTab.tsx`):** Added `.pet-star-pill` keeping pastel butter yellow with crisp deep-plum text in night mode.
- **Polaroid selfies (`TodaysBoothTab.tsx`, `globals.css`):** Slightly tilted Polaroid frames with `Caveat` captions for pose prompts/reactions and a gentle flip-reveal transition when both selfies are in.
- **"Both showed up" & unlock reveals (`TodaysBoothTab.tsx`, `TheRoomTab.tsx`):** Happy Biscuit spin + floating heart burst when both confirm; sparkle reveal banner and highlight when a room decoration unlocks.
- **Biscuit's mood bubble (`PetCornerTab.tsx`, `world.ts`):** Thought bubble above Biscuit reflecting today's loaded mood orbs.
- **Streak milestone cards (`StreaksGraceTab.tsx`):** Celebratory milestone shelf at 3, 7, 14, and 30 days.
- **Warmer microcopy:** `"Waiting for a little thumbs-up ☁️"`, `"Yes, that's you 💗"`, `"One more, please 🥺"`, `"Days we showed up"`, and `"Karachi sky 🌙"` (via `formatSkyTimezone`).
- **Tiny Sunday recap (`SundayRecap.tsx`, `StreaksGraceTab.tsx`, `TodayPage.tsx`):** Summarizes the week's stars earned, days shown up, and favourite reaction on Sundays.
- **Night-mode room glow (`TheRoomTab.tsx`, `globals.css`):** Soft radial moon-lamp glow and twinkling stars through the room window in night theme.
- **Soft haptics (`TodaysBoothTab.tsx`, `PetCornerTab.tsx`, `world.ts`):** Feature-detected `navigator.vibrate?.(10)` on selfie confirm and petting Biscuit.

## 5. Addendum Polish
- **Consistent nicknames everywhere (`names.ts` + all modules):** Added `preferredName()` preferring trimmed `nickname` over `display_name` and applied it across greetings, `RightNow`, `OrbPair`, `TodayRibbon`, Daily Notes, Mood & Weather, Show Up, Our Little World, and Security help (keeping base `display_name` in Settings/NamePrompt editors). Also wired `last_pet_at`/`last_played_at` into `TownHero`'s `usePup()`.
- **Sheet initial focus & Login ARIA (`Sheet.tsx`, `Login.tsx`):** `Sheet` now focuses the first form field (when present) instead of the Close `✕` button on open; removed conflicting `aria-live="polite"` from `Login`'s `role="alert"`.
- **`reset-other-password` rate limiting:** Added a 3-per-15-minute rate limit backed by `events_feed` (HTTP `429`).
- **Expanded tests:** Extended `copy.test.ts` to also scan `supabase/migrations/*.sql`, added `names.test.ts`, added form-focus stability tests to `Sheet.test.tsx`, added midnight/timezone review-window tests to `moods.test.ts`, and added rate-limit tests to `functions.test.ts`.
- **Today's Booth retake UI (`TodaysBoothTab.tsx`):** Removed the extra `Camera 📸` button on retake so only a centered `Retake photo ↻` button is shown after upload.
