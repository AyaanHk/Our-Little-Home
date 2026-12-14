import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ServerStreakSummary, WeeklyRecap } from '../../lib/showUp'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { cornerState } = vi.hoisted(() => ({
  cornerState: {
    day: '2026-12-13', // Sunday
    streakSummary: {
      current: 7,
      best: 14,
      graceUsedThisWeek: true,
      graceDays: ['2026-12-10'],
      totalBothDays: 22,
      activeCutoff: '2026-12-13',
      recentDays: [
        { day: '2026-12-10', kind: 'grace' },
        { day: '2026-12-13', kind: 'both' },
      ],
    } as ServerStreakSummary,
    weeklyRecap: {
      starsEarned: 85,
      daysShownUp: 6,
      topReaction: '💗',
    } as WeeklyRecap | null,
  },
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    status: 'ready',
    profile: {
      id: 'me',
      display_name: 'Sunny',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'a' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
    },
    other: null,
    settings: null,
    refresh: async () => undefined,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({
    data: {
      day: cornerState.day,
      streakSummary: cornerState.streakSummary,
      weeklyRecap: cornerState.weeklyRecap,
    },
    loading: false,
    failed: false,
    refresh: async () => undefined,
  }),
}))

import { StreaksGraceTab } from './StreaksGraceTab'

describe('StreaksGraceTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders unified server streak summary, warmer copy, milestone cards (3/7/14/30), and Sunday recap', async () => {
    await act(async () => {
      root.render(<StreaksGraceTab />)
    })

    expect(container.textContent).toContain('7 days')
    expect(container.textContent).toContain('14 days')
    expect(container.textContent).toContain('Days we showed up')
    expect(container.textContent).toContain('22')

    // Milestone cards: 3, 7, 14 reached (best is 14); 30 not yet reached
    expect(container.querySelector('[data-milestone="3"]')?.getAttribute('data-reached')).toBe('true')
    expect(container.querySelector('[data-milestone="7"]')?.getAttribute('data-reached')).toBe('true')
    expect(container.querySelector('[data-milestone="14"]')?.getAttribute('data-reached')).toBe('true')
    expect(container.querySelector('[data-milestone="30"]')?.getAttribute('data-reached')).toBe('false')

    // Tiny Sunday recap
    expect(container.textContent).toContain('tiny Sunday recap')
    expect(container.textContent).toContain('85 stars this week')
    expect(container.textContent).toContain('6 days shown up')
    expect(container.textContent).toContain('💗')
  })
})
