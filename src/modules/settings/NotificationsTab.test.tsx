import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { updateMock, refreshMock, mockProfile } = vi.hoisted(() => ({
  updateMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  mockProfile: {
    id: 'me',
    display_name: 'Sunny',
    nickname: null,
    timezone: 'Asia/Karachi',
    avatar: null,
    role: 'a' as const,
    first_login_at: null,
    names_chosen: true,
    notification_prefs: {
      enabled: true,
      feelings: true,
      selfies: true,
      letters: true,
      promises: true,
      voiceNotes: true,
      questions: true,
      quietHours: { enabled: false, start: '22:30', end: '07:30' },
    },
    push_subscriptions: [],
  },
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: mockProfile,
    refresh: refreshMock,
  }),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (patch: unknown) => {
        updateMock(patch)
        return { eq: () => Promise.resolve({ error: null }) }
      },
    }),
  },
}))

import { NotificationsTab } from './NotificationsTab'

describe('NotificationsTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '')
    updateMock.mockReset()
    refreshMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllEnvs()
  })

  it('saves per-type preference changes, shows timezone for quiet hours, and expands the Home Screen guide', async () => {
    await act(async () => {
      root.render(<NotificationsTab />)
    })

    expect(container.textContent).toContain('Asia/Karachi')
    expect(container.textContent).toContain('In-app notifications and live updates are already working!')

    const checkboxes = Array.from(container.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[]
    // Index 1 is Feelings & care packages
    await act(async () => {
      checkboxes[1].click()
    })

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        notification_prefs: expect.objectContaining({ feelings: false }),
      }),
    )
    expect(refreshMock).toHaveBeenCalledTimes(1)

    const guideBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add to Home Screen guide'),
    ) as HTMLButtonElement
    await act(async () => {
      guideBtn.click()
    })
    expect(container.textContent).toContain('iPhone & iPad (Safari, iOS 16.4+)')
    expect(container.textContent).toContain('Android — Samsung Internet')
    expect(container.textContent).toContain('Android — Chrome, Edge, Brave & Firefox')
  })

  it('handles unsupported browsers gracefully when VITE_VAPID_PUBLIC_KEY is configured', async () => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'test-vapid-key')

    await act(async () => {
      root.render(<NotificationsTab />)
    })

    expect(container.textContent).toContain('This browser does not support Web Push notifications')
  })
})
