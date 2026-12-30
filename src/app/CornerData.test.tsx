import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { loadMock, dismissLocalMock, refreshAuthMock, channelState, removeChannelMock, recentProfileWrite, rpcMock, toastShowMock } = vi.hoisted(() => ({
  loadMock: vi.fn(),
  dismissLocalMock: vi.fn(async () => undefined),
  refreshAuthMock: vi.fn(async () => undefined),
  removeChannelMock: vi.fn(),
  recentProfileWrite: { value: false },
  rpcMock: vi.fn(async () => ({ data: { badges: [] }, error: null })),
  toastShowMock: vi.fn(),
  channelState: {
    handlers: [] as Array<{ table: string; cb: (payload?: unknown) => void }>,
    statusCb: null as ((status: string) => void) | null,
  },
}))

vi.mock('./AuthProvider', () => ({
  wasRecentLocalProfileWrite: () => recentProfileWrite.value,
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true, notification_prefs: {} },
    refresh: refreshAuthMock,
  }),
}))

vi.mock('../lib/cornerData', () => ({
  loadCornerData: loadMock,
}))

vi.mock('../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/notifications')>()
  return {
    ...actual,
    dismissLocalNotification: dismissLocalMock,
  }
})

vi.mock('./Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    channel: () => {
      const ch = {
        on: (event: string, filter: { table?: string }, cb: (payload?: unknown) => void) => {
          if (event === 'postgres_changes') {
            channelState.handlers.push({ table: filter?.table ?? '', cb })
          }
          return ch
        },
        presenceState: () => ({}),
        track: async () => 'ok',
        subscribe: (cb: (status: string) => void) => {
          channelState.statusCb = cb
          return ch
        },
      }
      return ch
    },
    removeChannel: removeChannelMock,
  },
}))

import { CornerDataProvider, useCornerData, useRealtimeTables } from './CornerData'

describe('CornerDataProvider Realtime + polling fallback', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    loadMock.mockReset()
    dismissLocalMock.mockClear()
    refreshAuthMock.mockClear()
    rpcMock.mockClear()
    toastShowMock.mockClear()
    recentProfileWrite.value = false
    loadMock.mockResolvedValue({
      day: '2026-12-16',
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
      feelingsUnseen: 0,
      recentFeelings: [],
      lettersWaiting: 0,
      capsulesWaiting: 0,
      recentNotes: 0,
      events: [],
      upcomingLetters: [],
      upcomingCapsules: [],
    })
    removeChannelMock.mockClear()
    channelState.handlers = []
    channelState.statusCb = null
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('subscribes to all 31 tables, debounces burst events, dismisses local notifications on delete, and polls when disconnected', async () => {
    function Probe() {
      const { realtimeConnected, realtimeTick } = useCornerData()
      return <div data-testid="probe">{`${realtimeConnected}|${realtimeTick}`}</div>
    }

    await act(async () => {
      root.render(
        <CornerDataProvider>
          <Probe />
        </CornerDataProvider>,
      )
    })

    expect(loadMock).toHaveBeenCalledTimes(1)
    expect(channelState.handlers.length).toBeGreaterThanOrEqual(33)
    expect(channelState.handlers.some((h) => h.table === 'custom_feelings')).toBe(true)
    expect(channelState.handlers.some((h) => h.table === 'daily_surprises')).toBe(true)
    expect(channelState.handlers.some((h) => h.table === 'badges_earned')).toBe(true)
    expect(channelState.handlers.some((h) => h.table === 'module_seen')).toBe(true)
    expect(channelState.handlers.some((h) => h.table === 'playlist_items')).toBe(true)

    // Subscribe succeeds -> connected = true, safety poll is 60s
    await act(async () => {
      channelState.statusCb?.('SUBSCRIBED')
    })
    expect(container.textContent).toBe('true|0')

    await act(async () => {
      vi.advanceTimersByTime(15_000)
    })
    expect(loadMock).toHaveBeenCalledTimes(1)

    // Burst of 3 realtime events within 400ms -> debounced to 1 refresh + tick = 1
    // Deleting a note also dismisses its local notification immediately when keepDeletedNotifications is false
    const notesHandler = channelState.handlers.find((h) => h.table === 'notes')!
    const capsulesHandler = channelState.handlers.find((h) => h.table === 'capsules')!
    const timelineHandler = channelState.handlers.find((h) => h.table === 'timeline_events')!
    const corkboardHandler = channelState.handlers.find((h) => h.table === 'corkboard_items')!
    const goalsHandler = channelState.handlers.find((h) => h.table === 'goals')!
    const bucketHandler = channelState.handlers.find((h) => h.table === 'bucket_places')!
    const adventureHandler = channelState.handlers.find((h) => h.table === 'adventure_ideas')!
    const wishlistHandler = channelState.handlers.find((h) => h.table === 'wishlist_items')!
    await act(async () => {
      channelState.handlers[0].cb()
      notesHandler.cb({ eventType: 'DELETE', old: { id: 'n-42' } })
      capsulesHandler.cb({ eventType: 'DELETE', old: { id: 'c-7' } })
      timelineHandler.cb({ eventType: 'UPDATE', new: { id: 'tl-9', deleted_at: '2026-12-16T10:00:00Z' } })
      corkboardHandler.cb({ eventType: 'UPDATE', new: { id: 'cb-3', deleted_at: '2026-12-16T10:00:00Z' } })
      goalsHandler.cb({ eventType: 'DELETE', old: { id: 'g-2' } })
      bucketHandler.cb({ eventType: 'DELETE', old: { id: 'b-4' } })
      adventureHandler.cb({ eventType: 'DELETE', old: { id: 'a-6' } })
      wishlistHandler.cb({ eventType: 'DELETE', old: { id: 'w-8' } })
      channelState.handlers[2].cb()
      vi.advanceTimersByTime(450)
    })
    expect(dismissLocalMock).toHaveBeenCalledWith('note-n-42')
    expect(dismissLocalMock).toHaveBeenCalledWith('capsule-c-7')
    expect(dismissLocalMock).toHaveBeenCalledWith('timeline-tl-9')
    expect(dismissLocalMock).toHaveBeenCalledWith('corkboard-cb-3')
    expect(dismissLocalMock).toHaveBeenCalledWith('goal-g-2')
    expect(dismissLocalMock).toHaveBeenCalledWith('bucket-b-4')
    expect(dismissLocalMock).toHaveBeenCalledWith('adventure-a-6')
    expect(dismissLocalMock).toHaveBeenCalledWith('wishlist-w-8')
    expect(loadMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toBe('true|1')

    // Window focus triggers a live refresh
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      vi.advanceTimersByTime(450)
    })
    expect(loadMock).toHaveBeenCalledTimes(3)
    expect(container.textContent).toBe('true|2')

    // Realtime disconnects -> falls back to 25s polling automatically
    await act(async () => {
      channelState.statusCb?.('CHANNEL_ERROR')
    })
    expect(container.textContent).toBe('false|2')

    await act(async () => {
      vi.advanceTimersByTime(25_000)
    })
    expect(loadMock).toHaveBeenCalledTimes(4)
  })

  it('debounces profiles realtime events into auth refresh and suppresses self-echoes', async () => {
    function Probe() {
      const { realtimeTick } = useCornerData()
      return <div data-testid="probe">{realtimeTick}</div>
    }

    await act(async () => {
      root.render(
        <CornerDataProvider>
          <Probe />
        </CornerDataProvider>,
      )
    })

    expect(loadMock).toHaveBeenCalledTimes(1)
    expect(refreshAuthMock).toHaveBeenCalledTimes(0)

    const profilesHandler = channelState.handlers.find((h) => h.table === 'profiles')!
    await act(async () => {
      profilesHandler.cb({ eventType: 'UPDATE', new: { id: 'me' } })
      profilesHandler.cb({ eventType: 'UPDATE', new: { id: 'me' } })
      profilesHandler.cb({ eventType: 'UPDATE', new: { id: 'other' } })
      vi.advanceTimersByTime(450)
    })

    expect(refreshAuthMock).toHaveBeenCalledTimes(1)
    expect(loadMock).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe('0')

    // S7: recent local profile write suppresses self-echo
    recentProfileWrite.value = true
    await act(async () => {
      profilesHandler.cb({ eventType: 'UPDATE', new: { id: 'me' } })
      vi.advanceTimersByTime(450)
    })
    expect(refreshAuthMock).toHaveBeenCalledTimes(1)
  })

  it('coalesces simultaneous visibilitychange and focus wake events into a single refresh', async () => {
    function Probe() {
      const { realtimeTick } = useCornerData()
      return <div data-testid="probe">{realtimeTick}</div>
    }

    await act(async () => {
      root.render(
        <CornerDataProvider>
          <Probe />
        </CornerDataProvider>,
      )
    })

    expect(loadMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
      vi.advanceTimersByTime(450)
    })

    expect(loadMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toBe('1')
  })

  it('reloads only targeted tables via useRealtimeTables and fires exact due-time timer for upcomingLetters (S1 + S6)', async () => {
    const moodReload = vi.fn()
    const letterReload = vi.fn()
    const deliverAt = new Date(Date.now() + 5000).toISOString()

    loadMock.mockResolvedValue({
      day: '2026-12-16',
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
      feelingsUnseen: 0,
      recentFeelings: [],
      lettersWaiting: 0,
      capsulesWaiting: 0,
      recentNotes: 0,
      events: [],
      upcomingLetters: [{ id: 'l-soon', from_id: 'other', deliver_at: deliverAt }],
      upcomingCapsules: [],
    })

    function TargetedProbe() {
      useRealtimeTables(['moods'], moodReload)
      useRealtimeTables(['letters'], letterReload)
      return null
    }

    await act(async () => {
      root.render(
        <CornerDataProvider>
          <TargetedProbe />
        </CornerDataProvider>,
      )
    })

    const moodsHandler = channelState.handlers.find((h) => h.table === 'moods')!
    await act(async () => {
      moodsHandler.cb({ eventType: 'UPDATE' })
      vi.advanceTimersByTime(450)
    })
    expect(moodReload).toHaveBeenCalledTimes(1)
    expect(letterReload).toHaveBeenCalledTimes(0)

    // Advance past deliverAt + 1s -> S1 timer triggers letters reload + refresh
    await act(async () => {
      vi.advanceTimersByTime(6000)
    })
    expect(letterReload).toHaveBeenCalledTimes(1)
    expect(loadMock.mock.calls.length).toBeGreaterThanOrEqual(3)
  })
})
