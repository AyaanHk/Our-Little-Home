import type { CornerData, CornerMood, CornerPet } from './cornerData'
import { buildChips, allDone, pupStateFor, pupThoughtFor } from './today'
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

const pet = (over: Partial<CornerPet> = {}): CornerPet => ({
  name: 'Biscuit',
  species: 'puppy',
  fullness: 60,
  happiness: 60,
  sleepiness: 20,
  level: 1,
  xp: 0,
  last_fed_at: null,
  accessories: [],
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
  totalStars: 0,
  unlockedItems: [],
  surprise: { content: { opened_by: [ME] } },
  dailySurpriseOpenedByMe: true,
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
    const fed = empty({ pet: pet({ last_fed_at: '2026-12-10T08:00:00Z' }) })
    const yesterday = empty({ pet: pet({ last_fed_at: '2026-12-09T08:00:00Z' }) })
    expect(chip(fed, 'feed')).toMatchObject({ done: true, label: 'Feed Biscuit' })
    expect(chip(yesterday, 'feed').done).toBe(false)
  })
  it('ticks the surprise box only when I opened it', () => {
    expect(chip(empty({ surprise: { content: { opened_by: [ME] } }, dailySurpriseOpenedByMe: true }), 'surprise').done).toBe(true)
    expect(chip(empty({ surprise: { content: { opened_by: [OTHER] } }, dailySurpriseOpenedByMe: false }), 'surprise').done).toBe(false)
    expect(chip(empty({ surprise: { content: {} }, dailySurpriseOpenedByMe: false }), 'surprise').done).toBe(false)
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
  it('also adds a show-up badge when my own selfie needs a retake (retry)', () => {
    const retryOnly = empty({ selfies: [{ author_id: ME, status: 'retry' }] })
    expect(buildBadges(retryOnly, ME)).toEqual({ 'show-up': 1 })
    const both = empty({
      selfies: [
        { author_id: ME, status: 'retry' },
        { author_id: OTHER, status: 'pending' },
      ],
    })
    expect(buildBadges(both, ME)).toEqual({ 'show-up': 2 })
  })
  it('includes unredeemed promises for me in the reach-out badge', () => {
    const withPromises = empty({ feelingsUnseen: 1, lettersWaiting: 0, unredeemedPromisesForMe: 2 })
    expect(buildBadges(withPromises, ME)).toEqual({ 'reach-out': 3 })
  })
  it('adds Phase 7 badges for play-together and adventures when waiting', () => {
    const withP7 = empty({
      quizWaiting: 2,
      thisOrThatWaiting: 1,
      revealedWishlistForMe: 3,
      wishlistFulfillPending: 1,
    })
    expect(buildBadges(withP7, ME)).toEqual({ 'play-together': 3, adventures: 4 })
  })
  it('adds a surprises badge only when today\'s Daily Surprise Box is unopened by me', () => {
    expect(buildBadges(empty({ dailySurpriseOpenedByMe: false }), ME)).toEqual({ surprises: 1 })
    expect(buildBadges(empty({ dailySurpriseOpenedByMe: true }), ME)).toEqual({})
  })
  it('generates cozy pup thought bubbles from time of day and existing CornerData', () => {
    expect(pupThoughtFor(empty({ wishlistFulfillPending: 1 }), 'UTC', new Date('2026-12-10T10:00:00Z'))).toContain('wish')
    expect(pupThoughtFor(empty({ lettersWaiting: 1 }), 'UTC', new Date('2026-12-10T10:00:00Z'))).toContain('letter')
    expect(
      pupThoughtFor(
        empty({ selfies: [{ author_id: ME, status: 'confirmed' }, { author_id: OTHER, status: 'confirmed' }] }),
        'UTC',
        new Date('2026-12-10T10:00:00Z'),
      ),
    ).toContain('Both of you')
    expect(pupThoughtFor(null, 'UTC', new Date('2026-12-10T23:00:00Z'))).toContain('Late-night')
    expect(pupThoughtFor(null, 'UTC', new Date('2026-12-10T08:00:00Z'))).toContain('morning')
    expect(pupThoughtFor(null, 'UTC', new Date('2026-12-10T14:00:00Z'))).toContain('afternoon')
    expect(pupThoughtFor(null, 'UTC', new Date('2026-12-10T19:00:00Z'))).toContain('Golden hour')
  })
})

describe('"Today" feed', () => {
  const names = { [ME]: 'Sunny', [OTHER]: 'Moonie' }
  it('describes today happenings and only shows letters/capsules arriving today', () => {
    const d = empty({
      events: [
        { id: '1', type: 'feeling', actor_id: OTHER, payload: { type: 'hug' }, created_at: NOW.toISOString() },
        { id: 'old', type: 'feeling', actor_id: OTHER, payload: { type: 'kiss' }, created_at: '2026-12-09T23:59:59Z' },
      ],
      upcomingLetters: [
        { id: 'l-today', from_id: OTHER, deliver_at: '2026-12-10T18:00:00Z' },
        { id: 'l-tmrw', from_id: OTHER, deliver_at: '2026-12-11T09:00:00Z' },
      ],
      upcomingCapsules: [
        { id: 'c-today', author_id: OTHER, unlock_at: '2026-12-10T20:00:00Z' },
        { id: 'c-later', author_id: OTHER, unlock_at: '2026-12-13T09:00:00Z' },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW).map((i) => i.text)).toEqual([
      'Moonie sent you a hug',
      'A letter arrives today',
      'New capsule unlocks today',
    ])
  })
  it('respects local midnight (12:00 AM) boundaries for timezone-shifted days', () => {
    // 2026-12-10T18:59Z is 23:59 Dec 10 in Asia/Karachi; 19:00Z is 00:00 Dec 11 in Asia/Karachi
    const d = empty({
      events: [
        { id: 'before-mid', type: 'feeling', actor_id: OTHER, payload: { type: 'hug' }, created_at: '2026-12-10T18:59:00Z' },
        { id: 'after-mid', type: 'feeling', actor_id: OTHER, payload: { type: 'good-luck' }, created_at: '2026-12-10T19:00:00Z' },
      ],
    })
    const feed = buildFeed(d, names, ME, 'Asia/Karachi', new Date('2026-12-10T20:00:00Z'))
    expect(feed.map((i) => i.text)).toEqual(['Moonie sent you good luck'])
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
  it('renders Phase 4 selfie, pet feeding, and room unlock events with links', () => {
    const d = empty({
      pet: pet({ name: 'Mochi' }),
      events: [
        { id: 'e1', type: 'selfie_confirmed', actor_id: OTHER, payload: { author_id: ME, day: '2026-12-10' }, created_at: NOW.toISOString() },
        { id: 'e2', type: 'selfie_confirmed', actor_id: ME, payload: { author_id: OTHER, day: '2026-12-10' }, created_at: NOW.toISOString() },
        { id: 'e3', type: 'selfie_retry', actor_id: OTHER, payload: { author_id: ME, day: '2026-12-10' }, created_at: NOW.toISOString() },
        { id: 'e4', type: 'pet_fed', actor_id: OTHER, payload: { source: 'selfies', day: '2026-12-10' }, created_at: NOW.toISOString() },
        { id: 'e5', type: 'pet_fed', actor_id: ME, payload: { source: 'snack' }, created_at: NOW.toISOString() },
        { id: 'e6', type: 'room_unlock', actor_id: null, payload: { item_key: 'cozy_rug' }, created_at: NOW.toISOString() },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-e1', emoji: '📸', text: 'Moonie confirmed your selfie', to: PATHS.selfie },
      { key: 'event-e2', emoji: '📸', text: "You confirmed Moonie's selfie", to: PATHS.selfie },
      { key: 'event-e3', emoji: '↻', text: 'Moonie asked for a fresh selfie', to: PATHS.selfie },
      { key: 'event-e4', emoji: '🍓', text: 'Mochi got a meal!', to: PATHS.feedPet },
      { key: 'event-e5', emoji: '🍓', text: 'You fed Mochi', to: PATHS.feedPet },
      { key: 'event-e6', emoji: '✨', text: 'Unlocked Cozy rug for the room!', to: '/our-little-world/the-room' },
    ])
  })
  it('renders password_reset feed events with a link to security settings', () => {
    const d = empty({
      events: [
        { id: 'p1', type: 'password_reset', actor_id: ME, payload: { target_id: OTHER }, created_at: NOW.toISOString() },
        { id: 'p2', type: 'password_reset', actor_id: OTHER, payload: { target_id: ME }, created_at: NOW.toISOString() },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-p1', emoji: '🔑', text: 'You helped set a temporary password', to: '/settings/security' },
      { key: 'event-p2', emoji: '🔑', text: 'Moonie set a temporary password for you', to: '/settings/security' },
    ])
  })
  it('renders Phase 5 feelings, promises, and voice note events with links', () => {
    const d = empty({
      events: [
        { id: 'f1', type: 'feeling', actor_id: OTHER, payload: { type: 'miss-you' }, created_at: NOW.toISOString() },
        { id: 'f2', type: 'feeling', actor_id: OTHER, payload: { type: 'kiss' }, created_at: NOW.toISOString() },
        { id: 'f3', type: 'feeling', actor_id: OTHER, payload: { type: 'call-me' }, created_at: NOW.toISOString() },
        { id: 'pr1', type: 'promise_given', actor_id: OTHER, payload: { title: 'One free hug' }, created_at: NOW.toISOString() },
        { id: 'pr2', type: 'promise_redeemed', actor_id: OTHER, payload: { title: 'Movie night' }, created_at: NOW.toISOString() },
        { id: 'vn1', type: 'voice_note', actor_id: OTHER, payload: { duration_s: 18 }, created_at: NOW.toISOString() },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-f1', emoji: '💗', text: 'Moonie sent you a "miss you"' },
      { key: 'event-f2', emoji: '💋', text: 'Moonie sent you a kiss' },
      { key: 'event-f3', emoji: '📞', text: 'Moonie sent you a "call me"' },
      { key: 'event-pr1', emoji: '🎟️', text: 'Moonie made you a little promise: One free hug', to: PATHS.promises },
      { key: 'event-pr2', emoji: '✨', text: 'Moonie redeemed your promise: Movie night', to: PATHS.promises },
      { key: 'event-vn1', emoji: '🎙️', text: 'Moonie left you a voice note', to: PATHS.voiceNotes },
    ])
  })
  it('renders Phase 6 capsule, timeline, corkboard, and today upcoming capsule events with links', () => {
    const d = empty({
      events: [
        { id: 'c1', type: 'capsule_unlocked', actor_id: OTHER, payload: { title: 'Summer trip' }, created_at: NOW.toISOString() },
        { id: 't1', type: 'timeline_event', actor_id: ME, payload: { title: 'First tea', emoji: '☕' }, created_at: NOW.toISOString() },
        { id: 'p1', type: 'corkboard_pin', actor_id: OTHER, payload: { corkboard_id: 'cb-1' }, created_at: NOW.toISOString() },
      ],
      upcomingCapsules: [{ id: 'uc1', author_id: OTHER, unlock_at: '2026-12-10T21:00:00Z' }],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-c1', emoji: '🔮', text: 'Moonie opened a time capsule: Summer trip', to: PATHS.capsules },
      { key: 'event-t1', emoji: '☕', text: 'You added a milestone: First tea', to: PATHS.timeline },
      { key: 'event-p1', emoji: '📌', text: 'Moonie pinned a photo to the corkboard', to: PATHS.corkboard },
      { key: 'capsule-uc1', emoji: '🔮', text: 'New capsule unlocks today', to: PATHS.capsules },
    ])
  })
  it('renders Phase 7 Play Together and Adventures feed events with links', () => {
    const d = empty({
      events: [
        { id: 'q1', type: 'quiz_answered', actor_id: OTHER, payload: {}, created_at: NOW.toISOString() },
        { id: 'tt1', type: 'this_or_that_match', actor_id: OTHER, payload: { label: 'Chai' }, created_at: NOW.toISOString() },
        { id: 'g1', type: 'goal_completed', actor_id: ME, payload: { title: 'Daily walks' }, created_at: NOW.toISOString() },
        { id: 'bp1', type: 'bucket_place', actor_id: OTHER, payload: { title: 'Kyoto' }, created_at: NOW.toISOString() },
        { id: 'bp2', type: 'bucket_visited', actor_id: ME, payload: { title: 'Istanbul' }, created_at: NOW.toISOString() },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-q1', emoji: '🎲', text: 'Moonie answered a Know-Me Quiz question', to: PATHS.quiz },
      { key: 'event-tt1', emoji: '💞', text: 'This or That match: Chai!', to: PATHS.thisOrThat },
      { key: 'event-g1', emoji: '🌸', text: 'Goal bloomed: Daily walks', to: PATHS.goalsGarden },
      { key: 'event-bp1', emoji: '🗺️', text: 'Moonie pinned a dream place: Kyoto', to: PATHS.bucketList },
      { key: 'event-bp2', emoji: '📍', text: 'Stamped as visited: Istanbul', to: PATHS.bucketList },
    ])
    const advOnly = empty({
      events: [{ id: 'a1', type: 'adventure_done', actor_id: OTHER, payload: { title: 'Picnic' }, created_at: NOW.toISOString() }],
    })
    expect(buildFeed(advOnly, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-a1', emoji: '🎡', text: 'We did this: Picnic', to: PATHS.adventureWheel },
    ])
  })
  it('renders Phase 8 surprise_opened, badge_earned, and love-note/theme unlock events with links', () => {
    const d = empty({
      events: [
        { id: 's1', type: 'surprise_opened', actor_id: OTHER, payload: { kind: 'compliment' }, created_at: NOW.toISOString() },
        { id: 'b1', type: 'badge_earned', actor_id: ME, payload: { badge_key: 'first_selfie' }, created_at: NOW.toISOString() },
        { id: 'u1', type: 'room_unlock', actor_id: ME, payload: { item_key: 'love_note_1' }, created_at: NOW.toISOString() },
        { id: 'u2', type: 'room_unlock', actor_id: ME, payload: { item_key: 'theme_lavender' }, created_at: NOW.toISOString() },
      ],
    })
    expect(buildFeed(d, names, ME, 'UTC', NOW)).toEqual([
      { key: 'event-s1', emoji: '🎁', text: "Moonie opened today's Daily Surprise Box", to: PATHS.surprise },
      { key: 'event-b1', emoji: '📸', text: 'Earned badge: First Smile Together!', to: PATHS.badges },
      { key: 'event-u1', emoji: '💌', text: 'Unlocked love note: For the Spark!', to: PATHS.unlockables },
      { key: 'event-u2', emoji: '💜', text: 'Unlocked Lavender Dream palette!', to: PATHS.unlockables },
    ])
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
    expect(pupStateFor('UTC', false, new Date('2026-12-10T12:00:00Z'), true)).toBe('sleep')
    expect(pupStateFor('Asia/Karachi', false, new Date('2026-12-10T19:00:00Z'))).toBe('sleep') // 00:00 in Karachi
  })
})
