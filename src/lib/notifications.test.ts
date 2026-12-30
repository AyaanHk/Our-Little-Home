import { readFileSync } from 'node:fs'
import type { CornerData } from './cornerData'
import {
  DEFAULT_ITEM_PREFS,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PUSH_PREFS,
  NOTIFICATION_MODULES,
  buildNotifications,
  formatPushTitle,
  getBellLastOpenedAt,
  isDeletableNotificationKey,
  isWithinQuietHours,
  parseNotificationPrefs,
  setBellLastOpenedAt,
  urlBase64ToUint8Array,
} from './notifications'
import { DEFAULT_ITEM_BY_TYPE, DEFAULT_PUSH_BY_TYPE } from '../../supabase/functions/_shared/webpush'
import { PATHS } from './paths'

const NOW = new Date('2026-12-16T10:00:00Z')

const emptyCorner = (over: Partial<CornerData> = {}): CornerData => ({
  day: '2026-12-16',
  moods: [],
  selfies: [],
  hasQuestionToday: false,
  todayQuestionId: null,
  answers: [],
  pet: null,
  totalStars: 0,
  unlockedItems: [],
  surprise: { content: { opened_by: ['me'] } },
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

describe('notification preferences and quiet hours', () => {
  it('defines all 9 modules with built modules ON and upcoming modules OFF by default', () => {
    expect(NOTIFICATION_MODULES).toHaveLength(9)
    expect(DEFAULT_ITEM_PREFS.feelings).toBe(true)
    expect(DEFAULT_ITEM_PREFS.selfies).toBe(true)
    expect(DEFAULT_ITEM_PREFS.notes).toBe(true)
    expect(DEFAULT_ITEM_PREFS.moodOrb).toBe(true)
    expect(DEFAULT_ITEM_PREFS.pet).toBe(true)
    expect(DEFAULT_ITEM_PREFS.capsules).toBe(true)
    expect(DEFAULT_ITEM_PREFS.timeline).toBe(true)
    expect(DEFAULT_ITEM_PREFS.corkboard).toBe(true)
    expect(DEFAULT_ITEM_PREFS.onThisDay).toBe(true)
    expect(DEFAULT_ITEM_PREFS.quiz).toBe(true)
    expect(DEFAULT_ITEM_PREFS.thisOrThat).toBe(true)
    expect(DEFAULT_ITEM_PREFS.playlist).toBe(true)
    expect(DEFAULT_ITEM_PREFS.bucketList).toBe(true)
    expect(DEFAULT_ITEM_PREFS.adventureWheel).toBe(true)
    expect(DEFAULT_ITEM_PREFS.goalsGarden).toBe(true)
    expect(DEFAULT_ITEM_PREFS.wishlist).toBe(true)
    expect(DEFAULT_ITEM_PREFS.unlockables).toBe(true)
    expect(DEFAULT_ITEM_PREFS.surpriseBox).toBe(true)
    expect(DEFAULT_ITEM_PREFS.badges).toBe(true)

    expect(DEFAULT_PUSH_PREFS.quiz).toBe(true)
    expect(DEFAULT_PUSH_PREFS.thisOrThat).toBe(false)
    expect(DEFAULT_PUSH_PREFS.playlist).toBe(true)
    expect(DEFAULT_PUSH_PREFS.bucketList).toBe(true)
    expect(DEFAULT_PUSH_PREFS.adventureWheel).toBe(false)
    expect(DEFAULT_PUSH_PREFS.goalsGarden).toBe(true)
    expect(DEFAULT_PUSH_PREFS.wishlist).toBe(true)
    expect(DEFAULT_PUSH_PREFS.unlockables).toBe(false)
    expect(DEFAULT_PUSH_PREFS.surpriseBox).toBe(false)
    expect(DEFAULT_PUSH_PREFS.badges).toBe(false)

    expect(DEFAULT_PUSH_PREFS.selfies).toBe(true)
    expect(DEFAULT_PUSH_PREFS.notes).toBe(true)
    expect(DEFAULT_PUSH_PREFS.moodOrb).toBe(true)
    expect(DEFAULT_PUSH_PREFS.pet).toBe(false)
    expect(DEFAULT_PUSH_PREFS.room).toBe(false)
    expect(DEFAULT_PUSH_PREFS.capsules).toBe(true)
    expect(DEFAULT_PUSH_PREFS.timeline).toBe(true)
    expect(DEFAULT_PUSH_PREFS.corkboard).toBe(true)
    expect(DEFAULT_PUSH_PREFS.onThisDay).toBe(true)
  })

  it('parses defaults safely and stays backward-compatible with older flat prefs', () => {
    expect(parseNotificationPrefs(null)).toEqual(DEFAULT_NOTIFICATION_PREFS)
    expect(parseNotificationPrefs([])).toEqual(DEFAULT_NOTIFICATION_PREFS)
    expect(DEFAULT_NOTIFICATION_PREFS.keepDeletedNotifications).toBe(false)
    const parsed = parseNotificationPrefs({
      feelings: false,
      mood: false,
      keepDeletedNotifications: true,
      items: { capsules: true },
      push: { pet: true, mood: false },
      quietHours: { enabled: true, start: '23:00', end: 'bad-time' },
    })
    expect(parsed.keepDeletedNotifications).toBe(true)
    expect(parsed.items.feelings).toBe(false)
    expect(parsed.items.moodOrb).toBe(false)
    expect(parsed.items.weather).toBe(false)
    expect(parsed.items.capsules).toBe(true)
    expect(parsed.push.pet).toBe(true)
    expect(parsed.push.moodOrb).toBe(false)
    expect(parsed.quietHours).toEqual({ enabled: true, start: '23:00', end: '07:30' })
    expect(parsed.goodnightHours).toEqual({ start: '23:00', end: '06:00' })
    expect(
      parseNotificationPrefs({ goodnightHours: { start: '22:15', end: 'invalid' } }).goodnightHours,
    ).toEqual({ start: '22:15', end: '06:00' })
  })

  it('handles overnight quiet hours across timezones (22:30 -> 07:30)', () => {
    const prefs = parseNotificationPrefs({
      quietHours: { enabled: true, start: '22:30', end: '07:30' },
    })
    expect(isWithinQuietHours(prefs, 'Asia/Karachi', new Date('2026-12-16T18:00:00Z'))).toBe(true)
    expect(isWithinQuietHours(prefs, 'Asia/Karachi', new Date('2026-12-16T02:00:00Z'))).toBe(true)
    expect(isWithinQuietHours(prefs, 'Asia/Karachi', new Date('2026-12-16T02:30:00Z'))).toBe(false)
    expect(isWithinQuietHours(prefs, 'Asia/Karachi', new Date('2026-12-16T10:00:00Z'))).toBe(false)
  })

  it('handles same-day quiet hours and disabled state', () => {
    const daytime = parseNotificationPrefs({
      quietHours: { enabled: true, start: '13:00', end: '15:00' },
    })
    expect(isWithinQuietHours(daytime, 'UTC', new Date('2026-12-16T14:00:00Z'))).toBe(true)
    expect(isWithinQuietHours(daytime, 'UTC', new Date('2026-12-16T16:00:00Z'))).toBe(false)
    expect(isWithinQuietHours(DEFAULT_NOTIFICATION_PREFS, 'UTC', new Date('2026-12-16T23:30:00Z'))).toBe(false)
  })
})

describe('buildNotifications', () => {
  const names = { me: 'Sunny', other: 'Moonie' }

  it('returns empty array when corner is null or notifications are disabled', () => {
    expect(buildNotifications(null, names, 'me', 'UTC', NOW)).toEqual([])
    const corner = emptyCorner({ recentNotes: 2 })
    expect(buildNotifications(corner, names, 'me', 'UTC', NOW, { ...DEFAULT_NOTIFICATION_PREFS, enabled: false })).toEqual([])
  })

  it('combines unseen feelings, pending selfies, delivered letters, promises, voice notes, and upcoming mail', () => {
    const corner = emptyCorner({
      recentFeelings: [
        { id: 'f1', from_id: 'other', type: 'miss-you', item: null, note: null, created_at: NOW.toISOString(), seen_at: null },
        { id: 'f2', from_id: 'other', type: 'hug', item: null, note: null, created_at: NOW.toISOString(), seen_at: NOW.toISOString() },
      ],
      selfies: [{ author_id: 'other', status: 'pending' }],
      deliveredLettersWaiting: [{ id: 'l1', from_id: 'other', deliver_at: NOW.toISOString() }],
      activePromisesForMe: [{ id: 'p1', from_id: 'other', title: 'One free hug', created_at: NOW.toISOString(), expires_at: null }],
      recentVoiceNotes: [{ id: 'v1', from_id: 'other', duration_s: 24, caption: 'Morning!', created_at: NOW.toISOString() }],
      upcomingLetters: [{ id: 'u1', from_id: 'other', deliver_at: '2026-12-17T09:00:00Z' }],
    })

    const list = buildNotifications(corner, names, 'me', 'UTC', NOW)
    expect(list.filter((i) => i.unread)).toHaveLength(5)
    expect(list.map((i) => i.to)).toEqual([
      PATHS.sendFeeling,
      PATHS.selfie,
      PATHS.mailbox,
      PATHS.promises,
      PATHS.voiceNotes,
      PATHS.mailbox,
    ])
    expect(list[0].title).toContain('Moonie')
    expect(list[4].title).toContain('0:24')
    expect(list[5].unread).toBe(false)
    expect(list[5].subtitle).toBe('Arrives tomorrow')
  })

  it('adds an evening streak-at-risk reminder when a streak is active and my selfie is not posted yet', () => {
    const corner = emptyCorner({
      streakSummary: {
        current: 5,
        best: 5,
        graceUsedThisWeek: true,
        graceDays: [],
        totalBothDays: 5,
        activeCutoff: '2026-12-16',
        recentDays: [],
      },
    })
    const morning = buildNotifications(corner, names, 'me', 'UTC', new Date('2026-12-16T10:00:00Z'))
    expect(morning.some((i) => i.key.startsWith('notif-streak-risk'))).toBe(false)

    const evening = buildNotifications(corner, names, 'me', 'UTC', new Date('2026-12-16T19:30:00Z'))
    expect(evening.some((i) => i.key.startsWith('notif-streak-risk') && i.title.includes('5-day streak'))).toBe(true)
  })

  it('includes unlocked/upcoming capsules, timeline milestones, corkboard pins, and On This Day when enabled and marks deletable keys', () => {
    const corner = emptyCorner({
      onThisDayCount: 2,
      unlockedCapsulesWaiting: [
        { id: 'c1', author_id: 'other', title: 'Winter note', to: 'both', unlock_at: NOW.toISOString() },
      ],
      upcomingCapsules: [{ id: 'c2', author_id: 'other', unlock_at: '2026-12-19T09:00:00Z' }],
      events: [
        {
          id: 'e-tl',
          type: 'timeline_event',
          actor_id: 'other',
          payload: { timeline_id: 'tl-1', title: 'First hike', emoji: '⛰️' },
          created_at: NOW.toISOString(),
        },
        {
          id: 'e-cb',
          type: 'corkboard_pin',
          actor_id: 'other',
          payload: { corkboard_id: 'cb-1' },
          created_at: NOW.toISOString(),
        },
      ],
    })
    const prefs = parseNotificationPrefs({
      items: { capsules: true, timeline: true, corkboard: true, onThisDay: true },
    })
    const list = buildNotifications(corner, names, 'me', 'UTC', NOW, prefs)
    expect(list.map((i) => ({ key: i.key, to: i.to, unread: i.unread }))).toEqual([
      { key: 'notif-capsule-c1', to: PATHS.capsules, unread: true },
      { key: 'notif-on-this-day-2026-12-16', to: PATHS.onThisDay, unread: false },
      { key: 'notif-upcoming-capsule-c2', to: PATHS.capsules, unread: false },
      { key: 'notif-timeline-tl-1', to: PATHS.timeline, unread: false },
      { key: 'notif-corkboard-cb-1', to: PATHS.corkboard, unread: false },
    ])
    expect(list[0].title).toContain('Winter note')
    expect(list[3].emoji).toBe('⛰️')
    expect(isDeletableNotificationKey('notif-capsule-c1')).toBe(true)
    expect(isDeletableNotificationKey('notif-timeline-tl-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-corkboard-cb-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-upcoming-capsule-c2')).toBe(false)
  })

  it('decodes url-safe base64 VAPID keys into Uint8Array', () => {
    const bytes = urlBase64ToUint8Array('AQID')
    expect(Array.from(bytes)).toEqual([1, 2, 3])
  })

  it('keeps client and server notification preference defaults in exact parity (zero key drift)', () => {
    expect(DEFAULT_ITEM_BY_TYPE).toEqual(DEFAULT_ITEM_PREFS)
    expect(DEFAULT_PUSH_BY_TYPE).toEqual(DEFAULT_PUSH_PREFS)
    const sendPushSrc = readFileSync('supabase/functions/send-push/index.ts', 'utf8')
    const sharedSrc = readFileSync('supabase/functions/_shared/webpush.ts', 'utf8')
    const itemBlock = sharedSrc.match(/export const DEFAULT_ITEM_BY_TYPE[\s\S]*?\n\}/)?.[0].replace('export ', '')
    const pushBlock = sharedSrc.match(/export const DEFAULT_PUSH_BY_TYPE[\s\S]*?\n\}/)?.[0].replace('export ', '')
    expect(itemBlock && sendPushSrc.includes(itemBlock)).toBe(true)
    expect(pushBlock && sendPushSrc.includes(pushBlock)).toBe(true)
  })

  it('surfaces Phase 7 waiting turns and partner events when enabled and marks Phase 7 keys deletable', () => {
    const corner = emptyCorner({
      quizWaiting: 2,
      thisOrThatWaiting: 1,
      revealedWishlistForMe: 3,
      wishlistFulfillPending: 2,
      events: [
        { id: 'e-qz', type: 'quiz_answered', actor_id: 'other', payload: { answer_id: 'qa-1' }, created_at: NOW.toISOString() },
        { id: 'e-tt', type: 'this_or_that_match', actor_id: 'other', payload: { label: 'Chai' }, created_at: NOW.toISOString() },
        { id: 'e-gl', type: 'goal_completed', actor_id: 'other', payload: { goal_id: 'g-1', title: 'Read more' }, created_at: NOW.toISOString() },
        { id: 'e-bp', type: 'bucket_visited', actor_id: 'other', payload: { bucket_id: 'b-1', title: 'Kyoto' }, created_at: NOW.toISOString() },
        { id: 'e-ad', type: 'adventure_done', actor_id: 'other', payload: { adventure_id: 'a-1', title: 'Picnic' }, created_at: NOW.toISOString() },
      ],
    })
    const list = buildNotifications(corner, names, 'me', 'UTC', NOW)
    expect(list.some((i) => i.key.startsWith('notif-quiz-waiting-') && i.unread && i.to === PATHS.quiz)).toBe(true)
    expect(list.some((i) => i.key.startsWith('notif-tot-waiting-') && i.unread && i.to === PATHS.thisOrThat)).toBe(true)
    expect(list.some((i) => i.key.startsWith('notif-wishlist-for-me-') && i.unread && i.to === PATHS.wishlist)).toBe(true)
    expect(list.some((i) => i.key.startsWith('notif-wishlist-approval-') && i.unread && i.to === PATHS.wishlist)).toBe(true)
    expect(list.some((i) => i.key === 'notif-goal-g-1' && i.title.includes('Read more'))).toBe(true)
    expect(list.some((i) => i.key === 'notif-bucket-b-1' && i.title.includes('Kyoto'))).toBe(true)
    expect(list.some((i) => i.key === 'notif-adventure-a-1' && i.title.includes('Picnic'))).toBe(true)
    expect(isDeletableNotificationKey('notif-bucket-b-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-adventure-a-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-goal-g-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-puzzle-pz-1')).toBe(false)
    expect(isDeletableNotificationKey('notif-wishlist-w-1')).toBe(true)
    expect(isDeletableNotificationKey('notif-wishlist-for-me-2026-12-10-3')).toBe(false)
    expect(isDeletableNotificationKey('notif-wishlist-approval-2026-12-10-2')).toBe(false)
  })

  it('surfaces unopened Daily Surprise Box, badge_earned, and Phase 8 love-note/theme unlock notifications', () => {
    const corner = emptyCorner({
      surprise: { content: { opened_by: [] } },
      dailySurpriseOpenedByMe: false,
      events: [
        { id: 'e-bdg', type: 'badge_earned', actor_id: 'other', payload: { badge_key: 'first_selfie' }, created_at: NOW.toISOString() },
        { id: 'e-ln', type: 'room_unlock', actor_id: 'other', payload: { item_key: 'love_note_1' }, created_at: NOW.toISOString() },
        { id: 'e-th', type: 'room_unlock', actor_id: 'other', payload: { item_key: 'theme_mint' }, created_at: NOW.toISOString() },
      ],
    })
    const list = buildNotifications(corner, names, 'me', 'UTC', NOW)
    expect(list.some((i) => i.key === 'notif-surprise-box-2026-12-16' && i.unread && i.to === PATHS.surprise)).toBe(true)
    expect(list.some((i) => i.key === 'notif-badge-first_selfie' && i.to === PATHS.badges)).toBe(true)
    expect(list.some((i) => i.key === 'notif-unlock-love_note_1' && i.to === PATHS.unlockables)).toBe(true)
    expect(list.some((i) => i.key === 'notif-unlock-theme_mint' && i.to === PATHS.unlockables)).toBe(true)
  })

  it('persists per-device bell last-opened timestamp and generates spoiler-free push titles', () => {
    setBellLastOpenedAt('user-1', '2026-12-16T11:00:00Z')
    expect(getBellLastOpenedAt('user-1')).toBe('2026-12-16T11:00:00Z')
    expect(formatPushTitle('letter', 'Sunny')).toContain('💌')
    expect(formatPushTitle('big-hug', 'Sunny')).toContain('💞')
    expect(formatPushTitle('flower', 'Sunny', '🌹')).toContain('🌹')
    expect(formatPushTitle('flower', 'Sunny', '🌹')).toContain('picked a flower')
  })

  it('keeps public/sw.js free of silent remote dismiss pushes, supports renotify override, and uses postMessage navigation', () => {
    const sw = readFileSync('public/sw.js', 'utf8')
    expect(sw).not.toContain("parsed.action === 'dismiss'")
    expect(sw).toContain('parsed.renotify !== false')
    expect(sw).toContain("type: 'olc-navigate'")
    expect(sw).toContain('self.registration.showNotification')
  })

  it('closes only the matching notification before re-showing taken-back overrides and protects them from local dismiss races', async () => {
    const swSource = readFileSync('public/sw.js', 'utf8')
    const listeners = new Map<string, (ev: unknown) => void>()

    const makeNotif = (tag: string, takenBack = false) => ({
      tag,
      data: { tag, takenBack },
      close: vi.fn(),
    })

    let activeNotifications = [
      makeNotif('promise-p1', false),
      makeNotif('promise-p2', false),
      makeNotif('voice-v1', false),
    ]
    const showNotification = vi.fn(async () => undefined)
    const mockSelf = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        listeners.set(type, fn)
      },
      skipWaiting: vi.fn(),
      clients: {
        claim: vi.fn(),
        matchAll: vi.fn(async () => []),
      },
      registration: {
        scope: 'https://example.test/our-little-home/',
        getNotifications: vi.fn(async () => activeNotifications),
        showNotification,
      },
    }

    const runner = new Function('self', 'URL', 'setTimeout', swSource)
    runner(mockSelf, URL, (fn: () => void) => {
      fn()
      return 0
    })

    const pushHandler = listeners.get('push')
    expect(pushHandler).toBeTypeOf('function')

    let pending: Promise<unknown> | undefined
    pushHandler!({
      data: {
        json: () => ({
          title: 'Our Little Home',
          body: 'A little promise was taken back.',
          url: '/reach-out/little-promises',
          type: 'promises',
          tag: 'promise-p1',
          renotify: false,
          replace: true,
        }),
      },
      waitUntil: (p: Promise<unknown>) => {
        pending = p
      },
    })
    await pending

    // Only promise-p1 was closed; promise-p2 and voice-v1 were untouched
    expect(activeNotifications[0].close).toHaveBeenCalledTimes(1)
    expect(activeNotifications[1].close).not.toHaveBeenCalled()
    expect(activeNotifications[2].close).not.toHaveBeenCalled()
    expect(showNotification).toHaveBeenCalledWith(
      'Our Little Home',
      expect.objectContaining({
        body: 'A little promise was taken back.',
        tag: 'promise-p1',
        renotify: true,
        data: expect.objectContaining({ tag: 'promise-p1', takenBack: true }),
      }),
    )

    // Local dismiss message closes original notifications, but preserves an already-arrived taken-back override
    const orig = makeNotif('promise-p1', false)
    const takenBack = makeNotif('promise-p1', true)
    activeNotifications = [orig, takenBack]
    const messageHandler = listeners.get('message')
    expect(messageHandler).toBeTypeOf('function')
    let msgPending: Promise<unknown> | undefined
    messageHandler!({
      data: { action: 'dismiss', tag: 'promise-p1' },
      waitUntil: (p: Promise<unknown>) => {
        msgPending = p
      },
    })
    await msgPending
    expect(orig.close).toHaveBeenCalledTimes(1)
    expect(takenBack.close).not.toHaveBeenCalled()
  })

  it('returns Response.error() for uncached static assets when offline instead of undefined', async () => {
    const swSource = readFileSync('public/sw.js', 'utf8')
    const listeners = new Map<string, (ev: unknown) => void>()
    const mockSelf = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => listeners.set(type, fn),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(), matchAll: vi.fn(async () => []) },
      registration: { scope: 'https://example.test/our-little-home/' },
    }
    const mockCaches = {
      open: async () => ({
        match: async () => undefined,
        put: async () => undefined,
      }),
    }
    const mockFetch = vi.fn(async () => {
      throw new Error('offline')
    })
    const errResponse = { type: 'error', status: 0 }
    const mockResponse = { error: () => errResponse }

    const runner = new Function('self', 'URL', 'setTimeout', 'caches', 'fetch', 'Response', swSource)
    runner(mockSelf, URL, (fn: () => void) => { fn(); return 0 }, mockCaches, mockFetch, mockResponse)

    const fetchHandler = listeners.get('fetch')
    expect(fetchHandler).toBeTypeOf('function')
    let resolved: unknown
    fetchHandler!({
      request: { method: 'GET', mode: 'cors', url: 'https://example.test/our-little-home/assets/lazy.js' },
      respondWith: (p: Promise<unknown>) => { resolved = p },
    })
    expect(await resolved).toBe(errResponse)
  })

  it('C6: precaches manifest assets (excluding heic2any) and serves offline fallback when entry script is missing', async () => {
    const swSource = readFileSync('public/sw.js', 'utf8')
    const listeners = new Map<string, (ev: unknown) => void>()
    const store = new Map<string, unknown>()
    const added: string[] = []
    const mockSelf = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => listeners.set(type, fn),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(), matchAll: vi.fn(async () => []) },
      registration: { scope: 'https://example.test/our-little-home/' },
    }
    const mockCaches = {
      open: async () => ({
        addAll: async (urls: string[]) => {
          added.push(...urls)
          for (const u of urls) store.set(u, { text: async () => '<script type="module" src="./assets/index-abc.js"></script>', clone: () => ({ text: async () => '<script type="module" src="./assets/index-abc.js"></script>' }) })
        },
        put: async (k: string, v: unknown) => { store.set(k, v) },
        match: async (k: string) => store.get(k),
      }),
      keys: async () => ['olc-shell-v0.8.4', 'olc-shell-v0.8.5'],
      delete: vi.fn(async () => true),
    }
    const mockFetch = vi.fn(async (input: unknown) => {
      if (input === './precache-manifest.json') {
        return {
          ok: true,
          json: async () => ({
            version: '0.8.5',
            assets: ['./', './index.html', './assets/index-abc.js', './assets/heic2any-xyz.js'],
            entryScripts: ['./assets/index-abc.js'],
          }),
        }
      }
      throw new Error('offline')
    })
    class FakeResponse {
      body: string
      headers: Record<string, string>
      constructor(body: string, init: { headers?: Record<string, string> } = {}) {
        this.body = body
        this.headers = init.headers ?? {}
      }
      async text() { return this.body }
      static error() { return { type: 'error' } }
    }

    const runner = new Function('self', 'URL', 'setTimeout', 'caches', 'fetch', 'Response', swSource)
    runner(mockSelf, URL, (fn: () => void) => { fn(); return 0 }, mockCaches, mockFetch, FakeResponse)

    let installP: Promise<unknown> | undefined
    listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => { installP = p } })
    await installP
    expect(added).toContain('./assets/index-abc.js')
    expect(added.some((u) => /heic2any/i.test(u))).toBe(false)
    expect(mockSelf.skipWaiting).toHaveBeenCalledTimes(1)

    // With entry script cached, offline navigate serves cached index.html
    let navWithScript: Promise<unknown> | undefined
    listeners.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://example.test/our-little-home/' },
      respondWith: (p: Promise<unknown>) => { navWithScript = p },
    })
    expect(await navWithScript).toBe(store.get('./index.html'))

    // Without entry script cached, offline navigate serves cozy OFFLINE_HTML (never blank)
    store.delete('./assets/index-abc.js')
    let navMissing: Promise<FakeResponse> | undefined
    listeners.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: 'https://example.test/our-little-home/' },
      respondWith: (p: Promise<FakeResponse>) => { navMissing = p },
    })
    const fallback = await navMissing
    expect(await fallback!.text()).toContain("You're offline right now")
  })
})
