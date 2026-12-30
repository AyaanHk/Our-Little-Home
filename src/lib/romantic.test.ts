import { describe, expect, it } from 'vitest'
import type { CornerData } from './cornerData'
import {
  buildAwaySummary,
  dayPartFor,
  goodnightNightDayFor,
  isEveningNudgeWindow,
  isFirstMonthUnlocked,
  isGoodnightHours,
  isMorningTuckHours,
  previousNightDay,
} from './romantic'
import { parseNotificationPrefs } from './notifications'

function emptyCorner(overrides: Partial<CornerData> = {}): CornerData {
  return {
    day: '2027-01-22',
    moods: [],
    selfies: [],
    hasQuestionToday: false,
    answers: [],
    pet: null,
    totalStars: 0,
    unlockedItems: [],
    surprise: null,
    carePackagesUnseen: 0,
    feelingsUnseen: 0,
    recentFeelings: [],
    lettersWaiting: 0,
    capsulesWaiting: 0,
    recentNotes: 0,
    events: [],
    upcomingLetters: [],
    upcomingCapsules: [],
    ...overrides,
  }
}

describe('romantic pure helpers (R1-R8)', () => {
  it('computes sky phase accurately in the viewer timezone', () => {
    expect(dayPartFor('UTC', new Date('2027-01-10T06:00:00Z'))).toBe('dawn')
    expect(dayPartFor('UTC', new Date('2027-01-10T12:00:00Z'))).toBe('day')
    expect(dayPartFor('UTC', new Date('2027-01-10T18:00:00Z'))).toBe('sunset')
    expect(dayPartFor('UTC', new Date('2027-01-10T22:00:00Z'))).toBe('night')
    expect(dayPartFor('UTC', new Date('2027-01-10T02:00:00Z'))).toBe('night')
  })

  it('maps after-midnight goodnight hours (23:00-06:00 default) and supports custom windows', () => {
    expect(isGoodnightHours('UTC', new Date('2027-01-10T22:30:00Z'))).toBe(false)
    expect(isGoodnightHours('UTC', new Date('2027-01-10T23:30:00Z'))).toBe(true)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T02:15:00Z'))).toBe(true)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T05:30:00Z'))).toBe(true)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T06:00:00Z'))).toBe(false)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T10:00:00Z'))).toBe(false)

    expect(goodnightNightDayFor('UTC', new Date('2027-01-10T23:30:00Z'))).toBe('2027-01-10')
    expect(goodnightNightDayFor('UTC', new Date('2027-01-11T02:15:00Z'))).toBe('2027-01-10')
    expect(goodnightNightDayFor('UTC', new Date('2027-01-11T05:30:00Z'))).toBe('2027-01-10')
    expect(goodnightNightDayFor('UTC', new Date('2027-01-11T06:00:00Z'))).toBe('2027-01-11')

    expect(isMorningTuckHours('UTC', new Date('2027-01-11T05:30:00Z'))).toBe(false)
    expect(isMorningTuckHours('UTC', new Date('2027-01-11T06:00:00Z'))).toBe(true)

    expect(isEveningNudgeWindow('UTC', new Date('2027-01-10T20:29:00Z'), '20:30')).toBe(false)
    expect(isEveningNudgeWindow('UTC', new Date('2027-01-10T20:30:00Z'), '20:30')).toBe(true)
    expect(isEveningNudgeWindow('UTC', new Date('2027-01-10T23:00:00Z'), '20:30')).toBe(false)
    expect(parseNotificationPrefs(null).eveningNudge).toEqual({ enabled: false, time: '20:30' })
    expect(parseNotificationPrefs({ eveningNudge: { enabled: true, time: '21:15' } }).eveningNudge).toEqual({
      enabled: true,
      time: '21:15',
    })
    expect(parseNotificationPrefs({ eveningNudge: { enabled: true, time: 'bad' } }).eveningNudge).toEqual({
      enabled: true,
      time: '20:30',
    })
    expect(isMorningTuckHours('UTC', new Date('2027-01-11T08:00:00Z'))).toBe(true)
    expect(isMorningTuckHours('UTC', new Date('2027-01-11T15:00:00Z'))).toBe(false)
    expect(previousNightDay('2027-01-11')).toBe('2027-01-10')

    // Custom overnight window (22:00 -> 05:30)
    const early = { start: '22:00', end: '05:30' }
    expect(isGoodnightHours('UTC', new Date('2027-01-10T22:15:00Z'), early)).toBe(true)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T05:30:00Z'), early)).toBe(false)
    expect(goodnightNightDayFor('UTC', new Date('2027-01-11T04:00:00Z'), early)).toBe('2027-01-10')
    expect(isMorningTuckHours('UTC', new Date('2027-01-11T05:30:00Z'), early)).toBe(true)

    // Custom post-midnight window (01:00 -> 07:00)
    const late = { start: '01:00', end: '07:00' }
    expect(isGoodnightHours('UTC', new Date('2027-01-11T00:30:00Z'), late)).toBe(false)
    expect(isGoodnightHours('UTC', new Date('2027-01-11T02:00:00Z'), late)).toBe(true)
    expect(goodnightNightDayFor('UTC', new Date('2027-01-11T02:00:00Z'), late)).toBe('2027-01-10')
    expect(isMorningTuckHours('UTC', new Date('2027-01-11T07:30:00Z'), late)).toBe(true)

    // Equal start/end safely disables
    expect(isGoodnightHours('UTC', new Date('2027-01-10T23:30:00Z'), { start: '23:00', end: '23:00' })).toBe(false)
  })

  it('unlocks first-month recap 1 calendar month after start_date', () => {
    expect(isFirstMonthUnlocked('2026-12-22', '2027-01-21')).toBe(false)
    expect(isFirstMonthUnlocked('2026-12-22', '2027-01-22')).toBe(true)
    expect(isFirstMonthUnlocked('2026-12-22', '2027-03-01')).toBe(true)
    expect(isFirstMonthUnlocked(null, '2027-03-01')).toBe(false)
  })

  it('builds while-you-were-away summary with zero sealed/locked leaks and empty when quiet', () => {
    const paths = {
      feelings: '/reach-out/send-feeling',
      notes: '/daily-notes',
      mood: '/mood-weather',
      letters: '/reach-out/mailbox',
      capsules: '/memories/capsules',
      wishlist: '/adventures/wishlist',
    }
    expect(
      buildAwaySummary(
        emptyCorner({
          upcomingLetters: [{ id: 'l1', from_id: 'b', deliver_at: '2027-05-01T00:00:00Z' }],
          upcomingCapsules: [{ id: 'c1', author_id: 'b', unlock_at: '2027-05-01T00:00:00Z' }],
        }),
        'a',
        'b',
        'Moonie',
        paths,
      ),
    ).toEqual([])

    const items = buildAwaySummary(
      emptyCorner({
        feelingsUnseen: 2,
        recentNotes: 1,
        lettersWaiting: 1,
        capsulesWaiting: 1,
        revealedWishlistForMe: 1,
        moods: [{ author_id: 'b', orb_color: 'rose', orb_shape: null, note: null, weather: 'sunny', battery: 80, battery_note: null }],
      }),
      'a',
      'b',
      'Moonie',
      paths,
    )
    expect(items.length).toBe(6)
    expect(items.map((i) => i.id)).toEqual(['letters', 'feelings', 'notes', 'mood', 'capsules', 'wishlist'])
  })
})
