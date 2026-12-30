import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addMonthsClamped } from './memories'
import { isFirstMonthUnlocked, isGoodnightHours, shiftIsoDay } from './romantic'
import { daysOfUs, todayIn } from './time'

describe('T-04: Dates and timezones with a fixed clock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('handles Karachi (UTC+5) and New York (UTC-5) across midnight simultaneously', () => {
    // 2026-12-30T21:30:00Z => 2026-12-31 02:30 in Karachi, 2026-12-30 16:30 in New York
    vi.setSystemTime(new Date('2026-12-30T21:30:00Z'))
    expect(todayIn('Asia/Karachi')).toBe('2026-12-31')
    expect(todayIn('America/New_York')).toBe('2026-12-30')
    expect(isGoodnightHours('Asia/Karachi')).toBe(true)
    expect(isGoodnightHours('America/New_York')).toBe(false)
    expect(daysOfUs('2026-12-22', 'Asia/Karachi')).toBe(10)
    expect(daysOfUs('2026-12-22', 'America/New_York')).toBe(9)
  })

  it('handles New Year Eve rollover across zones', () => {
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    expect(todayIn('Asia/Karachi')).toBe('2027-01-01')
    expect(todayIn('America/New_York')).toBe('2026-12-31')
  })

  it('clamps month ends including Jan 31 + 1 month and Feb 28/29 leap years', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonthsClamped('2028-02-29', 12)).toBe('2029-02-28')
    expect(shiftIsoDay('2028-02-28', 1)).toBe('2028-02-29')
    expect(shiftIsoDay('2027-02-28', 1)).toBe('2027-03-01')
  })

  it('handles US DST spring-forward and fall-back calendar math safely', () => {
    // Spring forward 2027-03-14 in America/New_York
    vi.setSystemTime(new Date('2027-03-14T06:59:00Z'))
    expect(todayIn('America/New_York')).toBe('2027-03-14')
    vi.setSystemTime(new Date('2027-03-14T07:05:00Z'))
    expect(todayIn('America/New_York')).toBe('2027-03-14')
    expect(shiftIsoDay('2027-03-14', 1)).toBe('2027-03-15')

    // Fall back 2027-11-07 in America/New_York
    vi.setSystemTime(new Date('2027-11-07T06:30:00Z'))
    expect(todayIn('America/New_York')).toBe('2027-11-07')
    expect(shiftIsoDay('2027-11-07', -1)).toBe('2027-11-06')
  })

  it('unlocks First Month recap card on 2027-01-22 (not Jan 21)', () => {
    expect(isFirstMonthUnlocked('2026-12-22', '2027-01-21')).toBe(false)
    expect(isFirstMonthUnlocked('2026-12-22', '2027-01-22')).toBe(true)
    expect(isFirstMonthUnlocked('2026-12-22', '2027-02-01')).toBe(true)
  })
})
