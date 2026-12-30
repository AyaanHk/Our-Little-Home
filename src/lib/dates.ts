import { addMonthsClamped } from './memories'

export type SpecialDateKind = 'birthday' | 'anniversary' | 'first' | 'visit' | 'holiday' | 'other'

export interface SpecialDateRow {
  id: string
  created_at: string
  created_by: string
  title: string
  day: string // YYYY-MM-DD
  end_day: string | null
  place: string | null
  kind: SpecialDateKind
  about_id: string | null
  repeats: boolean
  emoji: string
  note: string | null
  remind_days: number[]
  hidden: boolean
}

export interface UpcomingDateItem {
  id: string
  title: string
  emoji: string
  nextDay: string
  sleeps: number
  kind: SpecialDateKind | 'milestone'
  builtin: boolean
  endDay?: string | null
  place?: string | null
  note?: string | null
  aboutId?: string | null
  raw?: SpecialDateRow
}

const DAY_MS = 86_400_000

/** Days (sleeps) between two YYYY-MM-DD dates using DST-safe UTC calendar math. */
export function sleepsBetween(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`)
  const b = Date.parse(`${toDay}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / DAY_MS)
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}

/** Handles repeating yearly dates including Feb 29 -> Feb 28 in non-leap years (N-01). */
export function nextOccurrenceDate(baseDay: string, todayStr: string, repeats: boolean): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDay) || !/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) return null
  if (!repeats) return baseDay >= todayStr ? baseDay : null
  const thisYear = Number(todayStr.slice(0, 4))
  const mm = Number(baseDay.slice(5, 7))
  const dd = Number(baseDay.slice(8, 10))
  const makeForYear = (y: number): string => {
    const safeDay = mm === 2 && dd === 29 && !isLeapYear(y) ? 28 : dd
    return `${String(y).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`
  }
  const candidate = makeForYear(thisYear)
  if (candidate >= todayStr) return candidate
  return makeForYear(thisYear + 1)
}

export interface SimpleSpecialDate {
  id: string
  title: string
  day: string
  kind: SpecialDateKind
  repeats: boolean
  emoji: string
  end_day?: string | null
  place?: string | null
}

/** Returns the soonest upcoming special date (N-01 Home chip). */
export function nextSpecialDate(
  rows: readonly SimpleSpecialDate[],
  todayStr: string,
): { date: SimpleSpecialDate; nextDay: string; sleeps: number } | null {
  let best: { date: SimpleSpecialDate; nextDay: string; sleeps: number } | null = null
  for (const row of rows) {
    if (row.kind === 'visit') continue
    const nextDay = nextOccurrenceDate(row.day, todayStr, row.repeats)
    if (!nextDay) continue
    const sleeps = sleepsBetween(todayStr, nextDay)
    if (sleeps < 0) continue
    if (!best || sleeps < best.sleeps) best = { date: row, nextDay, sleeps }
  }
  return best
}

/** Returns active or soonest upcoming visit (N-02 Home countdown card). */
export function nextVisit(
  rows: readonly SimpleSpecialDate[],
  todayStr: string,
): { visit: SimpleSpecialDate; sleeps: number; during: boolean } | null {
  let best: { visit: SimpleSpecialDate; sleeps: number; during: boolean } | null = null
  for (const row of rows) {
    if (row.kind !== 'visit') continue
    const end = row.end_day && row.end_day >= row.day ? row.end_day : row.day
    if (todayStr >= row.day && todayStr <= end) {
      return { visit: row, sleeps: 0, during: true }
    }
    const sleeps = sleepsBetween(todayStr, row.day)
    if (sleeps < 0) continue
    if (!best || sleeps < best.sleeps) best = { visit: row, sleeps, during: false }
  }
  return best
}

/** Milestone days added in S-07. */
export const MILESTONE_DAYS = [7, 14, 30, 50, 100, 111, 200, 222, 333, 365, 500, 1000] as const

/** Builds built-in special dates (monthly, milestone days, NYE, Valentine's Day) with no typing needed. */
export function buildBuiltinDates(
  startDate: string | null | undefined,
  todayStr: string,
  hiddenKeys: readonly string[] = [],
): UpcomingDateItem[] {
  const hiddenSet = new Set(hiddenKeys)
  const items: UpcomingDateItem[] = []
  const pushIf = (item: UpcomingDateItem) => {
    if (!hiddenSet.has(item.id) && item.sleeps >= 0) items.push(item)
  }

  // Holidays
  const nye = nextOccurrenceDate('2026-12-31', todayStr, true)
  if (nye) {
    pushIf({
      id: 'builtin-nye',
      title: "New Year's Eve",
      emoji: '🎆',
      nextDay: nye,
      sleeps: sleepsBetween(todayStr, nye),
      kind: 'holiday',
      builtin: true,
    })
  }
  const val = nextOccurrenceDate('2026-02-14', todayStr, true)
  if (val) {
    pushIf({
      id: 'builtin-valentines',
      title: "Valentine's Day",
      emoji: '💘',
      nextDay: val,
      sleeps: sleepsBetween(todayStr, val),
      kind: 'holiday',
      builtin: true,
    })
  }

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const startMs = Date.parse(`${startDate}T00:00:00Z`)
    // Next milestone day
    for (const d of MILESTONE_DAYS) {
      const target = new Date(startMs + (d - 1) * DAY_MS).toISOString().slice(0, 10)
      if (target >= todayStr) {
        pushIf({
          id: `builtin-day-${d}`,
          title: `Day ${d} of us`,
          emoji: d === 100 || d === 365 || d === 1000 ? '💯' : '✨',
          nextDay: target,
          sleeps: sleepsBetween(todayStr, target),
          kind: 'milestone',
          builtin: true,
        })
      }
    }

    // Next 3 monthly anniversaries
    let addedMonths = 0
    for (let m = 1; m <= 60 && addedMonths < 3; m += 1) {
      const mDay = addMonthsClamped(startDate, m)
      if (mDay >= todayStr) {
        addedMonths += 1
        pushIf({
          id: `builtin-month-${m}`,
          title: m === 12 ? '1 year of us' : m % 12 === 0 ? `${m / 12} years of us` : `${m} ${m === 1 ? 'month' : 'months'} of us`,
          emoji: '💗',
          nextDay: mDay,
          sleeps: sleepsBetween(todayStr, mDay),
          kind: 'anniversary',
          builtin: true,
        })
      }
    }
  }

  return items.sort((a, b) => a.nextDay.localeCompare(b.nextDay))
}

/** Merges saved special_dates rows with built-ins, sorted soonest first. */
export function buildAllUpcomingDates(
  rows: readonly SpecialDateRow[],
  startDate: string | null | undefined,
  todayStr: string,
  hiddenBuiltins: readonly string[] = [],
): UpcomingDateItem[] {
  const userItems: UpcomingDateItem[] = []
  for (const r of rows) {
    if (r.hidden) continue
    // If currently inside a visit range, show 0 sleeps ("Together right now")
    if (r.kind === 'visit' && r.end_day && todayStr >= r.day && todayStr <= r.end_day) {
      userItems.push({
        id: r.id,
        title: r.title,
        emoji: r.emoji,
        nextDay: todayStr,
        sleeps: 0,
        kind: r.kind,
        builtin: false,
        endDay: r.end_day,
        place: r.place,
        note: r.note,
        aboutId: r.about_id,
        raw: r,
      })
      continue
    }
    const nextDay = nextOccurrenceDate(r.day, todayStr, r.repeats)
    if (!nextDay) continue
    userItems.push({
      id: r.id,
      title: r.title,
      emoji: r.emoji,
      nextDay,
      sleeps: sleepsBetween(todayStr, nextDay),
      kind: r.kind,
      builtin: false,
      endDay: r.end_day,
      place: r.place,
      note: r.note,
      aboutId: r.about_id,
      raw: r,
    })
  }
  const builtins = buildBuiltinDates(startDate, todayStr, hiddenBuiltins)
  return [...userItems, ...builtins].sort((a, b) => a.sleeps - b.sleeps || a.nextDay.localeCompare(b.nextDay))
}

/** True during Valentine's Post Office window (Feb 7 - Feb 14). */
export function isValentinePostOfficeOpen(todayStr: string): boolean {
  const mmdd = todayStr.slice(5, 10)
  return mmdd >= '02-07' && mmdd <= '02-14'
}

/** True on New Year's Eve (Dec 31). */
export function isNewYearsEve(todayStr: string): boolean {
  return todayStr.slice(5, 10) === '12-31'
}
