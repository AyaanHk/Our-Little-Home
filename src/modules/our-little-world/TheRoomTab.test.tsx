import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { cornerMock, themeMock } = vi.hoisted(() => ({
  cornerMock: {
    data: {
      day: '2026-12-14',
      pet: {
        id: 'pet-1',
        name: 'Biscuit',
        species: 'puppy',
        fullness: 75,
        happiness: 80,
        sleepiness: 15,
        level: 3,
        xp: 120,
        last_fed_at: null,
        last_pet_at: null,
        last_played_at: null,
        accessories: [],
      },
      unlockedItems: ['cozy_rug', 'moon_lamp'] as string[],
      roomUnlocks: [
        { id: 'u1', item_key: 'cozy_rug', unlocked_at: '2026-12-10T00:00:00Z' },
        { id: 'u2', item_key: 'moon_lamp', unlocked_at: '2026-12-14T00:00:00Z' },
      ],
      roomUnlocksError: false,
    },
    loading: false,
    failed: false,
    refresh: vi.fn(async () => undefined),
  },
  themeMock: { resolved: 'night' as 'light' | 'night' },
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
  useCornerData: () => cornerMock,
}))

vi.mock('../../app/ThemeProvider', () => ({
  useTheme: () => ({
    mode: themeMock.resolved,
    resolved: themeMock.resolved,
    setMode: () => undefined,
  }),
}))

import { TheRoomTab } from './TheRoomTab'

describe('TheRoomTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    cornerMock.data.roomUnlocksError = false
    cornerMock.refresh.mockClear()
    themeMock.resolved = 'night'
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows a gentle LoadError with Retry when room_unlocks fails instead of an empty room', async () => {
    cornerMock.data.roomUnlocksError = true
    await act(async () => {
      root.render(
        <MemoryRouter>
          <TheRoomTab />
        </MemoryRouter>,
      )
    })

    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.toLowerCase().includes('try again'),
    ) as HTMLButtonElement
    expect(retryBtn).toBeTruthy()
    await act(async () => {
      retryBtn.click()
    })
    expect(cornerMock.refresh).toHaveBeenCalledTimes(1)
  })

  it('renders unlocked decorations, night-mode glow, and sparkle reveal for newly unlocked items', async () => {
    localStorage.setItem('olc-seen-room-unlocks', JSON.stringify(['cozy_rug']))
    cornerMock.data.unlockedItems = ['cozy_rug', 'moon_lamp', 'love_note_1', 'theme_rose_gold']

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TheRoomTab />
        </MemoryRouter>,
      )
    })

    expect(container.querySelector('[data-room-item="cozy_rug"]')).toBeTruthy()
    expect(container.querySelector('[data-room-item="moon_lamp"]')).toBeTruthy()
    expect(container.querySelector('svg[data-night-glow="true"]')).toBeTruthy()
    expect(container.querySelector('[data-window-stars="true"]')).toBeTruthy()
    expect(container.textContent).toContain('New sparkle in your room!')
    expect(container.textContent).toContain('Moon lamp')
    // S7: non-room unlock keys must never leak raw code names into The Room banner
    expect(container.textContent).not.toContain('love_note_1')
    expect(container.textContent).not.toContain('theme_rose_gold')
  })
})
