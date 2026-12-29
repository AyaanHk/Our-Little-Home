import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { classifyAuthLoad, isNotMemberError } from './authStatus'
import { buildFeed } from './feed'
import { mergePaginatedById } from './notes'
import { useLoad } from './useLoad'
import { APP_VERSION } from './version'
import { ToastProvider, useToast } from '../app/Toast'

// Let React know we are in an act() test environment.
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fromMock, rpcMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  isConfigured: true,
  supabase: {
    from: fromMock,
    rpc: rpcMock,
  },
}))

import { loadCornerData } from './cornerData'

function makeQuery(result: { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    neq: () => q,
    is: () => q,
    lte: () => q,
    gte: () => q,
    order: () => q,
    limit: () => q,
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  }
  return q
}

describe('classifyAuthLoad', () => {
  it('returns ready when queries succeed and profile exists', () => {
    expect(classifyAuthLoad({ claimedError: null, profilesError: null, hasProfile: true })).toBe('ready')
  })

  it('returns no-access when queries succeed cleanly without a matching profile', () => {
    expect(classifyAuthLoad({ claimedError: null, profilesError: null, hasProfile: false })).toBe('no-access')
  })

  it('returns no-access for explicit not-a-member or permission errors', () => {
    expect(isNotMemberError({ code: 'P0001', message: 'not a member' })).toBe(true)
    expect(
      classifyAuthLoad({
        claimedError: { code: 'P0001', message: 'not a member' },
        profilesError: null,
        hasProfile: false,
      }),
    ).toBe('no-access')
    expect(
      classifyAuthLoad({
        claimedError: null,
        profilesError: { code: '42501', message: 'permission denied' },
        hasProfile: false,
      }),
    ).toBe('no-access')
  })

  it('returns connection-error for offline or network fetch failures', () => {
    expect(
      classifyAuthLoad({
        claimedError: { message: 'TypeError: Failed to fetch' },
        profilesError: { message: 'TypeError: Failed to fetch' },
        hasProfile: false,
      }),
    ).toBe('connection-error')
    expect(
      classifyAuthLoad({
        claimedError: { message: '503 Service Unavailable' },
        profilesError: null,
        hasProfile: false,
      }),
    ).toBe('connection-error')
  })
})

describe('loadCornerData question caching and care-package split', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('reuses todays_question return value, skips it when cached for the same day, and splits care packages', async () => {
    const queriedTables: string[] = []
    rpcMock.mockImplementation((name: string) => {
      if (name === 'todays_question') {
        return Promise.resolve({ data: [{ question_id: 'q-today', question_text: 'Hi?', category: 'gentle' }], error: null })
      }
      if (name === 'star_total') {
        return Promise.resolve({ data: 145, error: null })
      }
      if (name === 'show_up_streak_summary') {
        return Promise.resolve({
          data: {
            current: 3,
            best: 5,
            graceUsedThisWeek: false,
            graceDays: [],
            totalBothDays: 8,
            activeCutoff: '2026-12-10',
            recentDays: [],
          },
          error: null,
        })
      }
      return Promise.resolve({ data: [], error: null })
    })
    fromMock.mockImplementation((table: string) => {
      queriedTables.push(table)
      if (table === 'question_answers') {
        return makeQuery({ data: [{ author_id: 'me' }], error: null })
      }
      if (table === 'feelings') {
        return makeQuery({
          data: [
            { id: 'f1', type: 'care-package', from_id: 'other', item: 'tea', note: null, created_at: '2026-12-10T09:00:00Z', seen_at: null },
            { id: 'f2', type: 'hug', from_id: 'other', item: null, note: null, created_at: '2026-12-10T09:05:00Z', seen_at: null },
          ],
          error: null,
        })
      }
      return makeQuery({ data: [], error: null })
    })

    const first = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:00:00Z'))
    expect(first.hasQuestionToday).toBe(true)
    expect(first.todayQuestionId).toBe('q-today')
    expect(first.answers).toEqual([{ author_id: 'me' }])
    expect(first.carePackagesUnseen).toBe(1)
    expect(first.feelingsUnseen).toBe(1)
    expect(queriedTables).not.toContain('daily_question_assignments')
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(1)

    // Second load on the same day with cachedQuestion skips todays_question RPC
    const second = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:05:00Z'), {
      day: first.day,
      questionId: first.todayQuestionId!,
    })
    expect(second.todayQuestionId).toBe('q-today')
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(1)

    // Next calendar day invokes todays_question again
    await loadCornerData('me', 'UTC', new Date('2026-12-11T01:00:00Z'), {
      day: first.day,
      questionId: first.todayQuestionId!,
    })
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(2)
  })
})

describe('loadCornerData single-RPC snapshot fast path', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('loads all corner data in 1 RPC call with 0 table queries, forwards cached question ID, and builds Sunday recap', async () => {
    const baseSnapshot = {
      moods: [{ author_id: 'me', orb_color: 'peach', orb_shape: 'cloud', note: 'cozy', weather: 'sunny', battery: 80, battery_note: null }],
      todaySelfies: [{ id: 's1', author_id: 'me', day: '2026-12-10', status: 'confirmed', reaction: '💗', comment: null, storage_path: null, pose_prompt: null, confirmed_by: 'other', confirmed_at: null, created_at: '2026-12-10T08:00:00Z', image_expires_at: '2026-12-11T08:00:00Z', image_deleted_at: null }],
      todayQuestionId: 'q-today',
      answers: [{ author_id: 'me' }],
      pet: { id: 'p1', name: 'Biscuit', species: 'puppy', fullness: 80, happiness: 90, sleepiness: 10, level: 2, xp: 40, last_fed_at: null, last_pet_at: null, last_played_at: null, accessories: ['ribbon_collar'] },
      totalStars: 145,
      roomUnlocks: [{ id: 'u1', item_key: 'cozy_rug', unlocked_at: '2026-12-01T00:00:00Z' }],
      streakSummary: {
        current: 4,
        best: 7,
        graceUsedThisWeek: false,
        graceDays: [],
        totalBothDays: 10,
        activeCutoff: '2026-12-10',
        recentDays: [{ day: '2026-12-10', kind: 'both' }],
      },
      weekSelfies: null,
      weekStars: null,
      surprise: { content: { text: 'hello' } },
      unseenFeelings: [
        { id: 'f1', type: 'care-package' },
        { id: 'f2', type: 'hug' },
      ],
      recentFeelings: [
        { id: 'f2', from_id: 'other', type: 'hug', item: null, note: 'hi', created_at: '2026-12-10T09:05:00Z', seen_at: null },
        { id: 'f1', from_id: 'other', type: 'care-package', item: 'tea', note: null, created_at: '2026-12-10T09:00:00Z', seen_at: null },
      ],
      letters: [{ id: 'l1', from_id: 'other', deliver_at: '2026-12-10T07:00:00Z' }],
      promises: [
        { id: 'pr1', from_id: 'other', title: 'Movie night', created_at: '2026-12-10T06:00:00Z', expires_at: '2026-12-20T00:00:00Z' },
        { id: 'pr2', from_id: 'other', title: 'Expired', created_at: '2026-12-01T06:00:00Z', expires_at: '2026-12-05T00:00:00Z' },
      ],
      voiceNotes: [{ id: 'v1', from_id: 'other', duration_s: 12, caption: 'hi', created_at: '2026-12-10T09:30:00Z' }],
      capsules: [
        { id: 'c1', author_id: 'other', title: 'Winter note', to: 'both', unlock_at: '2026-12-10T01:00:00Z', opened_at: null },
        { id: 'c2', author_id: 'me', title: 'Self note', to: 'self', unlock_at: '2026-12-10T01:00:00Z', opened_at: null },
      ],
      recentNotes: 3,
      events: [{ id: 'e1', type: 'feeling', actor_id: 'other', payload: { type: 'hug' }, created_at: '2026-12-10T09:05:00Z' }],
      upcomingLetters: [{ id: 'ul1', from_id: 'other', deliver_at: '2026-12-15T00:00:00Z' }],
      upcomingCapsules: [{ id: 'uc1', author_id: 'other', unlock_at: '2027-01-01T00:00:00Z' }],
      onThisDayCount: 2,
      quizWaiting: 3,
      thisOrThatWaiting: 2,
      activeGoals: 4,
      bucketDreaming: 6,
      revealedWishlistForMe: 1,
      badgesCount: 3,
      unlockablesCount: 5,
      dailySurpriseOpenedByMe: true,
    }

    rpcMock.mockResolvedValueOnce({ data: baseSnapshot, error: null })
    const weekday = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:00:00Z'))

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(fromMock).toHaveBeenCalledTimes(0)
    expect(rpcMock).toHaveBeenCalledWith(
      'get_corner_snapshot',
      expect.objectContaining({
        p_day: '2026-12-10',
        p_question_id: null,
        p_week_start: null,
        p_star_since: null,
      }),
    )
    expect(weekday.totalStars).toBe(145)
    expect(weekday.pet?.name).toBe('Biscuit')
    expect(weekday.unlockedItems).toEqual(['cozy_rug'])
    expect(weekday.streakSummary?.current).toBe(4)
    expect(weekday.carePackagesUnseen).toBe(1)
    expect(weekday.feelingsUnseen).toBe(1)
    expect(weekday.latestUnseenFeeling?.id).toBe('f2')
    expect(weekday.unredeemedPromisesForMe).toBe(1)
    expect(weekday.activePromisesForMe?.map((p) => p.id)).toEqual(['pr1'])
    expect(weekday.lettersWaiting).toBe(1)
    expect(weekday.capsulesWaiting).toBe(2)
    expect(weekday.unlockedCapsulesWaiting).toEqual([
      { id: 'c1', author_id: 'other', title: 'Winter note', to: 'both', unlock_at: '2026-12-10T01:00:00Z' },
      { id: 'c2', author_id: 'me', title: 'Self note', to: 'self', unlock_at: '2026-12-10T01:00:00Z' },
    ])
    expect(weekday.onThisDayCount).toBe(2)
    expect(weekday.quizWaiting).toBe(3)
    expect(weekday.thisOrThatWaiting).toBe(2)
    expect(weekday.activeGoals).toBe(4)
    expect(weekday.bucketDreaming).toBe(6)
    expect(weekday.revealedWishlistForMe).toBe(1)
    expect(weekday.badgesCount).toBe(3)
    expect(weekday.unlockablesCount).toBe(5)
    expect(weekday.dailySurpriseOpenedByMe).toBe(true)
    expect(weekday.recentNotes).toBe(3)
    expect(weekday.weeklyRecap).toBeNull()

    // Cached question ID forwarded on same day
    rpcMock.mockResolvedValueOnce({ data: baseSnapshot, error: null })
    await loadCornerData('me', 'UTC', new Date('2026-12-10T11:00:00Z'), { day: '2026-12-10', questionId: 'q-today' })
    expect(rpcMock).toHaveBeenLastCalledWith(
      'get_corner_snapshot',
      expect.objectContaining({ p_day: '2026-12-10', p_question_id: 'q-today' }),
    )

    // Sunday (2026-12-13) forwards week bounds and builds weeklyRecap in the same single RPC
    rpcMock.mockResolvedValueOnce({
      data: {
        ...baseSnapshot,
        weekSelfies: [
          { author_id: 'me', day: '2026-12-13', status: 'confirmed', reaction: '💗' },
          { author_id: 'other', day: '2026-12-13', status: 'confirmed', reaction: '✨' },
        ],
        weekStars: [{ amount: 25 }, { amount: 15 }],
      },
      error: null,
    })
    const sunday = await loadCornerData('me', 'UTC', new Date('2026-12-13T10:00:00Z'), { day: '2026-12-10', questionId: 'q-today' })
    expect(fromMock).toHaveBeenCalledTimes(0)
    expect(rpcMock).toHaveBeenLastCalledWith(
      'get_corner_snapshot',
      expect.objectContaining({
        p_day: '2026-12-13',
        p_question_id: null,
        p_week_start: '2026-12-07',
        p_star_since: expect.any(String),
      }),
    )
    expect(sunday.weeklyRecap?.starsEarned).toBe(40)
    expect(sunday.weeklyRecap?.daysShownUp).toBe(1)
  })

  it('falls back seamlessly to legacy queries when get_corner_snapshot is not deployed yet (PGRST202)', async () => {
    rpcMock.mockImplementation((name: string) => {
      if (name === 'get_corner_snapshot') {
        return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_corner_snapshot' } })
      }
      if (name === 'star_total') return Promise.resolve({ data: 50, error: null })
      return Promise.resolve({ data: [], error: null })
    })
    fromMock.mockImplementation((table: string) => {
      if (table === 'timeline_events') {
        return makeQuery({ data: [{ event_date: '2025-12-10' }], error: null })
      }
      if (table === 'capsules') {
        return makeQuery({
          data: [{ id: 'c-leg', author_id: 'other', title: 'Legacy cap', to: 'both', unlock_at: '2026-12-10T01:00:00Z', opened_at: null }],
          error: null,
        })
      }
      if (table === 'goals') {
        return makeQuery({ data: [{ id: 'g1', completed_at: null }, { id: 'g2', completed_at: '2026-12-08T00:00:00Z' }], error: null })
      }
      if (table === 'bucket_places') {
        return makeQuery({ data: [{ id: 'b1', status: 'dreaming' }, { id: 'b2', status: 'visited' }], error: null })
      }
      if (table === 'wishlist_items') {
        return makeQuery({
          data: [
            { id: 'w1', owner_id: 'other', revealed: true, got_it: false },
            { id: 'w2', owner_id: 'other', revealed: true, got_it: true },
            { id: 'w3', owner_id: 'me', revealed: true, got_it: false },
          ],
          error: null,
        })
      }
      if (table === 'badges_earned') {
        return makeQuery({ data: [{ id: 'b1' }, { id: 'b2' }], error: null })
      }
      if (table === 'room_unlocks') {
        return makeQuery({ data: [{ id: 'u1', item_key: 'cozy_rug', unlocked_at: '2026-12-10T00:00:00Z' }], error: null })
      }
      if (table === 'daily_surprises') {
        return makeQuery({ data: [{ content: { opened_by: ['me'] } }], error: null })
      }
      return makeQuery({ data: [], error: null })
    })

    const res = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:00:00Z'))
    expect(res.totalStars).toBe(50)
    expect(res.usedLegacyFallback).toBe(true)
    expect(res.onThisDayCount).toBe(1)
    expect(res.quizWaiting).toBe(0)
    expect(res.thisOrThatWaiting).toBe(0)
    expect(res.activeGoals).toBe(1)
    expect(res.bucketDreaming).toBe(1)
    expect(res.revealedWishlistForMe).toBe(1)
    expect(res.badgesCount).toBe(2)
    expect(res.unlockablesCount).toBe(1)
    expect(res.dailySurpriseOpenedByMe).toBe(true)
    expect(res.capsulesWaiting).toBe(1)
    expect(res.unlockedCapsulesWaiting?.[0]?.title).toBe('Legacy cap')
    expect(fromMock).toHaveBeenCalled()
  })

  it('keeps loadCornerDataLegacy in lockstep with get_corner_snapshot filters, fields, and Sunday feelingsCount', async () => {
    const queryCalls: Array<{ table: string; method: string; args: unknown[] }> = []
    const trackingQuery = (table: string, result: { data: unknown; error: unknown }) => {
      const q: Record<string, unknown> = {
        select: (...args: unknown[]) => { queryCalls.push({ table, method: 'select', args }); return q },
        eq: (...args: unknown[]) => { queryCalls.push({ table, method: 'eq', args }); return q },
        neq: (...args: unknown[]) => { queryCalls.push({ table, method: 'neq', args }); return q },
        is: (...args: unknown[]) => { queryCalls.push({ table, method: 'is', args }); return q },
        lte: (...args: unknown[]) => { queryCalls.push({ table, method: 'lte', args }); return q },
        gte: (...args: unknown[]) => { queryCalls.push({ table, method: 'gte', args }); return q },
        order: (...args: unknown[]) => { queryCalls.push({ table, method: 'order', args }); return q },
        limit: (...args: unknown[]) => { queryCalls.push({ table, method: 'limit', args }); return q },
        then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
          Promise.resolve(result).then(onFulfilled, onRejected),
      }
      return q
    }

    rpcMock.mockImplementation((name: string) => {
      if (name === 'get_corner_snapshot') {
        return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'missing rpc' } })
      }
      if (name === 'star_total') return Promise.resolve({ data: 20, error: null })
      return Promise.resolve({ data: [], error: null })
    })
    fromMock.mockImplementation((table: string) => {
      if (table === 'letters') {
        return trackingQuery(table, {
          data: [{ id: 'l-leg', from_id: 'other', deliver_at: '2026-12-13T07:00:00Z', open_together: true }],
          error: null,
        })
      }
      if (table === 'voice_notes') {
        return trackingQuery(table, {
          data: [{ id: 'v-leg', from_id: 'other', duration_s: 9, caption: 'hi', created_at: '2026-12-13T08:00:00Z', listened_at: '2026-12-13T09:00:00Z', play_count: 2 }],
          error: null,
        })
      }
      if (table === 'capsules') {
        return trackingQuery(table, {
          data: [
            { id: 'c-opened-a', author_id: 'other', title: 'Already opened by A', to: 'both', unlock_at: '2026-12-12T00:00:00Z', opened_at: null, opened_a_at: '2026-12-12T01:00:00Z', opened_b_at: null },
            { id: 'c-waiting-a', author_id: 'other', title: 'Still waiting for A', to: 'both', unlock_at: '2026-12-12T00:00:00Z', opened_at: null, opened_a_at: null, opened_b_at: '2026-12-12T01:00:00Z' },
          ],
          error: null,
        })
      }
      if (table === 'feelings') {
        return trackingQuery(table, {
          data: [{ id: 'f-1' }, { id: 'f-2' }],
          error: null,
        })
      }
      return trackingQuery(table, { data: [], error: null })
    })

    // Sunday 2026-12-13 with role 'a'
    const res = await loadCornerData('me', 'UTC', new Date('2026-12-13T10:00:00Z'), null, 'a')
    expect(res.usedLegacyFallback).toBe(true)
    expect(queryCalls).toContainEqual({ table: 'events_feed', method: 'neq', args: ['type', 'capsule_sealed'] })
    expect(res.deliveredLettersWaiting?.[0]?.open_together).toBe(true)
    expect(res.recentVoiceNotes?.[0]).toMatchObject({ listened_at: '2026-12-13T09:00:00Z', play_count: 2 })
    expect(res.unlockedCapsulesWaiting?.map((c) => c.id)).toEqual(['c-waiting-a'])
    expect(res.weeklyRecap?.feelingsCount).toBe(2)
    expect(queryCalls).toContainEqual({ table: 'feelings', method: 'neq', args: ['type', 'care-package'] })
  })

  it('throws on transient network errors instead of firing 18 fallback queries', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })

    await expect(loadCornerData('me', 'UTC', new Date('2026-12-10T10:00:00Z'))).rejects.toEqual({
      message: 'TypeError: Failed to fetch',
    })
    expect(fromMock).toHaveBeenCalledTimes(0)
  })
})

describe('useLoad visibility pause and non-destructive refresh failure', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('keeps loaded data on failed poll and pauses polling while hidden', async () => {
    let calls = 0
    const fetcher = vi.fn(async () => {
      calls += 1
      if (calls === 2) throw new Error('network blip')
      return `value-${calls}`
    })

    function Probe() {
      const state = useLoad(fetcher, 'k1', 1000)
      return (
        <div data-testid="probe">
          {state.data ?? 'none'}|{state.failed ? 'failed' : 'ok'}
        </div>
      )
    }

    await act(async () => {
      root.render(<Probe />)
    })
    expect(container.textContent).toBe('value-1|ok')

    // Next poll fails: loaded data stays visible and failed flag is set
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(container.textContent).toBe('value-1|failed')
    expect(fetcher).toHaveBeenCalledTimes(2)

    // Hide the tab: polling must stop
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(5000)
    })
    expect(fetcher).toHaveBeenCalledTimes(2)

    // Show the tab: refreshes immediately and resumes polling
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(container.textContent).toBe('value-3|ok')
  })
})

describe('ToastProvider actionable toast protection', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('does not clobber an active Undo toast when a status toast arrives, and supports multiple Undo toasts', async () => {
    const undoA = vi.fn()
    const undoB = vi.fn()
    let api!: ReturnType<typeof useToast>

    function Harness() {
      api = useToast()
      return null
    }

    await act(async () => {
      root.render(
        <ToastProvider>
          <Harness />
        </ToastProvider>,
      )
    })

    await act(async () => {
      api.show({ message: 'Note A deleted', actionLabel: 'Undo', onAction: undoA, durationMs: 10_000 })
      api.show({ message: 'Saved ☁️', durationMs: 4000 })
      api.show({ message: 'Note B deleted', actionLabel: 'Undo', onAction: undoB, durationMs: 10_000 })
    })

    expect(container.textContent).toContain('Note A deleted')
    expect(container.textContent).toContain('Note B deleted')
    expect(container.textContent).toContain('Saved ☁️')

    const buttons = container.querySelectorAll('button')
    expect(buttons).toHaveLength(2)

    await act(async () => {
      buttons[0].click()
    })
    expect(undoA).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toContain('Note A deleted')
    expect(container.textContent).toContain('Note B deleted')
  })
})

describe('version sync, pagination merge, and feed deduplication', () => {
  it('keeps APP_VERSION synced across version.ts, package.json, package-lock.json, README.md, and public/sw.js', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
      version: string
      packages?: { ''?: { version?: string } }
    }
    const readme = readFileSync('README.md', 'utf8')
    const sw = readFileSync('public/sw.js', 'utf8')

    expect(APP_VERSION).toBe(pkg.version)
    expect(lock.version).toBe(APP_VERSION)
    expect(lock.packages?.['']?.version).toBe(APP_VERSION)
    expect(readme).toContain(`version ${APP_VERSION}`)
    expect(sw).toContain(`sw-version: ${APP_VERSION}`)
  })

  it('merges latest and older pages without duplicates (latest wins, newest first)', () => {
    const latest = [
      { id: 'n3', created_at: '2026-12-10T12:00:00Z', body: 'newest' },
      { id: 'n2', created_at: '2026-12-09T12:00:00Z', body: 'updated' },
    ]
    const older = [
      { id: 'n2', created_at: '2026-12-09T12:00:00Z', body: 'stale' },
      { id: 'n1', created_at: '2026-12-08T12:00:00Z', body: 'oldest' },
    ]
    expect(mergePaginatedById(latest, older)).toEqual([
      { id: 'n3', created_at: '2026-12-10T12:00:00Z', body: 'newest' },
      { id: 'n2', created_at: '2026-12-09T12:00:00Z', body: 'updated' },
      { id: 'n1', created_at: '2026-12-08T12:00:00Z', body: 'oldest' },
    ])
  })

  it('deduplicates overlapping feeling events against recentFeelings within 60 seconds', () => {
    const now = new Date('2026-12-10T10:01:00Z')
    const feed = buildFeed(
      {
        day: '2026-12-10',
        moods: [],
        selfies: [],
        hasQuestionToday: false,
        todayQuestionId: null,
        answers: [],
        pet: null,
        totalStars: 0,
        unlockedItems: [],
        surprise: null,
        carePackagesUnseen: 0,
        feelingsUnseen: 1,
        recentFeelings: [
          {
            id: 'f1',
            from_id: 'other',
            type: 'hug',
            item: null,
            note: null,
            created_at: '2026-12-10T10:00:05Z',
            seen_at: null,
          },
        ],
        lettersWaiting: 0,
        capsulesWaiting: 0,
        recentNotes: 0,
        events: [
          {
            id: 'e1',
            type: 'feeling',
            actor_id: 'other',
            payload: { type: 'hug' },
            created_at: '2026-12-10T10:00:00Z',
          },
          {
            id: 'e2',
            type: 'feeling',
            actor_id: 'other',
            payload: { type: 'good-luck' },
            created_at: '2026-12-10T10:00:10Z',
          },
        ],
        upcomingLetters: [],
        upcomingCapsules: [],
      },
      { me: 'Sunny', other: 'Moonie' },
      'me',
      'UTC',
      now,
    )
    expect(feed.map((i) => i.text)).toEqual([
      'Moonie sent you good luck',
      'Moonie sent you a hug',
    ])
  })
})
