import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { accentState } = vi.hoisted(() => ({ accentState: { value: 'blush' } }))

vi.mock('../app/ThemeProvider', () => ({
  useTheme: () => ({ accent: accentState.value, resolved: 'light', mode: 'light', setMode: vi.fn(), setAccent: vi.fn() }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({
    data: {
      pet: {
        id: 'p1',
        species: 'puppy',
        name: 'Junie',
        fullness: 90,
        happiness: 90,
        sleepiness: 10,
        level: 15,
        xp: 3500,
        last_fed_at: null,
        last_pet_at: null,
        last_played_at: null,
        accessories: ['flower_crown'],
      },
    },
  }),
}))

import { PetThemeBackdrop } from './PetThemeBackdrop'

describe('PetThemeBackdrop', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    accentState.value = 'blush'
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders nothing for non-pet themes', async () => {
    accentState.value = 'blush'
    await act(async () => {
      root.render(<PetThemeBackdrop />)
    })
    expect(container.querySelector('[data-pet-theme-backdrop="true"]')).toBeNull()
  })

  it('renders decorative puppy with equipped accessories when pet_paws theme is active', async () => {
    accentState.value = 'pet_paws'
    await act(async () => {
      root.render(<PetThemeBackdrop />)
    })
    const backdrop = container.querySelector('[data-pet-theme-backdrop="true"]')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true')
    expect(backdrop?.querySelector('[data-accessory="flower_crown"]')).not.toBeNull()
  })
})
