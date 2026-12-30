import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const {
  rpcMock,
  updateMock,
  updateErrState,
  setAccentMock,
  startPreviewMock,
  stopPreviewMock,
  toastShowMock,
  refreshMock,
} = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  updateErrState: { error: null as { message: string } | null },
  updateMock: vi.fn(() => ({ eq: async () => ({ error: updateErrState.error }) })),
  setAccentMock: vi.fn(),
  startPreviewMock: vi.fn(),
  stopPreviewMock: vi.fn(),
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
  useTheme: () => ({
    mode: 'light',
    resolved: 'light',
    setMode: vi.fn(),
    accent: 'blush',
    effectiveAccent: 'blush',
    setAccent: setAccentMock,
    previewAccent: null,
    previewSecondsLeft: 0,
    startPreviewAccent: startPreviewMock,
    stopPreviewAccent: stopPreviewMock,
  }),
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
    updateErrState.error = null
    updateMock.mockClear()
    setAccentMock.mockClear()
    startPreviewMock.mockClear()
    stopPreviewMock.mockClear()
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

    // Close dialog (after checking stationery paper & pawprint signature)
    expect(document.body.querySelector('.love-note-paper')?.textContent).toContain('— Junie')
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

  it('rolls back optimistic theme change when Supabase update fails and shows pet-voiced toast for pet_paws', async () => {
    rpcMock.mockResolvedValue({
      data: { unlocks: [{ item_key: 'theme_pet_paws' }] },
      error: null,
    })

    await act(async () => {
      root.render(
        <MemoryRouter>
          <UnlockablesTab />
        </MemoryRouter>,
      )
    })

    // Failure rolls back to previous accent ('blush')
    updateErrState.error = { message: 'boom' }
    const applyBtns = Array.from(container.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Apply')
    await act(async () => {
      applyBtns[0].click()
    })
    expect(setAccentMock).toHaveBeenNthCalledWith(1, 'berry_milk')
    expect(setAccentMock).toHaveBeenNthCalledWith(2, 'blush')

    // Pet theme shows pet-voiced toast on success
    updateErrState.error = null
    toastShowMock.mockClear()
    await act(async () => {
      applyBtns[applyBtns.length - 1].click()
    })
    expect(toastShowMock).toHaveBeenCalledWith({
      message: 'Woof! Junie curled up in your background! 🐾💗',
    })

    // Locked theme triggers 10s preview via startPreviewAccent (without persisting to DB)
    const tryBtns = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Try for 10s'),
    )
    expect(tryBtns.length).toBeGreaterThanOrEqual(5)
    await act(async () => {
      tryBtns[0].click()
    })
    expect(startPreviewMock).toHaveBeenCalledWith('rose_gold', 10_000)
  })
})
