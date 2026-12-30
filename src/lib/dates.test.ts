import { describe, expect, it } from 'vitest'
import {
  buildAllUpcomingDates,
  isNewYearsEve,
  isValentinePostOfficeOpen,
  nextOccurrenceDate,
  sleepsBetween,
} from './dates'

describe('Stage 5 special dates & visits (N-01, N-02, S-07, R-06)', () => {
  it('rolls Feb 29 safely to Feb 28 in non-leap years', () => {
    expect(nextOccurrenceDate('2024-02-29', '2027-01-01', true)).toBe('2027-02-28')
    expect(nextOccurrenceDate('2024-02-29', '2028-01-01', true)).toBe('2028-02-29')
  })

  it('computes sleeps accurately across month ends', () => {
    expect(sleepsBetween('2026-12-30', '2027-01-01')).toBe(2)
    expect(sleepsBetween('2026-12-22', '2027-01-22')).toBe(31)
  })

  it('includes built-in milestone days (7, 14, 30, 111, 222, 333, 500, 1000) and active visit = 0 sleeps', () => {
    const items = buildAllUpcomingDates(
      [
        {
          id: 'v1',
          created_at: '2026-12-25T00:00:00Z',
          created_by: 'a',
          title: 'Together in Karachi',
          day: '2026-12-28',
          end_day: '2027-01-05',
          place: 'Karachi',
          kind: 'visit',
          about_id: null,
          repeats: false,
          emoji: '✈️',
          note: null,
          remind_days: [7, 1, 0],
          hidden: false,
        },
      ],
      '2026-12-22',
      '2026-12-30',
    )
    expect(items[0].title).toBe('Together in Karachi')
    expect(items[0].sleeps).toBe(0)
    expect(items.some((i) => i.title === 'Day 14 of us')).toBe(true)
    expect(items.some((i) => i.title === 'Day 111 of us')).toBe(true)
    expect(items.some((i) => i.title === '1 month of us')).toBe(true)
  })

  it('detects Valentine Post Office window and NYE', () => {
    expect(isValentinePostOfficeOpen('2027-02-06')).toBe(false)
    expect(isValentinePostOfficeOpen('2027-02-07')).toBe(true)
    expect(isValentinePostOfficeOpen('2027-02-14')).toBe(true)
    expect(isValentinePostOfficeOpen('2027-02-15')).toBe(false)
    expect(isNewYearsEve('2026-12-31')).toBe(true)
    expect(isNewYearsEve('2026-12-30')).toBe(false)
  })
})
