import {
  POSE_PROMPTS,
  REACTION_STICKERS,
  buildMonthGrid,
  computeStreak,
  isoWeekKey,
  poseForDay,
  sameDayLastMonth,
  type SelfieRow,
} from './showUp'

const ME = 'me'
const OTHER = 'other'

function confirmedPair(days: string[]): Pick<SelfieRow, 'author_id' | 'day' | 'status'>[] {
  return days.flatMap((day) => [
    { author_id: ME, day, status: 'confirmed' as const },
    { author_id: OTHER, day, status: 'confirmed' as const },
  ])
}

function makeSelfie(over: Partial<SelfieRow> & Pick<SelfieRow, 'author_id' | 'day'>): SelfieRow {
  return {
    id: `${over.author_id}-${over.day}`,
    created_at: `${over.day}T10:00:00Z`,
    storage_path: `${over.author_id}/${over.day}/pic.jpg`,
    pose_prompt: poseForDay(over.day),
    status: 'confirmed',
    confirmed_by: over.author_id === ME ? OTHER : ME,
    confirmed_at: `${over.day}T11:00:00Z`,
    reaction: null,
    comment: null,
    image_expires_at: `${over.day}T23:59:59Z`,
    image_deleted_at: null,
    ...over,
  }
}

describe('poseForDay & prompts', () => {
  it('provides at least 30 prompts and reaction stickers', () => {
    expect(POSE_PROMPTS.length).toBeGreaterThanOrEqual(30)
    expect(REACTION_STICKERS.length).toBeGreaterThanOrEqual(6)
  })

  it('is deterministic for a given day and varies across days', () => {
    const a = poseForDay('2026-12-10')
    const b = poseForDay('2026-12-10')
    expect(a).toBe(b)
    expect(POSE_PROMPTS).toContain(a)

    const sample = new Set(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'].map(
        poseForDay,
      ),
    )
    expect(sample.size).toBeGreaterThan(3)
  })
})

describe('isoWeekKey', () => {
  it('handles ISO year boundaries accurately', () => {
    expect(isoWeekKey('2025-12-29')).toBe('2026-01') // Monday in ISO week 1 of 2026
    expect(isoWeekKey('2026-01-01')).toBe('2026-01')
    expect(isoWeekKey('2026-12-31')).toBe('2026-53')
    expect(isoWeekKey('2027-01-01')).toBe('2026-53')
    expect(isoWeekKey('2027-01-04')).toBe('2027-01')
  })
})

describe('computeStreak', () => {
  it('returns zeros when empty or when only one person confirmed', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(computeStreak([], ME, OTHER, 'UTC', 'UTC', now)).toEqual({
      current: 0,
      best: 0,
      graceUsedThisWeek: false,
      graceDays: [],
      totalBothDays: 0,
      activeCutoff: '2026-12-10',
    })

    const onlyOne = [
      { author_id: ME, day: '2026-12-10', status: 'confirmed' as const },
      { author_id: OTHER, day: '2026-12-10', status: 'pending' as const },
    ]
    expect(computeStreak(onlyOne, ME, OTHER, 'UTC', 'UTC', now).current).toBe(0)
    expect(computeStreak(onlyOne, ME, null, 'UTC', null, now).current).toBe(0)
  })

  it('counts 1 day and consecutive days', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(computeStreak(confirmedPair(['2026-12-10']), ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 1,
      best: 1,
      totalBothDays: 1,
      graceUsedThisWeek: false,
      graceDays: [],
    })

    const five = confirmedPair(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'])
    expect(computeStreak(five, ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 5,
      best: 5,
      totalBothDays: 5,
      graceUsedThisWeek: false,
      graceDays: [],
    })
  })

  it('keeps the streak alive mid-day before today is confirmed', () => {
    const now = new Date('2026-12-10T09:00:00Z')
    const rows = confirmedPair(['2026-12-07', '2026-12-08', '2026-12-09'])
    expect(computeStreak(rows, ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 3,
      best: 3,
      graceUsedThisWeek: false,
      graceDays: [],
    })
  })

  it('preserves the streak across 1 automatic grace day in an ISO week', () => {
    // 2026-12-07 Mon .. 2026-12-11 Fri (same ISO week 2026-50), missing Wed 2026-12-09
    const now = new Date('2026-12-11T12:00:00Z')
    const rows = confirmedPair(['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11'])
    expect(computeStreak(rows, ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 4,
      best: 4,
      graceUsedThisWeek: true,
      graceDays: ['2026-12-09'],
      totalBothDays: 4,
    })
  })

  it('resets when 2 days are missed in the same ISO week, while tracking best streak', () => {
    // Same ISO week 2026-50: Mon 7, Tue 8 confirmed; Wed 9 & Thu 10 missed; Fri 11 confirmed
    const now = new Date('2026-12-11T12:00:00Z')
    const rows = confirmedPair(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-11'])
    expect(computeStreak(rows, ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 1,
      best: 4,
      graceUsedThisWeek: false,
      graceDays: [],
      totalBothDays: 5,
    })
  })

  it('allows 1 grace day in each separate ISO week (cross-week grace days)', () => {
    // Week 2026-49: Sat Dec 5 confirmed, Sun Dec 6 missed (grace for W49)
    // Week 2026-50: Mon Dec 7 missed (grace for W50), Tue Dec 8 & Wed Dec 9 confirmed
    const now = new Date('2026-12-09T12:00:00Z')
    const rows = confirmedPair(['2026-12-04', '2026-12-05', '2026-12-08', '2026-12-09'])
    expect(computeStreak(rows, ME, OTHER, 'UTC', 'UTC', now)).toMatchObject({
      current: 4,
      best: 4,
      graceUsedThisWeek: true,
      graceDays: ['2026-12-06', '2026-12-07'],
    })
  })

  it('uses the later time zone rollover (earlier calendar date) as the active cutoff', () => {
    // 2026-12-10T21:00:00Z is already 2026-12-11 02:00 in Asia/Karachi, but still 2026-12-10 16:00 in America/New_York
    const now = new Date('2026-12-10T21:00:00Z')
    const rows = confirmedPair(['2026-12-08', '2026-12-09'])
    const res = computeStreak(rows, ME, OTHER, 'Asia/Karachi', 'America/New_York', now)
    expect(res.activeCutoff).toBe('2026-12-10')
    expect(res.current).toBe(2) // Dec 10 is still open in NY, so Dec 8-9 streak stays alive without spending grace
    expect(res.graceUsedThisWeek).toBe(false)
  })
})

describe('buildMonthGrid', () => {
  it('builds a Monday-first month grid with padding, flags, and confirmed markers', () => {
    // December 2026 starts on Tuesday (leadPad = 1), has 31 days (ends Thursday, trailPad = 3) -> 35 cells = 5 weeks
    const rows: SelfieRow[] = [
      makeSelfie({ author_id: ME, day: '2026-12-10', status: 'confirmed' }),
      makeSelfie({ author_id: OTHER, day: '2026-12-10', status: 'confirmed' }),
      makeSelfie({ author_id: ME, day: '2026-12-11', status: 'confirmed' }),
      makeSelfie({ author_id: OTHER, day: '2026-12-11', status: 'pending' }),
    ]
    const weeks = buildMonthGrid(2026, 11, rows, ME, OTHER, '2026-12-11')
    expect(weeks).toHaveLength(5)
    for (const w of weeks) expect(w).toHaveLength(7)

    // Leading Monday pad
    expect(weeks[0][0].day).toBeNull()
    expect(weeks[0][1].day).toBe('2026-12-01')
    expect(weeks[0][1].dayNumber).toBe(1)

    const flat = weeks.flat()
    const dec10 = flat.find((c) => c.day === '2026-12-10')!
    expect(dec10.bothConfirmed).toBe(true)
    expect(dec10.anyConfirmed).toBe(true)
    expect(dec10.isToday).toBe(false)
    expect(dec10.isFuture).toBe(false)

    const dec11 = flat.find((c) => c.day === '2026-12-11')!
    expect(dec11.bothConfirmed).toBe(false)
    expect(dec11.anyConfirmed).toBe(true)
    expect(dec11.isToday).toBe(true)

    const dec12 = flat.find((c) => c.day === '2026-12-12')!
    expect(dec12.isFuture).toBe(true)
  })
})

describe('sameDayLastMonth', () => {
  it('steps back one month and handles year rollover and shorter months', () => {
    expect(sameDayLastMonth('2026-12-10')).toBe('2026-11-10')
    expect(sameDayLastMonth('2026-01-15')).toBe('2025-12-15')
    expect(sameDayLastMonth('2026-03-31')).toBe('2026-02-28')
    expect(sameDayLastMonth('2024-03-31')).toBe('2024-02-29')
    expect(sameDayLastMonth('2026-05-31')).toBe('2026-04-30')
    expect(sameDayLastMonth('not-a-date')).toBeNull()
  })
})
