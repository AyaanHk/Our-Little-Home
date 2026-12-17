import { rand } from './rand'
import { todayIn } from './time'

export type SelfieStatus = 'pending' | 'confirmed' | 'retry'

export interface SelfieRow {
  id: string
  created_at: string
  author_id: string
  day: string
  storage_path: string | null
  pose_prompt: string | null
  status: SelfieStatus
  confirmed_by: string | null
  confirmed_at: string | null
  reaction: string | null
  comment: string | null
  image_expires_at: string
  image_deleted_at: string | null
}

/** Cozy, playful daily pose prompts — deterministic per day so both people get the same one. */
export const POSE_PROMPTS: readonly string[] = [
  'Peace sign with your coziest smile',
  'Hold up something blue near your face',
  'Sleepy morning face (messy hair counts!)',
  'Make a little hand heart by your cheek',
  'Cheers with whatever drink is closest to you',
  'Peek over a blanket, cushion, or sleeve',
  'Hold up something yellow or sunny',
  'Big goofy grin at the camera',
  'Wave hello like you just spotted me across the room',
  'Rest your chin on your hand and smile',
  'Give a tiny salute from wherever you are',
  'Hold up a pen, book, or notebook nearby',
  'Frame your face with both hands like a sunflower',
  'Scrunch your nose in the silliest way you can',
  'Show a little peek of the sky or your window',
  'Thumbs up with your proudest expression',
  'Puff your cheeks like a tiny chipmunk',
  'Wink and point at the camera',
  'Hold up something soft or cozy',
  'Double peace signs!',
  'Close your eyes and give your happiest smile',
  'Hold up your favourite snack or mug right now',
  'Dramatic surprised face as if a puppy just walked in',
  'Peek-a-boo with one hand half-covering your smile',
  'Raise one eyebrow like a tiny detective',
  'Hold up something green or leafy',
  'Show off your sweater, sleeves, or comfy outfit',
  'Make star fingers next to your cheek',
  'Tilt your head and give a warm hello',
  'Hold up three fingers and smile wide',
  'Cozy stretch with both hands up',
  'Hold up something pink, purple, or pastel',
  'Look slightly to the side like a storybook portrait',
  'Write today’s day number in the air or on a tiny scrap',
  'Give your best tiny-cat whiskers with your fingers',
  'Just you, right now, exactly as you are',
]

export const REACTION_STICKERS = ['💗', '🥹', '✨', '🌸', '☀️', '🫶'] as const

const DAY_MS = 86_400_000
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

function hashDay(day: string): number {
  let h = 2166136261
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 100_000
}

/** Deterministic daily pose prompt for a YYYY-MM-DD calendar date. */
export function poseForDay(day: string): string {
  const index = Math.floor(rand(hashDay(day), 17) * POSE_PROMPTS.length)
  return POSE_PROMPTS[index] ?? POSE_PROMPTS[0]
}

/** Returns YYYY-MM-DD shifted by `deltaDays` calendar days (UTC calendar math). */
export function shiftDay(day: string, deltaDays: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`)
  return new Date(ms + deltaDays * DAY_MS).toISOString().slice(0, 10)
}

/** ISO 8601 week key (`IYYY-IW`, e.g. `2026-50`) matching Postgres `to_char(d, 'IYYY-IW')`. */
export function isoWeekKey(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  const isoDow = d.getUTCDay() || 7 // Mon = 1 .. Sun = 7
  d.setUTCDate(d.getUTCDate() + 4 - isoDow)
  const isoYear = d.getUTCFullYear()
  const jan1 = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil(((d.getTime() - jan1.getTime()) / DAY_MS + 1) / 7)
  return `${isoYear}-${String(week).padStart(2, '0')}`
}

export interface StreakSummary {
  current: number
  best: number
  graceUsedThisWeek: boolean
  graceDays: string[]
  totalBothDays: number
  activeCutoff: string
}

interface WalkResult {
  length: number
  graceDays: string[]
  usedWeeks: Set<string>
}

function walkStreakEndingAt(
  startDay: string,
  firstDay: string,
  bothSet: Set<string>,
  skipStartIfMissing: boolean,
): WalkResult {
  const usedWeeks = new Set<string>()
  const graceDays: string[] = []
  let pending: { day: string; wk: string }[] = []
  let length = 0

  let d = startDay
  if (skipStartIfMissing && !bothSet.has(d)) {
    d = shiftDay(d, -1)
  }

  while (d >= firstDay) {
    if (bothSet.has(d)) {
      length += 1
      for (const p of pending) {
        usedWeeks.add(p.wk)
        graceDays.push(p.day)
      }
      pending = []
    } else {
      const wk = isoWeekKey(d)
      if (usedWeeks.has(wk) || pending.some((p) => p.wk === wk)) {
        break
      }
      pending.push({ day: d, wk })
    }
    d = shiftDay(d, -1)
  }

  graceDays.sort()
  return { length, graceDays, usedWeeks }
}

/**
 * Shared Show Up streak: days where BOTH people have a confirmed selfie.
 * - Active cutoff is the earlier of the two local dates (later time zone decides the rollover).
 * - Today is skipped if not yet both-confirmed so an active streak never drops mid-day.
 * - Allows 1 automatic grace day per ISO week.
 */
export function computeStreak(
  rows: Pick<SelfieRow, 'author_id' | 'day' | 'status'>[],
  meId: string,
  otherId: string | null,
  myTz: string,
  otherTz: string | null,
  now: Date = new Date(),
): StreakSummary {
  const myToday = todayIn(myTz, now)
  const otherToday = todayIn(otherTz || myTz, now)
  const activeCutoff = myToday <= otherToday ? myToday : otherToday

  if (!otherId) {
    return {
      current: 0,
      best: 0,
      graceUsedThisWeek: false,
      graceDays: [],
      totalBothDays: 0,
      activeCutoff,
    }
  }

  const mine = new Set<string>()
  const theirs = new Set<string>()
  for (const r of rows) {
    if (r.status !== 'confirmed') continue
    if (r.author_id === meId) mine.add(r.day)
    else if (r.author_id === otherId) theirs.add(r.day)
  }

  const allBothDays: string[] = []
  for (const day of mine) {
    if (theirs.has(day)) allBothDays.push(day)
  }
  allBothDays.sort()

  if (allBothDays.length === 0) {
    return {
      current: 0,
      best: 0,
      graceUsedThisWeek: false,
      graceDays: [],
      totalBothDays: 0,
      activeCutoff,
    }
  }

  const firstDay = allBothDays[0]
  const allBothSet = new Set(allBothDays)
  const activeBothDays = allBothDays.filter((d) => d <= activeCutoff)
  const activeBothSet = new Set(activeBothDays)

  const currentWalk =
    activeBothDays.length > 0
      ? walkStreakEndingAt(activeCutoff, activeBothDays[0], activeBothSet, true)
      : { length: 0, graceDays: [], usedWeeks: new Set<string>() }

  let best = currentWalk.length
  for (const endDay of allBothDays) {
    const w = walkStreakEndingAt(endDay, firstDay, allBothSet, false)
    if (w.length > best) best = w.length
  }

  return {
    current: currentWalk.length,
    best,
    graceUsedThisWeek: currentWalk.usedWeeks.has(isoWeekKey(activeCutoff)),
    graceDays: currentWalk.graceDays,
    totalBothDays: allBothDays.length,
    activeCutoff,
  }
}

export interface MonthGridCell {
  day: string | null
  dayNumber: number | null
  isToday: boolean
  isFuture: boolean
  mine: SelfieRow | null
  theirs: SelfieRow | null
  bothConfirmed: boolean
  anyConfirmed: boolean
}

function formatYmd(year: number, monthIndex0: number, dayNum: number): string {
  const m = String(monthIndex0 + 1).padStart(2, '0')
  const d = String(dayNum).padStart(2, '0')
  return `${String(year).padStart(4, '0')}-${m}-${d}`
}

/**
 * Builds a Monday-first calendar grid (`weeks x 7`) for Faces Over Time.
 * Leading/trailing cells outside the month have `day: null` and `dayNumber: null`.
 */
export function buildMonthGrid(
  year: number,
  monthIndex0: number,
  rows: SelfieRow[],
  meId: string,
  otherId: string | null,
  today: string,
): MonthGridCell[][] {
  const byDay = new Map<string, { mine: SelfieRow | null; theirs: SelfieRow | null }>()
  for (const r of rows) {
    const entry = byDay.get(r.day) ?? { mine: null, theirs: null }
    if (r.author_id === meId) entry.mine = r
    else if (otherId && r.author_id === otherId) entry.theirs = r
    byDay.set(r.day, entry)
  }

  const first = new Date(Date.UTC(year, monthIndex0, 1))
  const leadPad = (first.getUTCDay() + 6) % 7 // Mon = 0 .. Sun = 6
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate()

  const cells: MonthGridCell[] = []
  const emptyCell = (): MonthGridCell => ({
    day: null,
    dayNumber: null,
    isToday: false,
    isFuture: false,
    mine: null,
    theirs: null,
    bothConfirmed: false,
    anyConfirmed: false,
  })

  for (let i = 0; i < leadPad; i++) cells.push(emptyCell())

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const day = formatYmd(year, monthIndex0, dayNum)
    const entry = byDay.get(day)
    const mine = entry?.mine ?? null
    const theirs = entry?.theirs ?? null
    const myConfirmed = mine?.status === 'confirmed'
    const theirConfirmed = theirs?.status === 'confirmed'
    cells.push({
      day,
      dayNumber: dayNum,
      isToday: day === today,
      isFuture: day > today,
      mine,
      theirs,
      bothConfirmed: myConfirmed && theirConfirmed,
      anyConfirmed: myConfirmed || theirConfirmed,
    })
  }

  while (cells.length % 7 !== 0) cells.push(emptyCell())

  const weeks: MonthGridCell[][] = []
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7))
  }
  return weeks
}

/**
 * Returns the same calendar day in the previous month, clamping to the previous month's
 * last day when needed (e.g. 2026-03-31 -> 2026-02-28, 2024-03-31 -> 2024-02-29, 2026-01-15 -> 2025-12-15).
 */
export function sameDayLastMonth(today: string): string | null {
  const m = DATE_ONLY.exec(today)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2]) // 1..12
  const day = Number(m[3]) // 1..31
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const prevYear = month === 1 ? year - 1 : year
  const prevMonth = month === 1 ? 12 : month - 1
  const maxDayInPrev = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate()
  const clampedDay = Math.min(day, maxDayInPrev)

  return `${String(prevYear).padStart(4, '0')}-${String(prevMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

export interface StreakMilestone {
  days: number
  emoji: string
  title: string
  note: string
}

export const STREAK_MILESTONES: readonly StreakMilestone[] = [
  { days: 3, emoji: '🌱', title: '3 days', note: 'A cozy little rhythm' },
  { days: 7, emoji: '✨', title: '7 days', note: 'One whole week showing up' },
  { days: 14, emoji: '🌸', title: '14 days', note: 'Two glowing weeks' },
  { days: 30, emoji: '🌙', title: '30 days', note: 'A whole moon of hellos' },
]

export interface ServerStreakDay {
  day: string
  kind: 'both' | 'grace' | 'open'
}

export interface ServerStreakSummary extends StreakSummary {
  recentDays: ServerStreakDay[]
}

export interface WeeklyRecap {
  starsEarned: number
  daysShownUp: number
  topReaction: string | null
  feelingsCount?: number
}

/** Computes a gentle Sunday recap from the current week's selfies, star entries, and warmth sent. */
export function buildWeeklyRecap(
  weekSelfies: Pick<SelfieRow, 'author_id' | 'day' | 'status' | 'reaction'>[],
  weekStars: { amount: number }[],
  feelingsCount?: number,
): WeeklyRecap {
  const starsEarned = weekStars.reduce(
    (sum, row) => sum + (Number.isFinite(Number(row.amount)) ? Number(row.amount) : 0),
    0,
  )

  const confirmedByDay = new Map<string, Set<string>>()
  const reactionCounts = new Map<string, number>()

  for (const s of weekSelfies) {
    if (s.status === 'confirmed') {
      const authors = confirmedByDay.get(s.day) ?? new Set<string>()
      authors.add(s.author_id)
      confirmedByDay.set(s.day, authors)
    }
    const r = s.reaction?.trim()
    if (r) {
      reactionCounts.set(r, (reactionCounts.get(r) ?? 0) + 1)
    }
  }

  let daysShownUp = 0
  for (const authors of confirmedByDay.values()) {
    if (authors.size >= 2) daysShownUp += 1
  }

  let topReaction: string | null = null
  let bestCount = 0
  for (const [emoji, count] of reactionCounts.entries()) {
    if (count > bestCount) {
      bestCount = count
      topReaction = emoji
    }
  }

  return {
    starsEarned,
    daysShownUp,
    topReaction,
    ...(typeof feelingsCount === 'number' ? { feelingsCount } : {}),
  }
}
