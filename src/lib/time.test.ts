import {
  dayOfUsForDate,
  daysOfUs,
  formatShortDate,
  formatShortDateWithYearIfDifferent,
  greetingFor,
  msUntilNextLocalMidnight,
  todayIn,
  weekLabel,
  whenLabel,
} from './time'

describe('time helpers', () => {
  it('uses the start day as day 1', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(daysOfUs('2026-12-10', 'UTC', now)).toBe(1)
    expect(daysOfUs('2026-12-01', 'UTC', now)).toBe(10)
  })
  it('never goes negative for a future start date', () => {
    expect(daysOfUs('2027-01-01', 'UTC', new Date('2026-12-10T12:00:00Z'))).toBe(0)
  })
  it('rolls the day over in the person\'s own time zone', () => {
    const now = new Date('2026-12-10T20:00:00Z') // already Dec 11 in Karachi
    expect(todayIn('Asia/Karachi', now)).toBe('2026-12-11')
    expect(todayIn('UTC', now)).toBe('2026-12-10')
    expect(daysOfUs('2026-12-10', 'Asia/Karachi', now)).toBe(2)
  })
  it('greets by local hour', () => {
    expect(greetingFor('UTC', new Date('2026-12-10T08:00:00Z'))).toBe('Good morning')
    expect(greetingFor('UTC', new Date('2026-12-10T14:00:00Z'))).toBe('Good afternoon')
    expect(greetingFor('UTC', new Date('2026-12-10T20:00:00Z'))).toBe('Good evening')
    expect(greetingFor('UTC', new Date('2026-12-10T02:00:00Z'))).toBe('Good night')
  })
  it('formats calendar dates, timestamps, and week labels consistently', () => {
    expect(formatShortDate('2026-12-07')).toBe('7 Dec')
    expect(whenLabel('2026-12-10T20:00:00Z', 'UTC')).toBe('10 Dec')
    expect(whenLabel('2026-12-10T20:00:00Z', 'Asia/Karachi')).toBe('11 Dec')
    expect(weekLabel('2026-12-07')).toBe('7 Dec to 13 Dec')
    expect(weekLabel('2026-11-30')).toBe('30 Nov to 6 Dec')
  })
  it('shows year only when different from current year (S10), computes Day N stamps, and ms until local midnight (S5)', () => {
    const now = new Date('2026-12-26T23:50:00Z')
    expect(formatShortDateWithYearIfDifferent('2026-12-30', 'UTC', now)).toBe('30 Dec')
    expect(formatShortDateWithYearIfDifferent('2027-01-05', 'UTC', now)).toBe('5 Jan 2027')
    expect(dayOfUsForDate('2026-12-22', '2026-12-22')).toBe(1)
    expect(dayOfUsForDate('2026-12-22', '2026-12-26')).toBe(5)
    expect(dayOfUsForDate('2026-12-22', '2026-12-20')).toBeNull()
    expect(msUntilNextLocalMidnight('UTC', now)).toBe(10 * 60 * 1000 + 1000)
  })
})
