import type { CornerData } from './cornerData'
import { addMonthsClamped } from './memories'
import { moodFor, weatherFor } from './moods'
import { localClockParts } from './reachOut'

export type SkyPart = 'dawn' | 'day' | 'sunset' | 'night'

/** R4: Time-of-day sky phase in the viewer's profile timezone. */
export function dayPartFor(timeZone: string, now: Date = new Date()): SkyPart {
  const { hour } = localClockParts(timeZone, now)
  if (hour >= 5 && hour <= 7) return 'dawn'
  if (hour >= 8 && hour <= 16) return 'day'
  if (hour >= 17 && hour <= 19) return 'sunset'
  return 'night'
}

export interface GoodnightWindow {
  start: string // HH:MM
  end: string // HH:MM
}

export const DEFAULT_GOODNIGHT_WINDOW: GoodnightWindow = {
  start: '23:00',
  end: '06:00',
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function toMinutes(hhmm: string | undefined, fallback: string): number {
  const safe = typeof hhmm === 'string' && HHMM_RE.test(hhmm) ? hhmm : fallback
  const [h, m] = safe.split(':').map(Number)
  return h * 60 + m
}

/** R2: Goodnight dim + tuck-in window (defaults to 23:00–06:00 local time, customizable in Settings). */
export function isGoodnightHours(
  timeZone: string,
  now: Date = new Date(),
  window: GoodnightWindow = DEFAULT_GOODNIGHT_WINDOW,
): boolean {
  const start = toMinutes(window.start, DEFAULT_GOODNIGHT_WINDOW.start)
  const end = toMinutes(window.end, DEFAULT_GOODNIGHT_WINDOW.end)
  if (start === end) return false
  const { hour, minute } = localClockParts(timeZone, now)
  const cur = hour * 60 + minute
  if (start > end) {
    return cur >= start || cur < end
  }
  return cur >= start && cur < end
}

/**
 * R2: Morning tuck-in recap window — active right after goodnight mode ends
 * for up to 7 hours (capped at midnight; e.g. 06:00–13:00 for 23:00–06:00).
 */
export function isMorningTuckHours(
  timeZone: string,
  now: Date = new Date(),
  window: GoodnightWindow = DEFAULT_GOODNIGHT_WINDOW,
): boolean {
  const end = toMinutes(window.end, DEFAULT_GOODNIGHT_WINDOW.end)
  const { hour, minute } = localClockParts(timeZone, now)
  const cur = hour * 60 + minute
  if (isGoodnightHours(timeZone, now, window)) return false
  const morningEnd = Math.min(24 * 60, end + 7 * 60)
  return cur >= end && cur < morningEnd
}

/** Shifts a YYYY-MM-DD calendar date by `deltaDays` (UTC calendar math, DST-safe). */
export function shiftIsoDay(dateStr: string, deltaDays: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`)
  if (!Number.isFinite(ms)) return dateStr
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10)
}

/**
 * R2: Maps local wall-clock time to its goodnight `night_day`.
 * Hours after midnight inside the goodnight window belong to yesterday's night.
 */
export function goodnightNightDayFor(
  timeZone: string,
  now: Date = new Date(),
  window: GoodnightWindow = DEFAULT_GOODNIGHT_WINDOW,
): string {
  const { date, hour, minute } = localClockParts(timeZone, now)
  const start = toMinutes(window.start, DEFAULT_GOODNIGHT_WINDOW.start)
  const end = toMinutes(window.end, DEFAULT_GOODNIGHT_WINDOW.end)
  const cur = hour * 60 + minute
  if (start > end && cur < end) {
    return shiftIsoDay(date, -1)
  }
  if (start < end && start < 12 * 60 && cur < end) {
    return shiftIsoDay(date, -1)
  }
  return date
}

export function previousNightDay(todayStr: string): string {
  return shiftIsoDay(todayStr, -1)
}

/** R8: True from 1 calendar month after `startDate` onward (e.g. 2026-12-22 -> 2027-01-22). */
export function isFirstMonthUnlocked(startDate: string | null | undefined, todayStr: string): boolean {
  if (!startDate || !todayStr) return false
  const target = addMonthsClamped(startDate, 1)
  if (!target) return false
  return todayStr >= target
}

export interface AwaySummaryItem {
  id: string
  emoji: string
  text: string
  to: string
}

/**
 * R3: Builds a gentle "While you were away" summary strictly from already-unlocked,
 * visible fields on `CornerData` — never reveals sealed letters, locked capsules,
 * or unrevealed wishlist items. Returns [] when nothing new happened.
 */
/** Truncates text cleanly on a word boundary with an ellipsis (C-06). */
export function truncateAtWord(text: string, maxLen: number): string {
  const clean = text.trim()
  if (clean.length <= maxLen) return clean
  const slice = clean.slice(0, maxLen)
  const lastSpace = slice.lastIndexOf(' ')
  return `${(lastSpace > maxLen * 0.4 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`
}

export interface AwaySummaryPaths {
  feelings: string
  notes: string
  mood: string
  letters: string
  capsules: string
  wishlist: string
  voice?: string
  promises?: string
  comfort?: string
  quiz?: string
}

/**
 * R3 / C-07: Builds a gentle "While you were away" summary strictly from already-unlocked,
 * visible fields on `CornerData` — never leaks raw mood/weather IDs, sealed letters,
 * locked capsules, or unrevealed wishlist items.
 * Order: letters, voice notes, feelings, care packages, promises, notes, tucks, quiz, mood.
 */
export function buildAwaySummary(
  data: CornerData | null,
  meId: string,
  otherId: string | null,
  otherName: string,
  paths: AwaySummaryPaths,
): AwaySummaryItem[] {
  if (!data || !meId) return []
  const items: AwaySummaryItem[] = []

  if (data.lettersWaiting > 0) {
    items.push({
      id: 'letters',
      emoji: '💌',
      text:
        data.lettersWaiting === 1
          ? `1 delivered letter from ${otherName} is ready to open`
          : `${data.lettersWaiting} delivered letters are ready to open`,
      to: paths.letters,
    })
  }

  const unplayedVoice = (data.recentVoiceNotes ?? []).filter(
    (v) => v.from_id !== meId && !v.listened_at,
  ).length
  if (unplayedVoice > 0) {
    items.push({
      id: 'voice',
      emoji: '🎙️',
      text:
        unplayedVoice === 1
          ? `1 voice note from ${otherName}`
          : `${unplayedVoice} voice notes from ${otherName}`,
      to: paths.voice ?? paths.letters,
    })
  }

  if (data.feelingsUnseen > 0) {
    items.push({
      id: 'feelings',
      emoji: '💗',
      text:
        data.feelingsUnseen === 1
          ? `1 little feeling from ${otherName}`
          : `${data.feelingsUnseen} little feelings from ${otherName}`,
      to: paths.feelings,
    })
  }

  if (data.carePackagesUnseen > 0) {
    items.push({
      id: 'carePackages',
      emoji: '🎁',
      text:
        data.carePackagesUnseen === 1
          ? `1 care package from ${otherName}`
          : `${data.carePackagesUnseen} care packages from ${otherName}`,
      to: paths.comfort ?? paths.feelings,
    })
  }

  if ((data.unredeemedPromisesForMe ?? 0) > 0) {
    const c = data.unredeemedPromisesForMe ?? 0
    items.push({
      id: 'promises',
      emoji: '🎟️',
      text:
        c === 1
          ? `1 little promise waiting for you`
          : `${c} little promises waiting for you`,
      to: paths.promises ?? paths.feelings,
    })
  }

  if (data.recentNotes > 0) {
    items.push({
      id: 'notes',
      emoji: '📝',
      text:
        data.recentNotes === 1
          ? `1 new note from ${otherName}`
          : `${data.recentNotes} new notes from ${otherName}`,
      to: paths.notes,
    })
  }

  const tuckForMe = (data.goodnightTucks ?? []).find(
    (t) => t.to_id === meId && t.from_id !== meId,
  )
  if (tuckForMe) {
    items.push({
      id: 'tucks',
      emoji: '🌙',
      text: `${otherName} tucked you in`,
      to: paths.mood,
    })
  }

  if ((data.quizWaiting ?? 0) > 0) {
    const c = data.quizWaiting ?? 0
    items.push({
      id: 'quiz',
      emoji: '🎲',
      text:
        c === 1
          ? `1 Know-Me Quiz question waiting for you`
          : `${c} Know-Me Quiz questions waiting for you`,
      to: paths.quiz ?? paths.notes,
    })
  }

  if (otherId) {
    const partnerMood = data.moods.find((m) => m.author_id === otherId)
    if (partnerMood && (partnerMood.orb_color || partnerMood.weather)) {
      const m = moodFor(partnerMood.orb_color)
      const w = weatherFor(partnerMood.weather)
      let text = `${otherName} checked in today`
      if (m && w) {
        text = `${otherName} is feeling ${m.label} today, ${w.label.toLowerCase()} ${w.emoji}`
      } else if (m) {
        text = `${otherName} is feeling ${m.label} today`
      } else if (w) {
        text = `${otherName}'s sky is ${w.label.toLowerCase()} today ${w.emoji}`
      }
      items.push({
        id: 'mood',
        emoji: w?.emoji ?? '🫧',
        text,
        to: paths.mood,
      })
    }
  }

  if (data.capsulesWaiting > 0) {
    items.push({
      id: 'capsules',
      emoji: '🔮',
      text:
        data.capsulesWaiting === 1
          ? '1 unlocked time capsule is ready to open'
          : `${data.capsulesWaiting} unlocked time capsules are ready to open`,
      to: paths.capsules,
    })
  }

  if ((data.revealedWishlistForMe ?? 0) > 0) {
    const c = data.revealedWishlistForMe ?? 0
    items.push({
      id: 'wishlist',
      emoji: '🎀',
      text:
        c === 1
          ? `${otherName} revealed 1 wish for you`
          : `${otherName} revealed ${c} wishes for you`,
      to: paths.wishlist,
    })
  }

  return items
}

/** Formats a UTC ISO timestamp as local clock time (e.g. "23:42" or "11:42 PM"). */
export function formatTuckTime(iso: string, timeZone: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms))
  } catch {
    return ''
  }
}

/**
 * True when local time is at or after the user's optional evening nudge time,
 * before midnight, and outside Goodnight mode (so evening nudge never stacks on GoodnightCard).
 */
export function isEveningNudgeWindow(
  timeZone: string,
  now: Date = new Date(),
  eveningTime = '20:30',
  goodnightWindow: GoodnightWindow = DEFAULT_GOODNIGHT_WINDOW,
): boolean {
  if (isGoodnightHours(timeZone, now, goodnightWindow)) return false
  const target = toMinutes(eveningTime, '20:30')
  const { hour, minute } = localClockParts(timeZone, now)
  const cur = hour * 60 + minute
  return cur >= target && cur < 24 * 60
}
