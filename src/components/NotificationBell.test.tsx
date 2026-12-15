import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import type { CornerData } from '../lib/cornerData'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { updateMock, refreshMock, showMock, cornerState } = vi.hoisted(() => ({
  updateMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  showMock: vi.fn(),
  cornerState: { data: null as CornerData | null },
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: 'Moonbeam', timezone: 'UTC', avatar: null, role: 'b', first_login_at: null, names_chosen: true },
  }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({
    data: cornerState.data,
    loading: false,
    failed: false,
    realtimeConnected: true,
    realtimeTick: 0,
    refresh: refreshMock,
  }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: showMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (patch: unknown) => {
        updateMock(patch)
        return {
          eq: () => ({
            is: () => Promise.resolve({ error: null }),
          }),
        }
      },
    }),
  },
}))

import { NotificationBell } from './NotificationBell'

describe('NotificationBell', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    updateMock.mockReset()
    refreshMock.mockClear()
    showMock.mockClear()
    cornerState.data = null
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows unread badge count, opens the notification sheet, and marks feelings seen', async () => {
    cornerState.data = {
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
      feelingsUnseen: 1,
      recentFeelings: [
        { id: 'f1', from_id: 'other', type: 'hug', item: null, note: null, created_at: '2026-12-16T10:00:00Z', seen_at: null },
      ],
      lettersWaiting: 1,
      deliveredLettersWaiting: [{ id: 'l1', from_id: 'other', deliver_at: '2026-12-16T09:00:00Z' }],
      unredeemedPromisesForMe: 0,
      activePromisesForMe: [],
      recentVoiceNotes: [],
      latestUnseenFeeling: null,
      capsulesWaiting: 0,
      recentNotes: 0,
      events: [],
      upcomingLetters: [],
      upcomingCapsules: [],
    }

    await act(async () => {
      root.render(
        <MemoryRouter>
          <NotificationBell />
        </MemoryRouter>,
      )
    })

    const bell = container.querySelector('button[aria-label="Notifications, 2 unread"]') as HTMLButtonElement
    expect(bell).not.toBeNull()
    expect(bell.textContent).toContain('2')

    await act(async () => {
      bell.click()
    })

    expect(document.body.textContent).toContain('Moonbeam sent you a big hug')
    expect(document.body.textContent).toContain('A letter from Moonbeam has arrived!')

    const markBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mark feelings seen'),
    ) as HTMLButtonElement
    expect(markBtn).not.toBeUndefined()

    await act(async () => {
      markBtn.click()
    })

    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it('shows a cozy empty state when there are no notifications', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <NotificationBell />
        </MemoryRouter>,
      )
    })

    const bell = container.querySelector('button[aria-label="Notifications"]') as HTMLButtonElement
    expect(bell).not.toBeNull()
    await act(async () => {
      bell.click()
    })

    expect(document.body.textContent).toContain('All quiet in our corner')
  })
})
