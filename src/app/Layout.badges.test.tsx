import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { CornerDataProvider } from './CornerData'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const rpcMock = vi.fn()

vi.mock('./AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'u-a', role: 'a', timezone: 'UTC', notification_prefs: {} },
    other: { id: 'u-b', role: 'b', timezone: 'UTC' },
    settings: { site_name: 'Our Little Home', start_date: '2026-12-22', pet_name: 'Biscuit' },
    refresh: vi.fn(),
  }),
  wasRecentLocalProfileWrite: () => false,
}))

vi.mock('../lib/cornerData', () => ({
  loadCornerData: async () => ({
    day: '2026-12-30',
    moods: [],
    selfies: [],
    hasQuestionToday: false,
    answers: [],
    pet: null,
    totalStars: 50,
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
  }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb?: (status: string) => void) => {
          cb?.('SUBSCRIBED')
          return ch
        },
        track: async () => ({}),
        send: async () => ({}),
        presenceState: () => ({}),
      }
      return ch
    },
    removeChannel: async () => undefined,
  },
}))

describe('C-02: ToastProvider wraps CornerDataProvider so badge celebrations render', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    localStorage.clear()
    rpcMock.mockReset()
    rpcMock.mockResolvedValue({
      data: { badges: [{ badge_key: 'first_selfie' }, { badge_key: 'love_letter_writer' }] },
      error: null,
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows the v2 catch-up celebration toast on first run with earned badges', async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <CornerDataProvider>
            <div>shell</div>
          </CornerDataProvider>
        </ToastProvider>,
      )
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(container.textContent).toContain("Look what we've earned so far")
    expect(localStorage.getItem('olc-celebrated-badges-v2|u-a')).toContain('first_selfie')
  })
})
