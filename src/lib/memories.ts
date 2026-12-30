import { zonedWallClockToDate } from './reachOut'
import { todayIn } from './time'

export type CapsuleRecipient = 'a' | 'b' | 'both' | 'self'

export interface CapsuleRow {
  id: string
  created_at: string
  author_id: string
  to: CapsuleRecipient
  title: string | null
  body: string | null
  photo_path: string | null
  voice_path: string | null
  unlock_at: string
  opened_at: string | null
  opened_a_at?: string | null
  opened_b_at?: string | null
}

export interface UpcomingCapsuleRow {
  id: string
  author_id: string
  to?: CapsuleRecipient
  unlock_at: string
}

export interface TimelineEventRow {
  id: string
  created_at: string
  created_by: string | null
  title: string
  event_date: string
  emoji: string | null
  description: string | null
  photo_path: string | null
  deleted_at: string | null
  other_side?: string | null
}

export interface CorkboardItemRow {
  id: string
  created_at: string
  created_by: string | null
  photo_path: string
  caption: string | null
  x: number
  y: number
  rotation: number
  z: number
  stickers: string[]
  deleted_at: string | null
}

export interface OnThisDayRpcRow {
  id: string
  kind: string
  note_kind: string | null
  memory_date?: string | null
  event_date?: string | null
  author_id: string | null
  title: string | null
  body: string | null
  emoji: string | null
  photo_path: string | null
}

/** Shared parser for `on_this_day_memories` RPC row arrays (C-11, S-32). */
export function parseOnThisDayRows(rows: unknown, todayStr: string): OnThisDayItem[] {
  if (!Array.isArray(rows)) return []
  const matched: OnThisDayItem[] = []
  for (const raw of rows as OnThisDayRpcRow[]) {
    const memDate = raw?.memory_date ?? raw?.event_date
    if (!memDate) continue
    const match = matchOnThisDay(todayStr, memDate)
    if (!match) continue
    const kind: OnThisDayItemKind =
      raw.kind === 'timeline' ||
      raw.kind === 'jar' ||
      raw.kind === 'letter' ||
      raw.kind === 'place' ||
      raw.kind === 'voice'
        ? raw.kind
        : 'note'
    const noteKind: 'sweet' | 'wish' = raw.note_kind === 'wish' ? 'wish' : 'sweet'
    const itemId = raw.id.startsWith(`${kind}-`) ? raw.id : `${kind}-${raw.id}`
    const defaultTitle =
      kind === 'timeline'
        ? 'Milestone'
        : kind === 'jar'
          ? 'Gratitude jar'
          : kind === 'letter'
            ? 'Opened love letter'
            : kind === 'place'
              ? 'Visited place'
              : kind === 'voice'
                ? 'Voice note'
                : noteKind === 'wish'
                  ? 'Little wish'
                  : 'Sweet note'
    matched.push({
      id: itemId,
      kind,
      noteKind: kind === 'note' ? noteKind : undefined,
      date: memDate,
      match,
      authorId: raw.author_id,
      emoji: raw.emoji || undefined,
      title: raw.title || defaultTitle,
      body: raw.body,
      photoPath: raw.photo_path,
      bucket: 'memories',
    })
  }
  return matched
}

/** Picks the best preview item for the Home card: sweet note first, then timeline story. */
export function pickHomeOnThisDayPreview(items: OnThisDayItem[]): { snippet: string | null; photoPath: string | null; title: string | null } {
  const sweet = items.find((i) => i.kind === 'note' && i.noteKind !== 'wish' && i.body?.trim())
  const timeline = items.find((i) => i.kind === 'timeline' && (i.body?.trim() || i.title?.trim()))
  const chosen = sweet ?? timeline ?? items.find((i) => i.body?.trim() || i.title?.trim()) ?? null
  if (!chosen) return { snippet: null, photoPath: null, title: null }
  const raw = (chosen.body?.trim() || chosen.title?.trim() || '').split('\n')[0]
  const snippet = raw.length > 120 ? `${raw.slice(0, 120).replace(/\s+\S*$/, '')}…` : raw
  return {
    snippet: snippet || null,
    photoPath: chosen.photoPath ?? null,
    title: chosen.title ?? null,
  }
}

export type OnThisDayItemKind = 'note' | 'timeline' | 'jar' | 'letter' | 'place' | 'voice'

export interface OnThisDayMatch {
  kind: 'year' | 'month'
  diff: number
  label: string
}

export interface OnThisDayItem {
  id: string
  kind: OnThisDayItemKind
  date: string
  match: OnThisDayMatch
  authorId?: string | null
  title?: string | null
  body?: string | null
  emoji?: string | null
  photoPath?: string | null
  bucket?: 'memories'
  noteKind?: 'sweet' | 'wish'
}

export interface OnThisDayGroup {
  label: string
  kind: 'year' | 'month'
  diff: number
  items: OnThisDayItem[]
}

export interface CapsuleUnlockPreset {
  id: string
  label: string
  iso: string
  hint: string
}

export interface AnniversaryMilestone {
  id: string
  title: string
  event_date: string
  emoji: string
  description: string
  isAnniversary: true
}

export interface CorkboardStickerOption {
  id: string
  emoji: string
  label: string
}

export const TIMELINE_EMOJIS: readonly string[] = [
  '🎬',
  '💐',
  '💌',
  '🥂',
  '📸',
  '🌙',
  '🏆',
  '🌸',
  '🎶',
  '💍',
  '✈️',
  '🎂',
  '🐾',
  '♾️',
  '🏡',
  '🎉',
  '🪴',
  '🕊️',
]

export const MAX_CORKBOARD_STICKERS = 2

export const CORKBOARD_STICKERS: readonly CorkboardStickerOption[] = [
  { id: 'tape', emoji: '🎀', label: 'Washi tape' },
  { id: 'sparkle', emoji: '✨', label: 'Sparkle' },
  { id: 'heart', emoji: '💗', label: 'Heart' },
  { id: 'star', emoji: '⭐', label: 'Star' },
  { id: 'flower', emoji: '🌸', label: 'Blossom' },
  { id: 'cloud', emoji: '☁️', label: 'Cloud' },
  { id: 'paw', emoji: '🐾', label: 'Paw print' },
  { id: 'ribbon', emoji: '🎀', label: 'Ribbon' },
  { id: 'moon', emoji: '🌙', label: 'Moon' },
]

/** Cleans corkboard sticker lists: strings only, drops legacy 'pushpin', deduplicates, max 2. */
export function normalizeCorkboardStickers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || id === 'pushpin' || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= MAX_CORKBOARD_STICKERS) break
  }
  return out
}

export const TIMELINE_EDIT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
export const TIMELINE_DELETE_WINDOW_MS = 48 * 60 * 60 * 1000

/** True while a timeline milestone is still within the 30-day edit window (S-30). */
export function canEditTimelineEvent(
  row: Pick<TimelineEventRow, 'created_at' | 'deleted_at'>,
  now: Date = new Date(),
): boolean {
  if (row.deleted_at) return false
  const createdMs = Date.parse(row.created_at)
  if (!Number.isFinite(createdMs)) return false
  return now.getTime() - createdMs <= TIMELINE_EDIT_WINDOW_MS
}

/** True while the creator is still within the 48-hour (2-day) delete window. */
export function canDeleteTimelineEvent(
  row: Pick<TimelineEventRow, 'created_at' | 'created_by' | 'deleted_at'>,
  meId: string,
  now: Date = new Date(),
): boolean {
  if (!meId || row.created_by !== meId || row.deleted_at) return false
  const createdMs = Date.parse(row.created_at)
  if (!Number.isFinite(createdMs)) return false
  return now.getTime() - createdMs <= TIMELINE_DELETE_WINDOW_MS
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

function parseDateParts(isoDay: string): { year: number; month: number; day: number } | null {
  const m = DATE_RE.exec(isoDay)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  return { year, month, day }
}

function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function addMonthsClamped(isoDay: string, months: number): string {
  const parts = parseDateParts(isoDay)
  if (!parts) return isoDay
  const totalMonths = parts.year * 12 + (parts.month - 1) + months
  const year = Math.floor(totalMonths / 12)
  const month = (totalMonths % 12) + 1
  const day = Math.min(parts.day, daysInMonth(year, month))
  return formatDateParts(year, month, day)
}

function addDays(isoDay: string, days: number): string {
  const ms = Date.parse(`${isoDay}T00:00:00Z`) + days * DAY_MS
  return new Date(ms).toISOString().slice(0, 10)
}

/** Cozy unlock presets for sealing a new time capsule at 12:00 AM local time. */
export function capsuleUnlockPresets(timeZone: string, now: Date = new Date()): CapsuleUnlockPreset[] {
  const tz = timeZone || 'UTC'
  const todayStr = todayIn(tz, now)
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  const defs: Array<{ id: string; label: string; months: number }> = [
    { id: '1m', label: 'Next month', months: 1 },
    { id: '3m', label: 'In 3 months', months: 3 },
    { id: '6m', label: 'In 6 months', months: 6 },
    { id: '1y', label: 'In 1 year', months: 12 },
  ]

  return defs.map((def) => {
    const targetDay = addMonthsClamped(todayStr, def.months)
    const dt = zonedWallClockToDate(targetDay, 0, 0, tz)
    return {
      id: def.id,
      label: def.label,
      iso: dt.toISOString(),
      hint: `${fmt.format(dt)} · 12:00 AM`,
    }
  })
}

export const CAPSULE_EDIT_WINDOW_MS = 30 * 60 * 1000

/** True only while the author is within the 30-minute edit/delete window on an unopened sealed capsule. */
export function canModifyCapsule(
  cap: Pick<CapsuleRow, 'author_id' | 'created_at' | 'unlock_at' | 'opened_at'>,
  meId: string,
  now: Date = new Date(),
): boolean {
  if (!meId || cap.author_id !== meId || cap.opened_at) return false
  const nowMs = now.getTime()
  const unlockMs = Date.parse(cap.unlock_at)
  const createdMs = Date.parse(cap.created_at)
  if (!Number.isFinite(unlockMs) || !Number.isFinite(createdMs)) return false
  if (unlockMs <= nowMs) return false
  return nowMs - createdMs <= CAPSULE_EDIT_WINDOW_MS
}

/** Whole minutes remaining in the 30-minute edit/delete window (0 once expired). */
export function capsuleEditMinutesLeft(createdAt: string, now: Date = new Date()): number {
  const createdMs = Date.parse(createdAt)
  if (!Number.isFinite(createdMs)) return 0
  const remainingMs = createdMs + CAPSULE_EDIT_WINDOW_MS - now.getTime()
  if (remainingMs <= 0) return 0
  return Math.max(1, Math.ceil(remainingMs / 60_000))
}

/** Friendly countdown string for a capsule unlock timestamp. */
export function countdownLabel(unlockAt: string, now: Date = new Date()): string {
  const unlockMs = Date.parse(unlockAt)
  if (!Number.isFinite(unlockMs)) return 'Ready to open ✨'
  const diffMs = unlockMs - now.getTime()
  if (diffMs <= 0) return 'Ready to open ✨'

  const minutes = Math.ceil(diffMs / 60_000)
  if (minutes < 60) {
    return minutes === 1 ? 'Unlocks in 1 minute' : `Unlocks in ${minutes} minutes`
  }

  const hours = Math.round(diffMs / 3_600_000)
  if (diffMs < DAY_MS) {
    const clampedHours = Math.max(1, Math.min(23, hours))
    return clampedHours === 1 ? 'Unlocks in 1 hour' : `Unlocks in ${clampedHours} hours`
  }

  const days = Math.ceil(diffMs / DAY_MS)
  return days === 1 ? 'Unlocks in 1 day' : `Unlocks in ${days} days`
}

/** Auto-computed milestones from `app_settings.start_date` reached on or before `todayStr`. */
export function buildAnniversaries(startDate: string | null | undefined, todayStr: string): AnniversaryMilestone[] {
  if (!startDate) return []
  const startParts = parseDateParts(startDate)
  const todayParts = parseDateParts(todayStr)
  if (!startParts || !todayParts || startDate > todayStr) return []

  const results: AnniversaryMilestone[] = []
  const pushIfReached = (milestone: AnniversaryMilestone) => {
    if (milestone.event_date <= todayStr) results.push(milestone)
  }

  pushIfReached({
    id: 'anniv-1m',
    title: '1 month of us',
    event_date: addMonthsClamped(startDate, 1),
    emoji: '🌱',
    description: 'One whole month in our little corner.',
    isAnniversary: true,
  })

  pushIfReached({
    id: 'anniv-100d',
    title: '100 days of us',
    event_date: addDays(startDate, 99),
    emoji: '💯',
    description: 'One hundred days of showing up for each other.',
    isAnniversary: true,
  })

  pushIfReached({
    id: 'anniv-6m',
    title: '6 months of us',
    event_date: addMonthsClamped(startDate, 6),
    emoji: '🌸',
    description: 'Half a year of memories tucked away together.',
    isAnniversary: true,
  })

  const maxYears = Math.max(0, todayParts.year - startParts.year)
  for (let y = 1; y <= maxYears; y += 1) {
    const eventDate = addMonthsClamped(startDate, y * 12)
    if (eventDate > todayStr) break
    pushIfReached({
      id: `anniv-${y}y`,
      title: y === 1 ? '1 year of us' : `${y} years of us`,
      event_date: eventDate,
      emoji: '✨',
      description: y === 1 ? 'A full turn around the sun together.' : `${y} turns around the sun together.`,
      isAnniversary: true,
    })
  }

  return results.sort((a, b) => b.event_date.localeCompare(a.event_date))
}

/** Clamps corkboard coordinates, tilt, and layer z-index to the database's valid bounds. */
export function isCapsuleOpenedBy(
  cap: Pick<CapsuleRow, 'to' | 'opened_at' | 'opened_a_at' | 'opened_b_at'>,
  myRole?: 'a' | 'b' | null,
): boolean {
  if (cap.to === 'both' && myRole) {
    return Boolean((myRole === 'a' ? cap.opened_a_at : cap.opened_b_at) ?? cap.opened_at)
  }
  return Boolean(cap.opened_at ?? (myRole === 'a' ? cap.opened_a_at : myRole === 'b' ? cap.opened_b_at : null))
}

/** True only when the current user is an intended recipient of this capsule (C4 + C5). */
export function canUnsealCapsule(
  cap: Pick<CapsuleRow, 'author_id' | 'to'>,
  meId: string,
  myRole?: 'a' | 'b' | null,
): boolean {
  if (!meId) return false
  if (cap.to === 'self') return cap.author_id === meId
  if (cap.to === 'both') return true
  if (myRole) return cap.to === myRole
  return cap.author_id !== meId
}

export interface DayMilestoneInfo {
  kind: 'anniversary' | 'days'
  days: number
  years?: number
}

/**
 * Real calendar anniversary & day-milestone check for the Home celebration banner (S1).
 * Uses `addMonthsClamped` so leap years & Feb 29 start dates match the real calendar date
 * instead of naive `days % 365 === 0`.
 */
export function anniversaryBannerForDay(
  startDate: string | null | undefined,
  todayStr: string,
): DayMilestoneInfo | null {
  if (!startDate) return null
  const startParts = parseDateParts(startDate)
  const todayParts = parseDateParts(todayStr)
  if (!startParts || !todayParts || startDate > todayStr) return null

  const days =
    Math.round((Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY_MS) + 1

  const yearDiff = todayParts.year - startParts.year
  if (yearDiff >= 1 && addMonthsClamped(startDate, yearDiff * 12) === todayStr) {
    return { kind: 'anniversary', days, years: yearDiff }
  }

  if (
    days === 7 ||
    days === 14 ||
    days === 30 ||
    days === 50 ||
    days === 100 ||
    days === 111 ||
    days === 200 ||
    days === 222 ||
    days === 333 ||
    days === 500 ||
    days === 1000 ||
    (days >= 300 && days % 100 === 0)
  ) {
    return { kind: 'days', days }
  }

  return null
}

export interface UpcomingAnniversary {
  title: string
  event_date: string
  sleepsLeft: number
}

/** Returns the closest upcoming milestone anniversary after `todayStr` (for "the next star on the path"). */
export function nextUpcomingAnniversary(
  startDate: string | null | undefined,
  todayStr: string,
): UpcomingAnniversary | null {
  if (!startDate) return null
  const startParts = parseDateParts(startDate)
  const todayParts = parseDateParts(todayStr)
  if (!startParts || !todayParts || startDate > todayStr) return null

  const candidates: Array<{ title: string; event_date: string }> = [
    { title: '1 month of us', event_date: addMonthsClamped(startDate, 1) },
    { title: '100 days of us', event_date: addDays(startDate, 99) },
    { title: '6 months of us', event_date: addMonthsClamped(startDate, 6) },
  ]
  const yearsAhead = Math.max(1, todayParts.year - startParts.year + 1)
  for (let y = 1; y <= yearsAhead; y += 1) {
    candidates.push({
      title: y === 1 ? '1 year of us' : `${y} years of us`,
      event_date: addMonthsClamped(startDate, y * 12),
    })
  }

  const next = candidates
    .filter((c) => c.event_date > todayStr)
    .sort((a, b) => a.event_date.localeCompare(b.event_date))[0]
  if (!next) return null

  const sleepsLeft = Math.max(
    1,
    Math.round((Date.parse(`${next.event_date}T00:00:00Z`) - Date.parse(`${todayStr}T00:00:00Z`)) / DAY_MS),
  )
  return { ...next, sleepsLeft }
}

/** Clamps corkboard coordinates keeping the pin inside board bounds using safe horizontal/vertical margins (%). */
export function clampCorkboardCoordsWithMargin(
  x: number,
  y: number,
  rotation: number,
  z: number,
  marginX = 0,
  marginY = 0,
): { x: number; y: number; rotation: number; z: number } {
  const safe = (val: number, fallback: number, min: number, max: number) => {
    const n = Number.isFinite(val) ? val : fallback
    return Math.min(max, Math.max(min, n))
  }
  const minX = Math.min(48, Math.max(0, marginX))
  const maxX = Math.max(52, Math.min(100, 100 - minX))
  const minY = Math.min(48, Math.max(0, marginY))
  const maxY = Math.max(52, Math.min(100, 100 - minY))
  return {
    x: Math.round(safe(x, 50, minX, maxX) * 10) / 10,
    y: Math.round(safe(y, 50, minY, maxY) * 10) / 10,
    rotation: Math.round(safe(rotation, 0, -45, 45) * 10) / 10,
    z: Math.round(safe(z, 1, 0, 1000)),
  }
}

export function clampCorkboardCoords(
  x: number,
  y: number,
  rotation: number,
  z: number,
): { x: number; y: number; rotation: number; z: number } {
  return clampCorkboardCoordsWithMargin(x, y, rotation, z, 0, 0)
}

const PIN_SLOTS: ReadonlyArray<{ x: number; y: number; rotation: number }> = [
  { x: 26, y: 26, rotation: -4 },
  { x: 56, y: 24, rotation: 3 },
  { x: 72, y: 40, rotation: -6 },
  { x: 30, y: 56, rotation: 5 },
  { x: 60, y: 60, rotation: -3 },
  { x: 42, y: 38, rotation: 4 },
  { x: 68, y: 72, rotation: -5 },
  { x: 26, y: 74, rotation: 6 },
]

/** Deterministic scattered initial layout so newly pinned photos do not stack directly on top of each other. */
export function defaultPinLayout(index: number): { x: number; y: number; rotation: number; z: number } {
  const safeIndex = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0
  const slot = PIN_SLOTS[safeIndex % PIN_SLOTS.length]
  const cycle = Math.floor(safeIndex / PIN_SLOTS.length)
  const offset = (cycle % 4) * 3
  return clampCorkboardCoords(
    slot.x + (cycle % 2 === 0 ? offset : -offset),
    slot.y + (cycle % 2 === 0 ? offset : -offset),
    slot.rotation,
    safeIndex + 1,
  )
}

/** Matches a candidate calendar day (`YYYY-MM-DD`) on the same day-of-month in an earlier month or earlier year. */
export function matchOnThisDay(targetDay: string, candidateDay: string): OnThisDayMatch | null {
  const target = parseDateParts(targetDay)
  const candidate = parseDateParts(candidateDay)
  if (!target || !candidate) return null
  if (candidateDay >= targetDay) return null
  if (candidate.day !== target.day) return null

  if (candidate.month === target.month && target.year > candidate.year) {
    const diff = target.year - candidate.year
    return {
      kind: 'year',
      diff,
      label: diff === 1 ? '1 year ago' : `${diff} years ago`,
    }
  }

  const totalMonths = (target.year - candidate.year) * 12 + (target.month - candidate.month)
  if (totalMonths < 1) return null
  return {
    kind: 'month',
    diff: totalMonths,
    label: totalMonths === 1 ? '1 month ago' : `${totalMonths} months ago`,
  }
}

/** Groups matching On This Day memories by label ("1 year ago", "3 months ago"), yearly anniversaries first. */
export function groupOnThisDay(items: OnThisDayItem[]): OnThisDayGroup[] {
  const map = new Map<string, OnThisDayGroup>()
  for (const item of items) {
    const existing = map.get(item.match.label)
    if (existing) {
      existing.items.push(item)
    } else {
      map.set(item.match.label, {
        label: item.match.label,
        kind: item.match.kind,
        diff: item.match.diff,
        items: [item],
      })
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'year' ? -1 : 1
    return a.diff - b.diff
  })
}
