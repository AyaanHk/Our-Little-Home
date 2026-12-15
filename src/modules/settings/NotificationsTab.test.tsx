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
      pushEnabled: true,
      feelings: true,
      selfies: true,
      letters: true,
      promises: true,
      voiceNotes: true,
      notes: true,
      questions: true,
      mood: true,
      pet: true,
      push: {
        feelings: true,
        selfies: true,
        letters: true,
        promises: true,
        voiceNotes: true,
        notes: true,
        questions: true,
        mood: true,
        pet: false,
      },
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

  it('shows Enable push notifications and per-item Push switches when enabled, hides the menu when disabled, and expands the Home Screen guide', async () => {
    await act(async () => {
      root.render(<NotificationsTab />)
    })

    expect(container.textContent).toContain('Asia/Karachi')
    expect(container.textContent).toContain('In-app notifications and live updates are already working!')

    // Push master switch is visible & ON by default
    const pushMaster = container.querySelector('button[role="switch"][aria-label="Enable push notifications"]') as HTMLButtonElement
    expect(pushMaster).not.toBeNull()
    expect(pushMaster.getAttribute('aria-checked')).toBe('true')

    // Selfies/notes/mood push are ON by default, Biscuit & our room push is OFF by default
    const selfiesPush = container.querySelector('button[role="switch"][aria-label="Push notification for Show Up selfies & streaks"]') as HTMLButtonElement
    const petPush = container.querySelector('button[role="switch"][aria-label="Push notification for Biscuit & our room"]') as HTMLButtonElement
    expect(selfiesPush.getAttribute('aria-checked')).toBe('true')
    expect(petPush.getAttribute('aria-checked')).toBe('false')

    // Toggle Biscuit push ON
    await act(async () => {
      petPush.click()
    })
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        notification_prefs: expect.objectContaining({
          push: expect.objectContaining({ pet: true }),
        }),
      }),
    )
    expect(refreshMock).toHaveBeenCalledTimes(1)

    // Toggle master Enable notifications OFF -> hides Enable push notifications and the entire customization menu
    const masterSwitch = container.querySelector('button[role="switch"][aria-label="Enable notifications"]') as HTMLButtonElement
    await act(async () => {
      masterSwitch.click()
    })
    expect(container.querySelector('button[role="switch"][aria-label="Enable push notifications"]')).toBeNull()
    expect(container.textContent).not.toContain('Customize each category')
    expect(container.textContent).toContain('Notifications are paused')

    // Home Screen guide expands cleanly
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
