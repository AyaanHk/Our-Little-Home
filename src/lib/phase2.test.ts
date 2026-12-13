import type { CornerData, CornerMood } from './cornerData'
import { buildChips, allDone, pupStateFor } from './today'
import { buildBadges } from './badges'
import { buildFeed } from './feed'
import { orbFill, orbShape } from './orb'
import { seasonFor } from './season'
import { daysUntil, whenPhrase } from './time'
import { MODULES } from '../app/modules'
import { PATHS } from './paths'

const ME = 'me'
const OTHER = 'other'
const NOW = new Date('2026-12-10T10:00:00Z')

const mood = (author_id: string, over: Partial<CornerMood> = {}): CornerMood => ({
  author_id,
  orb_color: null,
  orb_shape: null,
  note: null,
  weather: null,
  battery: null,
  battery_note: null,
  ...over,
})

const empty = (over: Partial<CornerData> = {}): CornerData => ({
  day: '2026-12-10',
  moods: [],
  selfies: [],
  hasQuestionToday: false,
  todayQuestionId: null,
  answers: [],
  pet: null,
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
  ...over,
})
const chip = (d: CornerData | null, id: string) => buildChips(d, ME, OTHER, 'UTC', NOW).find((c) => c.id === id)!

describe('Today ribbon', () => {
  it('starts with nothing ticked, even before data has loaded', () => {
    expect(allDone(buildChips(null, ME, OTHER, 'UTC', NOW))).toBe(false)
    expect(buildChips(null, ME, OTHER, 'UTC', NOW)).toHaveLength(5)
  })
  it('ticks the mood chip only when an orb colour is set (not weather or battery alone)', () => {
    const weatherOnly = empty({
      moods: [mood(ME, { weather: 'sunny', battery: 70 }), mood(OTHER, { weather: 'rainy' })],
    })
    expect(chip(weatherOnly, 'mood')).toMatchObject({ done: false, people: { me: false, other: false } })

    const withOrbs = empty({
      moods: [mood(ME, { orb_color: 'sky', weather: 'sunny' }), mood(OTHER, { orb_color: 'peach' })],
    })
    expect(chip(withOrbs, 'mood')).toMatchObject({ done: true, people: { me: true, other: true } })
  })
  it('hides the other person\'s selfie until I have posted mine', () => {
    const onlyOther = empty({ selfies: [{ author_id: OTHER, status: 'pending' }] })
    expect(chip(onlyOther, 'selfie')).toMatchObject({ done: false, people: { me: false, other: null } })
    const both = empty({ selfies: [{ author_id: OTHER, status: 'pending' }, { author_id: ME, status: 'pending' }] })
    expect(chip(both, 'selfie')).toMatchObject({ done: true, people: { me: true, other: true } })
  })
  it('ticks "feed" only when the puppy was fed today in my time zone', () => {
    const fed = empty({ pet: { name: 'Biscuit', last_fed_at: '2026-12-10T08:00:00Z' } })
    const yesterday = empty({ pet: { name: 'Biscuit', last_fed_at: '2026-12-09T08:00:00Z' } })
    expect(chip(fed, 'feed')).toMatchObject({ done: true, label: 'Feed Biscuit' })
    expect(chip(yesterday, 'feed').done).toBe(false)
  })
  it('ticks the surprise box only when I opened it', () => {
    expect(chip(empty({ surprise: { content: { opened_by: [ME] } } }), 'surprise').done).toBe(true)
    expect(chip(empty({ surprise: { content: { opened_by: [OTHER] } } }), 'surprise').done).toBe(false)
    expect(chip(empty({ surprise: { content: {} } }), 'surprise').done).toBe(false)
  })
  it('only links to places that exist', () => {
    const exists = (path: string) => {
      const [, moduleId, tabId] = path.split('/')
      return MODULES.some((m) => m.id === moduleId && m.tabs.some((t) => t.id === tabId))
    }
    for (const p of Object.values(PATHS)) expect(exists(p), p).toBe(true)
  })
})

describe('badges', () => {
  it('counts only what is new for me, routes care packages to mood-weather, and leaves empty ones out', () => {
    const d = empty({
      carePackagesUnseen: 2,
      feelingsUnseen: 1,
      lettersWaiting: 1,
      capsulesWaiting: 0,
      selfies: [{ author_id: OTHER, status: 'pending' }, { author_id: ME, status: 'pending' }],
    })
    expect(buildBadges(d, ME)).toEqual({ 'mood-weather': 2, 'reach-out': 2, 'show-up': 1 })
    expect(buildBadges(null, ME)).toEqual({})
  })
})

describe('"Right now" feed', () => {
  const names = { [ME]: 'Sunny', [OTHER]: 'Moonie' }
  it('describes hugs, letters and capsules in plain words', () => {
    const d = empty({
      events: [{ id: '1', type: 'feeling', actor_id: OTHER, payload: { type: 'hug' }, created_at: NOW.toISOString() }],
      upcomingLetters: [{ id: 'l', from_id: OTHER, deliver_at: '2026-12-11T09:00:00Z' }],
      upcomingCapsules: [{ id: 'c', author_id: OTHER, unlock_at: '2026-12-13T09:00:00Z' }],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW).map((i) => i.text)).toEqual([
      'Moonie sent you a hug', 'A letter arrives tomorrow', 'New capsule unlocks in 3 days',
    ])
  })
  it('shows received care packages (with or without item) and skips unknown feeling types', () => {
    const d = empty({
      recentFeelings: [
        { id: 'f1', from_id: OTHER, type: 'care-package', item: 'warm soup', note: 'feel better', created_at: NOW.toISOString(), seen_at: null },
        { id: 'f2', from_id: OTHER, type: 'care-package', item: null, note: null, created_at: NOW.toISOString(), seen_at: null },
        { id: 'f3', from_id: OTHER, type: 'hug', item: null, note: null, created_at: NOW.toISOString(), seen_at: null },
        { id: 'f4', from_id: OTHER, type: 'unknown-type', item: null, note: null, created_at: NOW.toISOString(), seen_at: null },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'feeling-f1', emoji: '🎁', text: 'Moonie sent you a care package: warm soup', to: PATHS.comfort },
      { key: 'feeling-f2', emoji: '🎁', text: 'Moonie sent you a care package', to: PATHS.comfort },
      { key: 'feeling-f3', emoji: '🤗', text: 'Moonie sent you a hug' },
    ])
  })
  it('skips event types it does not know yet', () => {
    const d = empty({ events: [{ id: '1', type: 'mystery', actor_id: OTHER, payload: {}, created_at: NOW.toISOString() }] })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([])
  })
})

describe('mood orbs', () => {
  it('accepts palette names and hex colours, and ignores anything else', () => {
    expect(orbFill('Sky')).toBe('#CFE8FF')
    expect(orbFill('#FFAA00')).toBe('#ffaa00')
    expect(orbFill('red; background:url(x)')).toBeNull()
    expect(orbFill(null)).toBeNull()
  })
  it('falls back to a round orb', () => {
    expect(orbShape('heart')).toBe('heart')
    expect(orbShape('flower')).toBe('flower')
    expect(orbShape('weird')).toBe('round')
    expect(orbShape(undefined)).toBe('round')
  })
})

describe('seasons and countdown words', () => {
  it('maps months to seasons', () => {
    expect(seasonFor(new Date('2026-12-10T10:00:00Z'))).toBe('winter')
    expect(seasonFor(new Date('2026-04-10T10:00:00Z'))).toBe('spring')
    expect(seasonFor(new Date('2026-07-10T10:00:00Z'))).toBe('summer')
    expect(seasonFor(new Date('2026-10-10T10:00:00Z'))).toBe('autumn')
  })
  it('counts whole days in the right time zone', () => {
    expect(daysUntil('2026-12-11T09:00:00Z', 'UTC', NOW)).toBe(1)
    expect(whenPhrase('2026-12-10T20:00:00Z', 'UTC', NOW)).toBe('today')
    expect(whenPhrase('2026-12-11T09:00:00Z', 'UTC', NOW)).toBe('tomorrow')
    expect(whenPhrase('2026-12-15T09:00:00Z', 'UTC', NOW)).toBe('in 5 days')
  })
})

describe('puppy behaviour', () => {
  it('sleeps late at night, cheers when everything is done, otherwise wanders', () => {
    expect(pupStateFor('UTC', true, new Date('2026-12-10T23:00:00Z'))).toBe('sleep')
    expect(pupStateFor('UTC', false, new Date('2026-12-10T03:00:00Z'))).toBe('sleep')
    expect(pupStateFor('UTC', true, new Date('2026-12-10T12:00:00Z'))).toBe('cheer')
    expect(pupStateFor('UTC', false, new Date('2026-12-10T12:00:00Z'))).toBe('walk')
    expect(pupStateFor('Asia/Karachi', false, new Date('2026-12-10T19:00:00Z'))).toBe('sleep') // 00:00 in Karachi
  })
})
