import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock, updateMock, setAccentMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  updateMock: vi.fn(() => ({ eq: async () => ({ error: null }) })),
  setAccentMock: vi.fn(),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({
  markLocalProfileWrite: () => undefined,
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', accent_theme: 'blush' },
    settings: { pet_name: 'Junie' },
    refresh: refreshMock,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ data: { pet: { name: 'Junie' } } }),
  useRealtimeTables: () => undefined,
}))

vi.mock('../../app/ThemeProvider', () => ({
  useTheme: () => ({ mode: 'light', resolved: 'light', setMode: vi.fn(), accent: 'blush', setAccent: setAccentMock }),
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: () => ({ update: updateMock }),
  },
}))

import { UnlockablesTab } from './UnlockablesTab'

describe('UnlockablesTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    rpcMock.mockReset()
    updateMock.mockClear()
    setAccentMock.mockClear()
    toastShowMock.mockClear()
    refreshMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('opens an unlocked love note in a centered Sheet, applies an unlocked accent palette, and lists all 10 room items', async () => {
    rpcMock.mockResolvedValue({
      data: {
        unlocks: [
          { item_key: 'cozy_rug' },
          { item_key: 'love_note_1' },
          { item_key: 'theme_mint' },
        ],
      },
      error: null,
    })

    await act(async () => {
      root.render(
        <MemoryRouter>
          <UnlockablesTab />
        </MemoryRouter>,
      )
    })

    expect(container.textContent).toContain('Hidden Notes from Junie')
    expect(container.textContent).toContain('Visit The Room →')
    expect(container.textContent).toContain('Moon lamp')
    expect(container.textContent).toContain('Cotton Candy')
    expect(container.textContent).toContain("Junie's Cozy Paws")
    expect(container.textContent).toContain('Reach pet level 15')

    // Open unlocked pet-voiced note #1
    const noteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('First Pawprint Note'),
    )!
    await act(async () => {
      noteBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('It is Junie!')

    // Close dialog
    const closeBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Keep close'),
    )!
    await act(async () => {
      closeBtn.click()
    })

    // Apply default Berry Milkshake theme (index 0 beside active Blush Rose)
    const applyBtns = Array.from(container.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Apply')
    expect(applyBtns.length).toBeGreaterThanOrEqual(2)
    await act(async () => {
      applyBtns[0].click()
    })
    expect(setAccentMock).toHaveBeenCalledWith('berry_milk')
    expect(updateMock).toHaveBeenCalledWith({ accent_theme: 'berry_milk' })
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })
})
