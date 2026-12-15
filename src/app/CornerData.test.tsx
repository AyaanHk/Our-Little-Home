import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { loadMock, channelState, removeChannelMock } = vi.hoisted(() => ({
  loadMock: vi.fn(),
  removeChannelMock: vi.fn(),
  channelState: {
    handlers: [] as Array<() => void>,
    statusCb: null as ((status: string) => void) | null,
  },
}))

vi.mock('./AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true },
  }),
}))

vi.mock('../lib/cornerData', () => ({
  loadCornerData: loadMock,
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    channel: () => {
      const ch = {
        on: (_event: string, _filter: unknown, cb: () => void) => {
          channelState.handlers.push(cb)
          return ch
        },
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

import { CornerDataProvider, useCornerData } from './CornerData'

describe('CornerDataProvider Realtime + polling fallback', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    loadMock.mockReset()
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

  it('debounces burst Realtime events into a single refresh and falls back to 30s polling if disconnected', async () => {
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
    expect(channelState.handlers.length).toBe(9)

    // Subscribe succeeds -> connected = true, 30s poll paused in favour of 5m safety sync
    await act(async () => {
      channelState.statusCb?.('SUBSCRIBED')
    })
    expect(container.textContent).toBe('true|0')

    await act(async () => {
      vi.advanceTimersByTime(35_000)
    })
    expect(loadMock).toHaveBeenCalledTimes(1)

    // Burst of 3 realtime events within 400ms -> debounced to 1 refresh + tick = 1
    await act(async () => {
      channelState.handlers[0]()
      channelState.handlers[1]()
      channelState.handlers[2]()
      vi.advanceTimersByTime(450)
    })
    expect(loadMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toBe('true|1')

    // Realtime disconnects -> falls back to 30s polling automatically
    await act(async () => {
      channelState.statusCb?.('CHANNEL_ERROR')
    })
    expect(container.textContent).toBe('false|1')

    await act(async () => {
      vi.advanceTimersByTime(30_000)
    })
    expect(loadMock).toHaveBeenCalledTimes(3)
  })
})
