# Our Little Home (version 1.0.0)

A cozy, private web app and installable phone PWA built for two. React + Vite + TypeScript + Tailwind CSS on the frontend, Supabase for sign-in, Postgres, Row Level Security (RLS), Realtime, Storage & Edge Functions, and GitHub Pages for hosting.

## Quick Setup

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase URL & public anon key.
3. Run locally: `npm run dev`
4. Run checks: `npm run lint`, `npm run typecheck:functions`, `npm test`, `npm run build`
5. Build release zip: `npm run zip:release`

## How to Update Your Live Home

See [`DEPLOY_AND_UPDATE_GUIDE.md`](DEPLOY_AND_UPDATE_GUIDE.md) for the plain-language, step-by-step guide:
1. Download a full backup first (**Settings → Backup & Export**).
2. Run new SQL migrations `0038` through `0045` in exact order in Supabase SQL Editor.
3. Deploy the updated Edge Functions (`notify-due`, `send-push`, `cleanup-selfies`, `reset-other-password`).
4. Push v1.0.0 to GitHub and verify the Keepalive workflow is enabled.
5. Open v1.0.0 on both phones, then turn off public Realtime access.

## Documentation & History

- [`PROGRESS.md`](PROGRESS.md) — Status of all 133 audit items (`C`, `S`, `UI`, `K`, `N`, `R`, `CP`, `T`).
- [`DEPLOY_AND_UPDATE_GUIDE.md`](DEPLOY_AND_UPDATE_GUIDE.md) — Non-technical upgrade walkthrough.
- [`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md) — Tested backup restore guide.
- [`changes.md`](changes.md) — Release notes & changelog.
- [`e2e/two-accounts.spec.ts`](e2e/two-accounts.spec.ts) — Two-account E2E flow specification for local Supabase.

## Privacy Guarantee

Strictly locked to **2 accounts** via PostgreSQL Row Level Security. Sealed letters, locked time capsules, private drafts, unrevealed wishes, private wishlist claims, hidden planted surprises, and unrevealed love reasons are blocked by the database itself. No ads, no trackers, no public sign-ups.
