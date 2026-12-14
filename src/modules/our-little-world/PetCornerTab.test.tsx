import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ToastProvider } from '../../app/Toast'
import type { PetState, RoomUnlock } from '../../lib/world'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { store, rpcMock, refreshCornerMock, refreshAuthMock } = vi.hoisted(() => ({
  store: {
    pet: {
      id: 'pet-1',
      species: 'puppy',
      name: 'Biscuit',
      fullness: 70,
      happiness: 75,
      sleepiness: 20,
      level: 3,
      xp: 120,
      last_fed_at: new Date().toISOString(),
      last_pet_at: null,
      last_played_at: null,
      accessories: [] as string[],
    } as PetState,
    unlocks: [{ id: 'u1', item_key: 'ribbon_collar', unlocked_at: '2026-12-10T00:00:00Z' }] as RoomUnlock[],
    stars: [{ amount: 120 }],
  },
  rpcMock: vi.fn(),
  refreshCornerMock: vi.fn(async () => undefined),
  refreshAuthMock: vi.fn(async () => undefined),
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
    settings: {
      id: 's1',
      site_name: 'Our Little Corner',
      start_date: '2026-12-01',
      pet_species: 'puppy',
      pet_name: 'Biscuit',
    },
    refresh: refreshAuthMock,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({
    data: null,
    refresh: refreshCornerMock,
  }),
}))

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcMock(name, args)
      if (name === 'interact_pet') {
        const action = args.p_action
        if (action === 'feed_snack') store.pet = { ...store.pet, fullness: Math.min(100, store.pet.fullness + 25) }
        if (action === 'pet') store.pet = { ...store.pet, happiness: Math.min(100, store.pet.happiness + 8) }
        if (action === 'play') store.pet = { ...store.pet, happiness: Math.min(100, store.pet.happiness + 12) }
        if (action === 'tuck_in') store.pet = { ...store.pet, sleepiness: Math.max(0, store.pet.sleepiness - 20) }
        return Promise.resolve({ data: store.pet, error: null })
      }
      if (name === 'toggle_pet_accessory') {
        const key = String(args.p_accessory)
        const next = store.pet.accessories.includes(key)
          ? store.pet.accessories.filter((a) => a !== key)
          : [...store.pet.accessories, key]
        store.pet = { ...store.pet, accessories: next }
        return Promise.resolve({ data: store.pet, error: null })
      }
      return Promise.resolve({ data: null, error: null })
    },
    from: (table: string) => ({
      select: () => {
        const q = {
          limit: () => q,
          then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
            if (table === 'pet_state') return Promise.resolve({ data: [store.pet], error: null }).then(onFulfilled, onRejected)
            if (table === 'room_unlocks') return Promise.resolve({ data: store.unlocks, error: null }).then(onFulfilled, onRejected)
            if (table === 'star_ledger') return Promise.resolve({ data: store.stars, error: null }).then(onFulfilled, onRejected)
            return Promise.resolve({ data: [], error: null }).then(onFulfilled, onRejected)
          },
        }
        return q
      },
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
  },
}))

import { PetCornerTab } from './PetCornerTab'

describe('PetCornerTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    store.pet = {
      id: 'pet-1',
      species: 'puppy',
      name: 'Biscuit',
      fullness: 70,
      happiness: 75,
      sleepiness: 20,
      level: 3,
      xp: 120,
      last_fed_at: new Date().toISOString(),
      last_pet_at: null,
      last_played_at: null,
      accessories: [],
    }
    store.unlocks = [{ id: 'u1', item_key: 'ribbon_collar', unlocked_at: '2026-12-10T00:00:00Z' }]
    store.stars = [{ amount: 120 }]
    rpcMock.mockReset()
    refreshCornerMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  async function renderCorner() {
    await act(async () => {
      root.render(
        <ToastProvider>
          <PetCornerTab />
        </ToastProvider>,
      )
    })
  }

  it('displays pet stats, stars, level progress, and automatic milestone accessories without any shop UI', async () => {
    await renderCorner()

    expect(container.textContent).toContain('Biscuit')
    const starPill = container.querySelector('.pet-star-pill')
    expect(starPill?.textContent).toContain('120 stars')
    expect(container.textContent).toContain('Level 3')
    expect(container.textContent).toContain('20 / 50 XP')
    expect(container.textContent).toContain('Fullness')
    expect(container.textContent).toContain('Happiness')
    expect(container.textContent).toContain('Sleepiness')
    expect(container.textContent).toContain('Ribbon collar')
    expect(container.textContent).toContain('Unlocks automatically')
    expect(container.textContent?.toLowerCase()).not.toContain('buy')
    expect(container.textContent?.toLowerCase()).not.toContain('shop')
  })

  it('invokes interact_pet RPC for snack, cuddle, tuck in, and play mini-game', async () => {
    await renderCorner()

    const findBtn = (label: string) =>
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement

    await act(async () => {
      findBtn('Feed a snack').click()
    })
    expect(rpcMock).toHaveBeenCalledWith('interact_pet', { p_action: 'feed_snack' })

    await act(async () => {
      findBtn('Pet / Cuddle').click()
    })
    expect(rpcMock).toHaveBeenCalledWith('interact_pet', { p_action: 'pet' })

    await act(async () => {
      findBtn('Tuck in').click()
    })
    expect(rpcMock).toHaveBeenCalledWith('interact_pet', { p_action: 'tuck_in' })

    // Open mini-game Sheet and complete it
    await act(async () => {
      findBtn('Play a mini-game').click()
    })
    const finishBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Finish'),
    ) as HTMLButtonElement
    expect(finishBtn).toBeTruthy()

    await act(async () => {
      finishBtn.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('interact_pet', { p_action: 'play' })
  })

  it('toggles an unlocked accessory via toggle_pet_accessory RPC and shows it on Biscuit', async () => {
    await renderCorner()

    const putOnBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Put on'),
    ) as HTMLButtonElement
    expect(putOnBtn).toBeTruthy()
    expect(putOnBtn.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      putOnBtn.click()
    })

    expect(rpcMock).toHaveBeenCalledWith('toggle_pet_accessory', { p_accessory: 'ribbon_collar' })
    expect(container.querySelector('[data-accessory="ribbon_collar"]')).toBeTruthy()
    expect(container.textContent).toContain('Wearing ✓')
  })
})
