import { describe, expect, it } from 'vitest'
import { MOODS, WEATHER } from './moods'
import { buildNotifications, DEFAULT_NOTIFICATION_PREFS, NOTIFICATION_MODULES } from './notifications'
import { isQuizAnswerMatch } from './play'
import { shouldSendThrottledPush } from './pushThrottle'
import { buildAwaySummary, truncateAtWord } from './romantic'
import { clearAllUserDrafts } from './useDraft'

const PATHS = {
  feelings: '/reach-out/send-feeling',
  notes: '/daily-notes/sweet-things',
  mood: '/mood-weather/orb',
  letters: '/reach-out/mailbox',
  capsules: '/memories/capsules',
  wishlist: '/adventures/wishlist',
  voice: '/reach-out/voice',
  promises: '/reach-out/promises',
  comfort: '/mood-weather/comfort',
  quiz: '/play-together/quiz',
}

describe('Stage 2 trust fixes', () => {
  it('C-07: every mood and weather ID renders a human label, never a raw ID', () => {
    for (const m of MOODS) {
      for (const w of WEATHER) {
        const items = buildAwaySummary(
          {
            day: '2026-12-30',
            moods: [{ author_id: 'b', orb_color: m.color, orb_shape: 'round', note: null, weather: w.id, battery: 80, battery_note: null }],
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
          },
          'a',
          'b',
          'Zuzu',
          PATHS,
        )
        const moodItem = items.find((i) => i.id === 'mood')
        expect(moodItem).toBeDefined()
        expect(moodItem!.text).toContain(m.label)
        expect(moodItem!.text).not.toContain('partly-cloudy')
        if (m.color === 'blush') expect(moodItem!.text).not.toMatch(/\bblush\b/i)
        if (m.color === 'periwinkle') expect(moodItem!.text).not.toMatch(/\bperiwinkle\b/i)
      }
    }
  })

  it('C-06: truncateAtWord cuts cleanly on a word boundary', () => {
    expect(truncateAtWord('short sweet note', 40)).toBe('short sweet note')
    expect(truncateAtWord('I love spending cozy mornings laughing with you forever', 25)).toBe('I love spending cozy…')
  })

  it('C-09: stop-word filter avoids false matches on the / your', () => {
    expect(isQuizAnswerMatch('The beach', 'The mall')).toBe(false)
    expect(isQuizAnswerMatch('Your eyes', 'your terrible singing')).toBe(false)
    expect(isQuizAnswerMatch('chai', 'tea')).toBe(false)
    expect(isQuizAnswerMatch('My favorite coffee shop', 'coffee shop')).toBe(true)
  })

  it('C-12: removes trivia switch, includes playlist switch, and bell reacts to new types', () => {
    const allKeys = NOTIFICATION_MODULES.flatMap((m) => m.submodules.map((s) => s.key))
    expect(allKeys).not.toContain('trivia')
    expect(allKeys).toContain('playlist')

    const baseCorner = {
      day: '2026-12-30',
      moods: [{ author_id: 'b', orb_color: 'blush', orb_shape: 'round', note: null, weather: 'sunny', battery: 90, battery_note: null }],
      selfies: [],
      hasQuestionToday: true,
      answers: [{ author_id: 'b' }],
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
      events: [
        { id: 'e1', type: 'gratitude', actor_id: 'b', payload: {}, created_at: '2026-12-30T10:00:00Z' },
        { id: 'e2', type: 'weekly_review', actor_id: 'b', payload: {}, created_at: '2026-12-30T10:05:00Z' },
        { id: 'e3', type: 'playlist_added', actor_id: 'b', payload: { title: 'Golden Hour' }, created_at: '2026-12-30T10:10:00Z' },
      ],
      upcomingLetters: [],
      upcomingCapsules: [],
    }
    const items = buildNotifications(baseCorner, { a: 'Ayu', b: 'Zuzu' }, 'a', 'UTC', new Date('2026-12-30T12:00:00Z'), DEFAULT_NOTIFICATION_PREFS)
    const titles = items.map((i) => i.title)
    expect(titles.some((t) => t.includes("answered today's question"))).toBe(true)
    expect(titles.some((t) => t.includes('checked in'))).toBe(true)
    expect(titles.some((t) => t.includes('dropped something in the jar'))).toBe(true)
    expect(titles.some((t) => t.includes('finished their weekly review'))).toBe(true)
    expect(titles.some((t) => t.includes('added a song for us'))).toBe(true)
  })

  it('C-13: push throttle blocks repeated alerts inside cooldown window', () => {
    localStorage.clear()
    expect(shouldSendThrottledPush('quiz|a', 600_000, 1_000_000)).toBe(true)
    expect(shouldSendThrottledPush('quiz|a', 600_000, 1_060_000)).toBe(false)
    expect(shouldSendThrottledPush('quiz|a', 600_000, 1_601_000)).toBe(true)
  })

  it('C-05: clearAllUserDrafts clears only that user drafts', () => {
    localStorage.clear()
    localStorage.setItem('olc-draft|a|mailbox', '{"value":"hi"}')
    localStorage.setItem('olc-draft|b|mailbox', '{"value":"keep"}')
    clearAllUserDrafts('a')
    expect(localStorage.getItem('olc-draft|a|mailbox')).toBeNull()
    expect(localStorage.getItem('olc-draft|b|mailbox')).not.toBeNull()
  })
})
