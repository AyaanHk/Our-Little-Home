import { DEFAULT_PET_NAME } from './usePetName'
import { roomItemFor } from './world'

export type BadgeCategory = 'love' | 'habits' | 'play' | 'adventures' | 'milestones'

export interface BadgeDef {
  key: string
  emoji: string
  title: string
  description: string
  howToEarn: string
  category: BadgeCategory
}

export interface BadgeEarnedRow {
  id: string
  badge_key: string
  earned_at: string
}

/**
 * All 16 romantic & cozy badges matching `public.sync_rewards()` in `0032_progressive_unlocks_and_themes.sql`.
 */
export const BADGES: readonly BadgeDef[] = [
  {
    key: 'first_selfie',
    emoji: '📸',
    title: 'First Smile Together',
    description: 'Your very first confirmed daily selfie lives right here in our little album.',
    howToEarn: 'Confirm your first selfie in Show Up',
    category: 'habits',
  },
  {
    key: 'streak_7',
    emoji: '🔥',
    title: 'Seven-Day Spark',
    description: 'A full week of showing up for each other, glowing softly even through busy days.',
    howToEarn: 'Reach a 7-day Show Up streak',
    category: 'habits',
  },
  {
    key: 'streak_30',
    emoji: '🌟',
    title: 'Golden Month Duo',
    description: 'Thirty sweet days of smiling faces and keeping our little promise alive.',
    howToEarn: 'Reach a 30-day Show Up streak',
    category: 'milestones',
  },
  {
    key: 'night_owl_duo',
    emoji: '🦉',
    title: 'Night Owl Duo',
    description: 'Late-night feelings and whispered notes when the whole world is asleep.',
    howToEarn: 'Share 10 feelings or notes between 11 PM and 4 AM',
    category: 'love',
  },
  {
    key: 'love_letter_writer',
    emoji: '💌',
    title: 'Hopeless Romantics',
    description: 'Sealing handwritten words for future mornings makes every day sweeter.',
    howToEarn: 'Send 5 letters in the Mailbox',
    category: 'love',
  },
  {
    key: 'voice_keeper',
    emoji: '🎙️',
    title: 'Falling Asleep to Your Voice',
    description: 'Little audio hugs saved on the shelf to replay whenever you miss that voice.',
    howToEarn: 'Leave 15 voice notes in the Voice Note Drawer',
    category: 'love',
  },
  {
    key: 'capsule_dreamer',
    emoji: '🔮',
    title: 'Time Travelers',
    description: 'Tucking secret keepsakes away for our future selves to unwrap with happy tears.',
    howToEarn: 'Seal 5 capsules in the Capsule Vault',
    category: 'milestones',
  },
  {
    key: 'garden_keepers',
    emoji: '🌷',
    title: 'Garden Keepers',
    description: 'Growing shared dreams step by step until every little seed bursts into bloom.',
    howToEarn: 'Complete 5 goals in the Goals Garden',
    category: 'adventures',
  },
  {
    key: 'quiz_soulmates',
    emoji: '💞',
    title: 'Soulmates in Sync',
    description: 'You know each other down to the tiniest quirks, cravings, and secret wishes.',
    howToEarn: 'Both answer 15 Know-Me Quiz questions',
    category: 'play',
  },
  {
    key: 'this_or_that_sync',
    emoji: '✨',
    title: 'Two Hearts, One Pick',
    description: 'Even when picking blindly, your hearts keep reaching for the very same thing.',
    howToEarn: 'Match on 20 This or That pairs',
    category: 'play',
  },
  {
    key: 'world_travelers',
    emoji: '🗺️',
    title: 'Dream Chasers',
    description: 'Turning pinned daydreams into real memories stamped across our map.',
    howToEarn: 'Stamp 5 bucket list places as visited',
    category: 'adventures',
  },
  {
    key: 'wish_granters',
    emoji: '🎁',
    title: 'Wish Granters',
    description: 'Quietly remembering a revealed wish and making it come true.',
    howToEarn: 'Complete 3 revealed items on the Secret Wishlist',
    category: 'adventures',
  },
  {
    key: 'star_collectors_250',
    emoji: '⭐',
    title: 'Stargazers',
    description: 'Two thousand five hundred shining stars collected from everyday sweetness.',
    howToEarn: 'Collect 2,500 total stars together',
    category: 'milestones',
  },
  {
    key: 'day_100_together',
    emoji: '💯',
    title: '100 Days of Us',
    description: 'One hundred soft mornings, cozy check-ins, and growing love.',
    howToEarn: 'Celebrate 100 days of us',
    category: 'milestones',
  },
  {
    key: 'cuddle_keepers',
    emoji: '🤗',
    title: 'Cuddle Keepers',
    description: 'Fifty tiny taps of warmth—hugs, kisses, flowers, and "miss you"s sent across the screen.',
    howToEarn: 'Send 50 feelings in Reach Out',
    category: 'love',
  },
  {
    key: 'sweet_scribes',
    emoji: '🌸',
    title: 'Sweet Scribes',
    description: 'Filling our gratitude jar and daily notes with affection worth keeping forever.',
    howToEarn: 'Save 30 published daily notes or gratitude hearts',
    category: 'habits',
  },
]

export interface LoveNoteUnlockDef {
  key: string
  emoji: string
  title: string
  milestoneText: string
  body: string
}

/**
 * 4 hidden notes written by the shared pet (e.g. Junie) in their own cute words,
 * unlocked automatically via `evaluate_room_unlocks()` in `0032_progressive_unlocks_and_themes.sql`.
 * Use `formatLoveNoteBody(note, petName)` when displaying so the live pet name appears.
 */
export const LOVE_NOTE_UNLOCKS: readonly LoveNoteUnlockDef[] = [
  {
    key: 'love_note_1',
    emoji: '💌',
    title: 'First Pawprint Note',
    milestoneText: '200 stars or 4 confirmed selfies',
    body: 'Woof! It is {pet}! I tucked this little note under my cozy rug just to say how happy my tail gets whenever you two show up for each other. Every tiny hello makes this whole little home glow warmer!',
  },
  {
    key: 'love_note_2',
    emoji: '💗',
    title: 'From Your Favorite Pup',
    milestoneText: '1,000 stars or a 14-day streak',
    body: 'A thousand stars together already? I did three happy zoomies around the table! Thank you two for leaving so many sweet notes and smiles here—you are officially my favorite cozy duo in the whole universe. — {pet}',
  },
  {
    key: 'love_note_3',
    emoji: '🌙',
    title: 'Under the Same Moon',
    milestoneText: '3,000 stars or 45 days of us',
    body: 'Whenever I peek out the window at night, I know you two are looking up at the very same moon. I promise to keep guarding your memories, napping by your door, and cheering for every hug until I am an old sleepy pup. Love, {pet}',
  },
  {
    key: 'love_note_4',
    emoji: '💖',
    title: 'Forever Keepsake from Me',
    milestoneText: '8,000 stars or 120 days of us',
    body: 'Look at everything we built together—thousands of stars, little notes, whispered wishes, and happy days. I am just a tiny furry mascot, but my pawprint heart knows a forever love when I see one. Big wet nose boops to both of you! — {pet}',
  },
]

export function formatLoveNoteBody(note: Pick<LoveNoteUnlockDef, 'body'>, petName?: string | null): string {
  const safeName = petName?.trim() || DEFAULT_PET_NAME
  return note.body.replaceAll('{pet}', safeName)
}

export type AccentThemeId =
  | 'blush'
  | 'berry_milk'
  | 'lavender'
  | 'mint'
  | 'buttercup'
  | 'cotton_candy'
  | 'pet_paws'
  | 'rose_gold'
  | 'new_year'
  | 'valentines'
  | 'spring_blossom'
  | 'summer_dusk'
  | 'cozy_winter'

export interface AccentThemeDef {
  id: AccentThemeId
  label: string
  unlockKey: string | null
  milestoneText: string
  swatch: string
  lightBg: string
  darkBg: string
  hasPetBackdrop?: boolean
}

/**
 * Full custom themes matching `profiles_accent_theme_valid` & `evaluate_room_unlocks()` in `0032`.
 * `'blush'` and `'berry_milk'` are unlocked by default for everyone (2 default themes at the top).
 */
export const ACCENT_THEMES: readonly AccentThemeDef[] = [
  {
    id: 'blush',
    label: 'Blush Rose',
    unlockKey: null,
    milestoneText: 'Unlocked by default',
    swatch: '#B34065',
    lightBg: '#FFF8F0',
    darkBg: '#2B2234',
  },
  {
    id: 'berry_milk',
    label: 'Berry Milkshake',
    unlockKey: null,
    milestoneText: 'Unlocked by default',
    swatch: '#9E2767',
    lightBg: '#FFF4F9',
    darkBg: '#2B1726',
  },
  {
    id: 'rose_gold',
    label: 'Rose Gold',
    unlockKey: 'theme_rose_gold',
    milestoneText: '750 stars or 10-day streak',
    swatch: '#8C3548',
    lightBg: '#FCF5F3',
    darkBg: '#281C1F',
  },
  {
    id: 'mint',
    label: 'Soft Mint',
    unlockKey: 'theme_mint',
    milestoneText: '2,000 stars or 25-day streak',
    swatch: '#18644D',
    lightBg: '#F1FBF6',
    darkBg: '#132421',
  },
  {
    id: 'cotton_candy',
    label: 'Cotton Candy',
    unlockKey: 'theme_cotton_candy',
    milestoneText: '3,500 stars or 45-day streak',
    swatch: '#2B57A8',
    lightBg: '#F3F8FF',
    darkBg: '#151E33',
  },
  {
    id: 'buttercup',
    label: 'Buttercup Honey',
    unlockKey: 'theme_buttercup',
    milestoneText: '5,500 stars or 70-day streak',
    swatch: '#8C4A0B',
    lightBg: '#FFFBF0',
    darkBg: '#292014',
  },
  {
    id: 'lavender',
    label: 'Lavender Dream',
    unlockKey: 'theme_lavender',
    milestoneText: '7,500 stars or 100 days of us',
    swatch: '#5D38AB',
    lightBg: '#F6F2FF',
    darkBg: '#1D1831',
  },
  {
    id: 'pet_paws',
    label: 'Cozy Paws',
    unlockKey: 'theme_pet_paws',
    milestoneText: 'Reach pet level 15',
    swatch: '#9A4A24',
    lightBg: '#FFF9F2',
    darkBg: '#241A15',
    hasPetBackdrop: true,
  },
  // 5 distinct unlockable palettes (locked in room_unlocks via 0045_distinct_themes_unlocks.sql)
  {
    id: 'spring_blossom',
    label: 'Matcha Latte',
    unlockKey: 'theme_spring_blossom',
    milestoneText: '300 stars or 5 confirmed selfies',
    swatch: '#476828',
    lightBg: '#F6F9EE',
    darkBg: '#192414',
  },
  {
    id: 'summer_dusk',
    label: 'Peach Sherbet',
    unlockKey: 'theme_summer_dusk',
    milestoneText: '1,500 stars or 10 sweet notes',
    swatch: '#B53D19',
    lightBg: '#FFF5ED',
    darkBg: '#2B1813',
  },
  {
    id: 'cozy_winter',
    label: 'Ocean Pearl',
    unlockKey: 'theme_cozy_winter',
    milestoneText: '2,500 stars or 5 letters',
    swatch: '#0E6378',
    lightBg: '#EEF9FB',
    darkBg: '#0F2329',
  },
  {
    id: 'valentines',
    label: 'Cherry Mocha',
    unlockKey: 'theme_valentines',
    milestoneText: '4,500 stars or 30 feelings sent',
    swatch: '#991B33',
    lightBg: '#FBF3F1',
    darkBg: '#261719',
  },
  {
    id: 'new_year',
    label: 'Midnight Starlight',
    unlockKey: 'theme_new_year',
    milestoneText: '6,500 stars or 50 days of us',
    swatch: '#3A3F9E',
    lightBg: '#F1F3FF',
    darkBg: '#12152E',
  },
]

export interface StarMilestone {
  stars: number
  label: string
  rewardHint: string
  emoji: string
}

/**
 * Milestone ladder (NO shop, NO spending — stars only drive levels and automatic unlocks).
 */
export const STAR_LADDER: readonly StarMilestone[] = [
  { stars: 200, label: 'Twinkling Start', rewardHint: 'Fairy lights & Pawprint Note #1', emoji: '✨' },
  { stars: 1000, label: 'Warm Glow', rewardHint: 'Window plant, Rose Gold theme & Pawprint Note #2', emoji: '🪴' },
  { stars: 2000, label: 'Starry Keepsake', rewardHint: 'Soft Mint theme unlocked ✨', emoji: '☁️' },
  { stars: 3500, label: 'Best Friends Forever', rewardHint: "Pet Level 15, Cotton Candy & your pet's Cozy Paws theme", emoji: '🐾' },
  { stars: 6000, label: 'Golden Constellation', rewardHint: 'Tiny scarf for your pup & Buttercup Honey theme', emoji: '🧣' },
  { stars: 7500, label: 'Lavender Horizon', rewardHint: 'Lavender Dream theme unlocked ✨', emoji: '💜' },
  { stars: 10000, label: 'Moonlight Home', rewardHint: 'Moon lamp for the room', emoji: '🌙' },
]

export const STAR_REASON_LABELS: Record<string, { label: string; emoji: string; group: string }> = {
  selfie_confirmed: { label: 'Selfie confirmed', emoji: '📸', group: 'Show Up' },
  selfie_confirm_review: { label: 'Confirmed a selfie', emoji: '✅', group: 'Show Up' },
  show_up_both: { label: 'Both showed up bonus', emoji: '🌟', group: 'Show Up' },
  pet_fed_snack: { label: 'Fed a snack', emoji: '🍓', group: 'Our Little World' },
  pet_cuddle: { label: 'Petted & cuddled', emoji: '🐾', group: 'Our Little World' },
  pet_play: { label: 'Playtime together', emoji: '🎾', group: 'Our Little World' },
  mood_orb: { label: 'Shared mood orb', emoji: '☁️', group: 'Mood & Weather' },
  note: { label: 'Daily note', emoji: '🌸', group: 'Daily Notes' },
  gratitude: { label: 'Gratitude jar heart', emoji: '💛', group: 'Daily Notes' },
  question_answer: { label: 'Question of the Day', emoji: '💭', group: 'Daily Notes' },
  weekly_review: { label: 'Sunday weekly review', emoji: '📖', group: 'Daily Notes' },
  capsule_sealed: { label: 'Sealed a time capsule', emoji: '🔮', group: 'Memories' },
  letter_sent: { label: 'Sealed a letter', emoji: '💌', group: 'Reach Out' },
  promise_given: { label: 'Gave a little promise', emoji: '🎟️', group: 'Reach Out' },
  voice_note: { label: 'Left a voice note', emoji: '🎙️', group: 'Reach Out' },
  timeline_event: { label: 'Added a milestone', emoji: '✨', group: 'Memories' },
  corkboard_pin: { label: 'Pinned a photo', emoji: '📌', group: 'Memories' },
  quiz_answer: { label: 'Know-Me Quiz', emoji: '🎲', group: 'Play Together' },
  this_or_that: { label: 'This or That', emoji: '💞', group: 'Play Together' },
  puzzle_solved: { label: 'Past puzzle bonus', emoji: '🧩', group: 'Play Together' },
  goal_completed: { label: 'Goal bloomed', emoji: '🌷', group: 'Adventures' },
  bucket_place: { label: 'Pinned a dream place', emoji: '🗺️', group: 'Adventures' },
  bucket_visited: { label: 'Visited a bucket place', emoji: '📍', group: 'Adventures' },
  adventure_done: { label: 'Finished an adventure', emoji: '🎡', group: 'Adventures' },
  daily_surprise: { label: 'Daily Surprise Box', emoji: '🎁', group: 'Daily Surprise' },
}

export interface StarReasonRow {
  reason: string
  total: number
  count: number
}

export interface StarLedgerRecentRow {
  id: string
  user_id: string
  amount: number
  reason: string
  created_at: string
}

export interface StarBreakdown {
  total: number
  myTotal: number
  otherTotal: number
  todayEarned: number
  myTodayEarned: number
  byReason: StarReasonRow[]
  recent: StarLedgerRecentRow[]
}

export function badgeFor(key: string): BadgeDef | undefined {
  return BADGES.find((b) => b.key === key)
}

export function loveNoteFor(key: string): LoveNoteUnlockDef | undefined {
  return LOVE_NOTE_UNLOCKS.find((n) => n.key === key)
}

export function accentThemeFor(id: string | null | undefined): AccentThemeDef {
  return ACCENT_THEMES.find((t) => t.id === id) ?? ACCENT_THEMES[0]
}

export function accentThemeByUnlockKey(key: string): AccentThemeDef | undefined {
  return ACCENT_THEMES.find((t) => t.unlockKey === key)
}

export function formatAccentThemeLabel(
  theme: Pick<AccentThemeDef, 'label' | 'hasPetBackdrop'>,
  petName?: string | null,
): string {
  if (!theme.hasPetBackdrop) return theme.label
  const safeName = petName?.trim() || DEFAULT_PET_NAME
  return `${safeName}'s ${theme.label}`
}

export function unlockableMetaFor(key: string): { label: string; emoji: string; kind: 'room' | 'love_note' | 'theme' } | null {
  const room = roomItemFor(key)
  if (room) return { label: room.label, emoji: room.emoji, kind: 'room' }
  const note = loveNoteFor(key)
  if (note) return { label: note.title, emoji: note.emoji, kind: 'love_note' }
  const theme = accentThemeByUnlockKey(key)
  if (theme) return { label: `${theme.label} theme`, emoji: '🎨', kind: 'theme' }
  return null
}

export function isAccentThemeUnlocked(id: string, unlockedKeys: Iterable<string>): boolean {
  const def = ACCENT_THEMES.find((t) => t.id === id)
  if (!def) return false
  if (def.unlockKey === null) return true
  const set = unlockedKeys instanceof Set ? unlockedKeys : new Set(unlockedKeys)
  return set.has(def.unlockKey)
}

export interface GroupedBadges {
  earned: (BadgeDef & { earnedAt: string })[]
  locked: BadgeDef[]
}

export function groupBadges(earnedRows: readonly Pick<BadgeEarnedRow, 'badge_key' | 'earned_at'>[]): GroupedBadges {
  const map = new Map<string, string>()
  for (const row of earnedRows) {
    if (row.badge_key && !map.has(row.badge_key)) {
      map.set(row.badge_key, row.earned_at)
    }
  }
  const earned: (BadgeDef & { earnedAt: string })[] = []
  const locked: BadgeDef[] = []
  for (const def of BADGES) {
    const earnedAt = map.get(def.key)
    if (earnedAt !== undefined) earned.push({ ...def, earnedAt })
    else locked.push(def)
  }
  return { earned, locked }
}

export interface NextMilestoneInfo {
  currentStars: number
  next: StarMilestone | null
  remaining: number
  pct: number
}

export function computeNextMilestone(totalStars: number): NextMilestoneInfo {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalStars) ? totalStars : 0))
  const next = STAR_LADDER.find((m) => safe < m.stars) ?? null
  if (!next) {
    return { currentStars: safe, next: null, remaining: 0, pct: 100 }
  }
  const idx = STAR_LADDER.indexOf(next)
  const prevTarget = idx > 0 ? STAR_LADDER[idx - 1].stars : 0
  const span = Math.max(1, next.stars - prevTarget)
  const pct = Math.max(0, Math.min(100, Math.round(((safe - prevTarget) / span) * 100)))
  return { currentStars: safe, next, remaining: Math.max(0, next.stars - safe), pct }
}

export function isSurpriseOpenedBy(
  surprise: { content?: Record<string, unknown> | null } | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!userId || !surprise?.content) return false
  const opened = surprise.content.opened_by
  return Array.isArray(opened) && opened.includes(userId)
}

export function labelForStarReason(reason: string): { label: string; emoji: string; group: string } {
  const known = STAR_REASON_LABELS[reason]
  if (known) return known
  const pretty = reason.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  return { label: pretty || 'Sweet moment', emoji: '⭐', group: 'Other' }
}

export function groupStarReasons(rows: readonly StarReasonRow[]): { group: string; total: number; count: number }[] {
  const map = new Map<string, { group: string; total: number; count: number }>()
  for (const r of rows) {
    const meta = labelForStarReason(r.reason)
    const cur = map.get(meta.group) ?? { group: meta.group, total: 0, count: 0 }
    cur.total += Number(r.total) || 0
    cur.count += Number(r.count) || 0
    map.set(meta.group, cur)
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total || a.group.localeCompare(b.group))
}

export function parseStarBreakdown(raw: unknown): StarBreakdown | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  const byReason: StarReasonRow[] = Array.isArray(o.byReason)
    ? o.byReason
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({ reason: String(r.reason ?? ''), total: num(r.total), count: num(r.count) }))
        .filter((r) => r.reason.length > 0)
    : []
  const recent: StarLedgerRecentRow[] = Array.isArray(o.recent)
    ? o.recent
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          id: String(r.id ?? ''),
          user_id: String(r.user_id ?? ''),
          amount: num(r.amount),
          reason: String(r.reason ?? ''),
          created_at: String(r.created_at ?? ''),
        }))
        .filter((r) => r.id.length > 0)
    : []

  return {
    total: num(o.total),
    myTotal: num(o.myTotal),
    otherTotal: num(o.otherTotal),
    todayEarned: num(o.todayEarned),
    myTodayEarned: num(o.myTodayEarned),
    byReason,
    recent,
  }
}
