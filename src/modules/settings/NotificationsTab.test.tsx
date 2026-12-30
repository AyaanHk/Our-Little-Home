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
    notification_prefs: {},
    push_subscriptions: [],
  },
}))

vi.mock('../../app/AuthProvider', () => ({
  markLocalProfileWrite: () => undefined,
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

  it('expands submodules only via the bottom arrow strip, customizes submodule push, and hides the menu cleanly with no paused prompt when disabled', async () => {
    await act(async () => {
      root.render(<NotificationsTab />)
    })

    expect(container.textContent).toContain('Asia/Karachi')
    expect(container.textContent).toContain("Phone alerts aren't set up yet.")

    // All 9 modules are present with requested push defaults
    const memoriesSwitch = container.querySelector('button[role="switch"][aria-label="Time Capsule & Memories"]') as HTMLButtonElement
    expect(memoriesSwitch.getAttribute('aria-checked')).toBe('true')
    const memoriesExpand = container.querySelector('button[aria-label="Expand Time Capsule & Memories options"]') as HTMLButtonElement
    await act(async () => {
      memoriesExpand.click()
    })
    const onThisDayPush = container.querySelector('button[role="switch"][aria-label="Push notification for On This Day"]') as HTMLButtonElement
    expect(onThisDayPush.getAttribute('aria-checked')).toBe('true')
    const capsulesPush = container.querySelector('button[role="switch"][aria-label="Push notification for Capsule Vault"]') as HTMLButtonElement
    expect(capsulesPush.getAttribute('aria-checked')).toBe('true')
    const timelinePush = container.querySelector('button[role="switch"][aria-label="Push notification for Timeline Path"]') as HTMLButtonElement
    expect(timelinePush.getAttribute('aria-checked')).toBe('true')
    const corkboardPush = container.querySelector('button[role="switch"][aria-label="Push notification for Photo Corkboard"]') as HTMLButtonElement
    expect(corkboardPush.getAttribute('aria-checked')).toBe('true')
    const playSwitch = container.querySelector('button[role="switch"][aria-label="Play Together"]') as HTMLButtonElement
    expect(playSwitch.getAttribute('aria-checked')).toBe('true')
    const playExpand = container.querySelector('button[aria-label="Expand Play Together options"]') as HTMLButtonElement
    await act(async () => {
      playExpand.click()
    })
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for Know-Me Quiz"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true')
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for This or That"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')
    // S11: no-op push switch hidden for Us Trivia
    expect(container.querySelector('button[role="switch"][aria-label="Push notification for Us Trivia"]')).toBeNull()
    const adventuresExpand = container.querySelector('button[aria-label="Expand Adventures & Dreams options"]') as HTMLButtonElement
    await act(async () => {
      adventuresExpand.click()
    })
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for Bucket List Map"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true')
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for Adventure Wheel"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for Goals Garden"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true')
    expect((container.querySelector('button[role="switch"][aria-label="Push notification for Secret Wishlist"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true')
    const surprisesSwitch = container.querySelector('button[role="switch"][aria-label="Surprises & Rewards"]') as HTMLButtonElement
    expect(surprisesSwitch.getAttribute('aria-checked')).toBe('true')
    const surprisesExpand = container.querySelector('button[aria-label="Expand Surprises & Rewards options"]') as HTMLButtonElement
    await act(async () => {
      surprisesExpand.click()
    })
    const surpriseBoxPush = container.querySelector('button[role="switch"][aria-label="Push notification for Daily Surprise Box"]') as HTMLButtonElement
    // S11: Daily Surprise Box push defaults OFF; no-op Unlockables/Badges push switches hidden
    expect(surpriseBoxPush.getAttribute('aria-checked')).toBe('false')
    expect(container.querySelector('button[role="switch"][aria-label="Push notification for Unlockables"]')).toBeNull()
    expect(container.querySelector('button[role="switch"][aria-label="Push notification for Badges"]')).toBeNull()
    // Module-level push toggle lives inside the expanded drawer now (v0.8.9)
    expect(container.querySelector('button[role="switch"][aria-label="Push notification for Our Little World"]')).toBeNull()
    const worldExpand = container.querySelector('button[aria-label="Expand Our Little World options"]') as HTMLButtonElement
    await act(async () => {
      worldExpand.click()
    })
    const worldPush = container.querySelector('button[role="switch"][aria-label="Push notification for Our Little World"]') as HTMLButtonElement
    // C-12: Our Playlist defaults to push ON inside Our Little World
    expect(worldPush.getAttribute('aria-checked')).toBe('true')

    // Submodules of Daily Notes are hidden until the bottom expand arrow is clicked
    expect(container.textContent).not.toContain('Sweet Things & Little Wishes')
    const heading = Array.from(container.querySelectorAll('p')).find((p) => p.textContent === 'Daily Notes')!
    await act(async () => {
      heading.click()
    })
    expect(container.textContent).not.toContain('Sweet Things & Little Wishes')

    // Click bottom expand arrow strip -> opens submodule drawer
    const expandBtn = container.querySelector('button[aria-label="Expand Daily Notes options"]') as HTMLButtonElement
    expect(expandBtn).not.toBeNull()
    await act(async () => {
      expandBtn.click()
    })
    expect(container.textContent).toContain('Sweet Things & Little Wishes')
    expect(container.textContent).toContain('Gratitude Jar')
    expect(container.textContent).toContain('Question of the Day')
    expect(container.textContent).toContain('Weekly Review')

    // Toggle Gratitude Jar push OFF individually
    const jarPush = container.querySelector('button[role="switch"][aria-label="Push notification for Gratitude Jar"]') as HTMLButtonElement
    expect(jarPush.getAttribute('aria-checked')).toBe('true')
    await act(async () => {
      jarPush.click()
    })
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        notification_prefs: expect.objectContaining({
          push: expect.objectContaining({ gratitude: false }),
        }),
      }),
    )

    // Collapse via the bottom upward arrow strip
    const collapseBtn = container.querySelector('button[aria-label="Collapse Daily Notes options"]') as HTMLButtonElement
    expect(collapseBtn).not.toBeNull()
    await act(async () => {
      collapseBtn.click()
    })
    expect(container.textContent).not.toContain('Sweet Things & Little Wishes')

    // Accessibility toggle: Keep notifications for deleted items starts OFF and persists when toggled ON
    const keepDeletedSwitch = container.querySelector(
      'button[role="switch"][aria-label="Keep notifications for deleted items"]',
    ) as HTMLButtonElement
    expect(keepDeletedSwitch).not.toBeNull()
    expect(keepDeletedSwitch.getAttribute('aria-checked')).toBe('false')
    await act(async () => {
      keepDeletedSwitch.click()
    })
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        notification_prefs: expect.objectContaining({
          keepDeletedNotifications: true,
        }),
      }),
    )

    // Toggle master Enable notifications OFF -> hides menu with NO "Notifications are paused" box
    const masterSwitch = container.querySelector('button[role="switch"][aria-label="Enable notifications"]') as HTMLButtonElement
    await act(async () => {
      masterSwitch.click()
    })
    expect(container.querySelector('button[role="switch"][aria-label="Enable push notifications"]')).toBeNull()
    expect(container.textContent).not.toContain('Choose what reaches you')
    expect(container.textContent).not.toContain('Notifications are paused')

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
