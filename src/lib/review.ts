const DAY_MS = 86_400_000

/** Public calendar utility: computes the Monday (YYYY-MM-DD) of the week containing `day`. */
export function weekStartFor(day: string): string {
  const ms = Date.parse(`${day}T00:00:00Z`)
  const offset = (new Date(ms).getUTCDay() + 6) % 7 // Mon = 0 .. Sun = 6
  return new Date(ms - offset * DAY_MS).toISOString().slice(0, 10)
}

export interface ReviewWindow {
  weekStart: string
  sunday: string
  isSunday: boolean
}

/** Reviews open on Sunday and stay open to catch up until the next Sunday. */
export function reviewWeek(today: string): ReviewWindow {
  const ms = Date.parse(`${today}T00:00:00Z`)
  const dow = new Date(ms).getUTCDay() // 0 = Sun .. 6 = Sat
  const sundayMs = ms - dow * DAY_MS
  const weekStartMs = sundayMs - 6 * DAY_MS
  return {
    weekStart: new Date(weekStartMs).toISOString().slice(0, 10),
    sunday: new Date(sundayMs).toISOString().slice(0, 10),
    isSunday: dow === 0,
  }
}

export { weekLabel } from './time'
