import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ data: { pet: { name: 'Biscuit', xp: 600 } } }),
  useRealtimeTables: () => undefined,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: rpcMock },
}))

import { StarsTab } from './StarsTab'

describe('StarsTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    rpcMock.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders server-side star breakdown, pet XP level, milestone ladder, and zero shop/spend buttons', async () => {
    rpcMock.mockResolvedValue({
      data: {
        total: 120,
        myTotal: 70,
        otherTotal: 50,
        todayEarned: 15,
        myTodayEarned: 10,
        byReason: [
          { reason: 'selfie_confirmed', total: 60, count: 4 },
          { reason: 'daily_surprise', total: 10, count: 2 },
        ],
        recent: [
          { id: 'r1', user_id: 'me', amount: 5, reason: 'daily_surprise', created_at: '2026-12-28T01:00:00Z' },
        ],
      },
      error: null,
    })

    await act(async () => {
      root.render(<StarsTab />)
    })

    expect(rpcMock).toHaveBeenCalledWith('get_star_breakdown')
    expect(container.textContent).toContain('120')
    expect(container.textContent).toContain('Pet Level 3')
    expect(container.textContent).toContain('100 / 250 XP to Level 4')
    expect(container.textContent).toContain('Star Milestone Ladder')
    expect(container.textContent).toContain('Show Up')
    expect(container.textContent).toContain('Daily Surprise Box')
    expect(container.textContent).not.toMatch(/buy|purchase|shop|spend/i)
  })
})
