/** Today's calendar date (YYYY-MM-DD) in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** "Days of us": the start day itself is day 1. Returns 0 if the start date is in the future. */
export function daysOfUs(startDate: string, timeZone: string, now: Date = new Date()): number {
  const start = Date.parse(`${startDate}T00:00:00Z`)
  const today = Date.parse(`${todayIn(timeZone, now)}T00:00:00Z`)
  return Math.max(0, Math.round((today - start) / 86_400_000) + 1)
}

export function greetingFor(timeZone: string, now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}
