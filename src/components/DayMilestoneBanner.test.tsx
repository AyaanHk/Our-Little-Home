import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { state } = vi.hoisted(() => ({
  state: {
    startDate: null as string | null,
    petName: 'Junie',
  },
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    settings: state.startDate ? { start_date: state.startDate, pet_name: state.petName } : null,
    profile: { id: 'me', timezone: 'UTC' },
  }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({ data: { pet: { name: state.petName } } }),
}))

import { DayMilestoneBanner } from './DayMilestoneBanner'
import { todayIn } from '../lib/time'

function daysAgoIso(n: number): string {
  const [y, m, d] = todayIn('UTC').split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d - n))
  return dt.toISOString().slice(0, 10)
}

describe('DayMilestoneBanner', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    state.startDate = null
    state.petName = 'Junie'
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('uses the live pet name on the real 1-year calendar anniversary', async () => {
    const [y, m, d] = todayIn('UTC').split('-').map(Number)
    state.startDate = `${String(y - 1).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    state.petName = 'Junie'
    await act(async () => {
      root.render(<DayMilestoneBanner />)
    })
    expect(container.textContent).toContain('One whole year of us!')
    expect(container.textContent).toContain('Junie is doing zoomies.')
    expect(container.textContent).not.toContain('Biscuit')
  })

  it('honors prior localStorage dismissal even when settings hydrate asynchronously after mount', async () => {
    localStorage.setItem('olc-milestone-seen-100', '1')
    state.startDate = null

    await act(async () => {
      root.render(<DayMilestoneBanner />)
    })
    expect(container.textContent).toBe('')

    state.startDate = daysAgoIso(99)
    await act(async () => {
      root.render(<DayMilestoneBanner />)
    })
    expect(container.textContent).toBe('')
  })
})
