const DAY_MS = 86_400_000
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** Today's calendar date (YYYY-MM-DD) in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** "Days of us": the start day itself is day 1. Returns 0 if the start date is in the future. */
export function daysOfUs(startDate: string, timeZone: string, now: Date = new Date()): number {
  const start = Date.parse(`${startDate}T00:00:00Z`)
  const today = Date.parse(`${todayIn(timeZone, now)}T00:00:00Z`)
  return Math.max(0, Math.round((today - start) / DAY_MS) + 1)
}

export function greetingFor(timeZone: string, now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24
  if (hour < 5 || hour >= 22) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export function greetingEmojiFor(timeZone: string, now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24
  if (hour < 5 || hour >= 22) return '🌙'
  if (hour < 12) return '☀️'
  if (hour < 18) return '☁️'
  return '✨'
}

/** Whole calendar days from today to the given moment, counted in the given time zone (0 = today). */
export function daysUntil(target: string | Date, timeZone: string, now: Date = new Date()): number {
  const t = Date.parse(`${todayIn(timeZone, new Date(target))}T00:00:00Z`)
  const n = Date.parse(`${todayIn(timeZone, now)}T00:00:00Z`)
  return Math.round((t - n) / DAY_MS)
}

/** "today", "tomorrow" or "in 3 days". */
export function whenPhrase(target: string | Date, timeZone: string, now: Date = new Date()): string {
  const d = daysUntil(target, timeZone, now)
  if (d <= 0) return 'today'
  if (d === 1) return 'tomorrow'
  return `in ${d} days`
}

/** Shared friendly short date (e.g. "7 Dec"). Accepts YYYY-MM-DD calendar days (UTC) or ISO timestamps / Dates. */
export function formatShortDate(input: string | Date, timeZone: string = 'UTC'): string {
  if (typeof input === 'string' && DATE_ONLY.test(input)) {
    const ms = Date.parse(`${input}T00:00:00Z`)
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(ms))
  }
  const date = input instanceof Date ? input : new Date(input)
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(date)
}

/** Friendly short date label for an ISO timestamp in the viewer's time zone. */
export function whenLabel(iso: string, timeZone: string): string {
  return formatShortDate(iso, timeZone)
}

/** Friendly label for a week starting on Monday `weekStart`, e.g. "7 Dec to 13 Dec". */
export function weekLabel(weekStart: string): string {
  const startMs = Date.parse(`${weekStart}T00:00:00Z`)
  const endMs = startMs + 6 * DAY_MS
  return `${formatShortDate(weekStart, 'UTC')} to ${formatShortDate(new Date(endMs), 'UTC')}`
}
