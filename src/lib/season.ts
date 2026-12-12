export type Season = 'winter' | 'spring' | 'summer' | 'autumn'

/** Which little particles drift through the town (snow, petals, sparkles, leaves). */
export function seasonFor(now: Date, timeZone = 'UTC'): Season {
  const month = Number(new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric' }).format(now))
  if (month === 12 || month <= 2) return 'winter'
  if (month <= 5) return 'spring'
  if (month <= 8) return 'summer'
  return 'autumn'
}
