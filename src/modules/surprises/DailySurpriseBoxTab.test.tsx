import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock, refreshMock, toastShowMock, state } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  toastShowMock: vi.fn(),
  state: { rows: [] as Array<Record<string, unknown>> },
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock }),
  useRealtimeTables: () => undefined,
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: () => ({
      select: () => ({
        order: () => ({
          limit: async () => ({ data: state.rows, error: null }),
        }),
      }),
    }),
  },
}))

import { DailySurpriseBoxTab } from './DailySurpriseBoxTab'
import { todayIn } from '../../lib/time'

describe('DailySurpriseBoxTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    rpcMock.mockReset()
    refreshMock.mockClear()
    toastShowMock.mockClear()
    state.rows = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('unwraps today box via open_daily_surprise RPC, shows partner status, and keeps archive spoiler-free', async () => {
    const today = todayIn('UTC')
    state.rows = [
      {
        id: 'old-1',
        day: '2026-01-02',
        kind: 'compliment',
        content: { title: 'Old love note', body: 'You are my favorite.', emoji: '💗', opened_by: ['me'] },
      },
      {
        id: 'today-1',
        day: today,
        kind: 'compliment',
        content: { title: 'Secret today', body: 'HIDDEN UNTIL UNWRAPPED', emoji: '💗', opened_by: ['other'] },
      },
    ]

    rpcMock.mockImplementation(async (name: string) => {
      if (name === 'open_daily_surprise') {
        state.rows = [
          state.rows[0],
          {
            ...state.rows[1],
            content: { title: 'Secret today', body: 'UNWRAPPED SWEETNESS', emoji: '💗', opened_by: ['other', 'me'] },
          },
        ]
        return { data: state.rows[1], error: null }
      }
      return { data: null, error: null }
    })

    await act(async () => {
      root.render(<DailySurpriseBoxTab />)
    })

    expect(container.textContent).toContain('Tap to unwrap!')
    expect(container.textContent).not.toContain('HIDDEN UNTIL UNWRAPPED')
    expect(container.textContent).toContain('Moonie already unwrapped')
    expect(container.textContent).toContain('Old love note')

    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Tap to unwrap'))!
    await act(async () => {
      btn.click()
      vi.advanceTimersByTime(750)
    })

    expect(rpcMock).toHaveBeenCalledWith('open_daily_surprise', { p_day: today })
    expect(container.textContent).toContain('UNWRAPPED SWEETNESS')
    expect(container.textContent).toContain('Moonie opened theirs too 💞')
    expect(toastShowMock).toHaveBeenCalledWith({ message: "+5 ⭐ Today's surprise unwrapped! 🎁" })
  })
})
