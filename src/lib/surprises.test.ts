import {
  ACCENT_THEMES,
  BADGES,
  LOVE_NOTE_UNLOCKS,
  STAR_LADDER,
  accentThemeFor,
  badgeFor,
  computeNextMilestone,
  formatAccentThemeLabel,
  formatLoveNoteBody,
  groupBadges,
  groupStarReasons,
  isAccentThemeUnlocked,
  isRoomItemKey,
  isSurpriseOpenedBy,
  labelForStarReason,
  loveNoteFor,
  parseStarBreakdown,
  unlockableMetaFor,
  unlockedAccentThemes,
} from './surprises'
import { ROOM_ITEMS } from './world'

describe('surprises catalog & helpers', () => {
  it('defines 16 romantic/cozy badges, 4 pet-voiced hidden notes, 8 full themes, and keeps all 10 ROOM_ITEMS intact', () => {
    expect(BADGES).toHaveLength(16)
    expect(new Set(BADGES.map((b) => b.key)).size).toBe(16)
    expect(LOVE_NOTE_UNLOCKS).toHaveLength(4)
    expect(ACCENT_THEMES).toHaveLength(8)
    expect(ACCENT_THEMES.map((t) => t.id)).toEqual([
      'blush',
      'berry_milk',
      'rose_gold',
      'mint',
      'cotton_candy',
      'buttercup',
      'lavender',
      'pet_paws',
    ])
    expect(STAR_LADDER.map((m) => m.stars)).toEqual([200, 1000, 2000, 3500, 6000, 10000])
    expect(ROOM_ITEMS).toHaveLength(10)
    for (const item of ROOM_ITEMS) {
      expect(isRoomItemKey(item.key)).toBe(true)
      expect(unlockableMetaFor(item.key)).toMatchObject({ label: item.label, kind: 'room' })
    }
    expect(badgeFor('quiz_soulmates')?.title).toBe('Soulmates in Sync')
    expect(loveNoteFor('love_note_1')?.title).toBe('First Pawprint Note')
    expect(formatLoveNoteBody(loveNoteFor('love_note_1')!, 'Junie')).toContain('It is Junie!')
    expect(formatLoveNoteBody(loveNoteFor('love_note_1')!, null)).toContain('It is Biscuit!')
    expect(accentThemeFor('buttercup').id).toBe('buttercup')
    expect(accentThemeFor('cotton_candy').id).toBe('cotton_candy')
    expect(accentThemeFor('pet_paws').hasPetBackdrop).toBe(true)
    expect(formatAccentThemeLabel(accentThemeFor('pet_paws'), 'Junie')).toBe("Junie's Cozy Paws")
    expect(formatAccentThemeLabel(accentThemeFor('pet_paws'), null)).toBe("Biscuit's Cozy Paws")
    expect(formatAccentThemeLabel(accentThemeFor('berry_milk'), 'Junie')).toBe('Berry Milkshake')
    expect(accentThemeFor('unknown').id).toBe('blush')
    expect(unlockableMetaFor('love_note_2')).toMatchObject({ kind: 'love_note', label: 'From Your Favorite Pup', emoji: '💗' })
    expect(unlockableMetaFor('theme_mint')).toMatchObject({ kind: 'theme', label: 'Soft Mint theme' })
    expect(unlockableMetaFor('theme_pet_paws')).toMatchObject({ kind: 'theme', label: 'Cozy Paws theme' })
    expect(unlockableMetaFor('nope')).toBeNull()
  })

  it('groups earned and locked badges cleanly and deduplicates repeated rows', () => {
    const grouped = groupBadges([
      { badge_key: 'first_selfie', earned_at: '2026-12-22T10:00:00Z' },
      { badge_key: 'first_selfie', earned_at: '2026-12-23T10:00:00Z' },
      { badge_key: 'cuddle_keepers', earned_at: '2026-12-24T10:00:00Z' },
    ])
    expect(grouped.earned).toHaveLength(2)
    expect(grouped.earned[0].earnedAt).toBe('2026-12-22T10:00:00Z')
    expect(grouped.locked).toHaveLength(BADGES.length - 2)
  })

  it('computes star ladder milestones accurately', () => {
    expect(computeNextMilestone(0)).toMatchObject({ next: { stars: 200 }, remaining: 200, pct: 0 })
    expect(computeNextMilestone(100)).toMatchObject({ next: { stars: 200 }, remaining: 100, pct: 50 })
    expect(computeNextMilestone(1000)).toMatchObject({ next: { stars: 2000 }, remaining: 1000, pct: 0 })
    expect(computeNextMilestone(12000)).toEqual({ currentStars: 12000, next: null, remaining: 0, pct: 100 })
  })

  it('unlocks both blush and berry_milk themes by default and locks pet_paws until earned', () => {
    expect(isAccentThemeUnlocked('blush', [])).toBe(true)
    expect(isAccentThemeUnlocked('berry_milk', [])).toBe(true)
    expect(isAccentThemeUnlocked('lavender', [])).toBe(false)
    expect(isAccentThemeUnlocked('lavender', ['theme_lavender'])).toBe(true)
    expect(isAccentThemeUnlocked('mint', [])).toBe(false)
    expect(isAccentThemeUnlocked('mint', ['theme_mint'])).toBe(true)
    expect(isAccentThemeUnlocked('pet_paws', [])).toBe(false)
    expect(isAccentThemeUnlocked('pet_paws', ['theme_pet_paws'])).toBe(true)
    expect(isAccentThemeUnlocked('peach', ['theme_peach'])).toBe(false)
    expect(unlockedAccentThemes(['theme_mint', 'theme_pet_paws']).map((t) => t.id)).toEqual([
      'blush',
      'berry_milk',
      'mint',
      'pet_paws',
    ])
  })

  it('checks daily surprise opened_by array safely', () => {
    expect(isSurpriseOpenedBy({ content: { opened_by: ['a', 'b'] } }, 'a')).toBe(true)
    expect(isSurpriseOpenedBy({ content: { opened_by: ['b'] } }, 'a')).toBe(false)
    expect(isSurpriseOpenedBy({ content: {} }, 'a')).toBe(false)
    expect(isSurpriseOpenedBy(null, 'a')).toBe(false)
  })

  it('groups star reasons and parses get_star_breakdown() payloads safely', () => {
    expect(labelForStarReason('daily_surprise').group).toBe('Daily Surprise')
    expect(labelForStarReason('mystery_event').label).toBe('Mystery Event')

    const grouped = groupStarReasons([
      { reason: 'note', total: 15, count: 3 },
      { reason: 'gratitude', total: 10, count: 2 },
      { reason: 'daily_surprise', total: 5, count: 1 },
    ])
    expect(grouped).toEqual([
      { group: 'Daily Notes', total: 25, count: 5 },
      { group: 'Daily Surprise', total: 5, count: 1 },
    ])

    expect(parseStarBreakdown(null)).toBeNull()
    expect(
      parseStarBreakdown({
        total: 55,
        myTotal: 30,
        otherTotal: 25,
        todayEarned: 10,
        myTodayEarned: 5,
        byReason: [{ reason: 'daily_surprise', total: 5, count: 1 }],
        recent: [{ id: 'r1', user_id: 'a', amount: 5, reason: 'daily_surprise', created_at: '2026-12-28T00:00:00Z' }],
      }),
    ).toEqual({
      total: 55,
      myTotal: 30,
      otherTotal: 25,
      todayEarned: 10,
      myTodayEarned: 5,
      byReason: [{ reason: 'daily_surprise', total: 5, count: 1 }],
      recent: [{ id: 'r1', user_id: 'a', amount: 5, reason: 'daily_surprise', created_at: '2026-12-28T00:00:00Z' }],
    })
  })
})
