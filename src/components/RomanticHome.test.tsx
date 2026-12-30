import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock, refreshMock, toastShowMock, setHoldingMock, cornerState, authState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  toastShowMock: vi.fn(),
  setHoldingMock: vi.fn(),
  cornerState: {
    data: null as Record<string, unknown> | null,
    otherOnline: false,
    partnerHoldingHands: false,
    selfHoldingHands: false,
  },
  authState: {
    profile: { id: 'a', display_name: 'Sunny', nickname: null, timezone: 'UTC', role: 'a' },
    other: { id: 'b', display_name: 'Moonie', nickname: null, timezone: 'UTC', role: 'b' },
    settings: { start_date: '2026-12-22', pet_name: 'Junie' },
  },
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => authState,
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({
    ...cornerState,
    refresh: refreshMock,
    setHoldingHands: setHoldingMock,
  }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: { rpc: rpcMock },
}))

import { DayMilestoneBanner } from './DayMilestoneBanner'
import { FirstMonthRecapCard } from './FirstMonthRecapCard'
import { GoodnightCard } from './GoodnightCard'
import { HoldHandsPill } from './HoldHandsPill'
import { Pup } from './Pup'
import { TownHero } from './town/TownHero'
import { WhileYouWereAwayCard } from './WhileYouWereAwayCard'

function baseCorner(overrides: Record<string, unknown> = {}) {
  return {
    day: '2027-01-22',
    moods: [],
    selfies: [],
    hasQuestionToday: false,
    answers: [],
    pet: { name: 'Junie', species: 'pup', fullness: 80, happiness: 80, sleepiness: 20, level: 2, xp: 80, last_fed_at: null, accessories: [] },
    totalStars: 50,
    unlockedItems: [],
    surprise: null,
    carePackagesUnseen: 0,
    feelingsUnseen: 0,
    recentFeelings: [],
    lettersWaiting: 0,
    capsulesWaiting: 0,
    revealedWishlistForMe: 0,
    recentNotes: 0,
    events: [],
    upcomingLetters: [],
    upcomingCapsules: [],
    goodnightTucks: [],
    ...overrides,
  }
}

describe('Stage 4 romantic components (R1, R2, R3, R6, R8)', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    rpcMock.mockReset()
    refreshMock.mockClear()
    toastShowMock.mockClear()
    setHoldingMock.mockClear()
    cornerState.otherOnline = false
    cornerState.partnerHoldingHands = false
    cornerState.selfHoldingHands = false
    cornerState.data = baseCorner()
    authState.settings = { start_date: '2026-12-22', pet_name: 'Junie' }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('R1: renders party hat and two blankets on Pup when enabled, and opens anniversary keepsake notes', async () => {
    vi.setSystemTime(new Date('2027-12-22T12:00:00Z'))
    cornerState.data = baseCorner({ day: '2027-12-22' })
    rpcMock.mockResolvedValue({
      data: [{ author_id: 'a', body: 'My first sweet line', created_at: '2026-12-22T12:00:00Z' }],
      error: null,
    })

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Pup sleepy partyHat twoBlankets />
          <DayMilestoneBanner />
        </MemoryRouter>,
      )
    })

    expect(container.querySelector('[data-accessory="party_hat"]')).not.toBeNull()
    expect(container.querySelector('[data-accessory="two_blankets"]')).not.toBeNull()
    const openBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Open keepsake'))
    expect(openBtn).toBeDefined()
    await act(async () => {
      openBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('anniversary_first_notes')
    expect(container.textContent).toContain('My first sweet line')
  })

  it('R2: offers Tuck in during goodnight hours and shows morning note after partner tucks in', async () => {
    vi.setSystemTime(new Date('2027-01-22T23:15:00Z'))
    cornerState.data = baseCorner({ day: '2027-01-22', goodnightTucks: [] })
    rpcMock.mockResolvedValue({ data: { id: 't1' }, error: null })

    await act(async () => {
      root.render(
        <MemoryRouter>
          <GoodnightCard />
        </MemoryRouter>,
      )
    })
    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Tuck Moonie in'))
    expect(btn).toBeDefined()
    await act(async () => {
      btn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('tuck_partner_in', { p_night_day: '2027-01-22' })

    // Morning recap (within 06:00-13:00 after default 23:00-06:00 goodnight mode)
    vi.setSystemTime(new Date('2027-01-23T08:00:00Z'))
    cornerState.data = baseCorner({
      day: '2027-01-23',
      goodnightTucks: [
        { id: 't2', night_day: '2027-01-22', from_id: 'b', to_id: 'a', created_at: '2027-01-22T23:42:00Z' },
      ],
    })
    await act(async () => {
      root.render(
        <MemoryRouter>
          <GoodnightCard />
        </MemoryRouter>,
      )
    })
    expect(container.textContent).toContain('Moonie tucked you in at 11:42 PM')
  })

  it('R3: renders While you were away card only when new visible happenings exist', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <WhileYouWereAwayCard />
        </MemoryRouter>,
      )
    })
    expect(container.querySelector('[data-testid="while-you-were-away-card"]')).toBeNull()

    cornerState.data = baseCorner({ feelingsUnseen: 1, recentNotes: 2 })
    await act(async () => {
      root.render(
        <MemoryRouter>
          <WhileYouWereAwayCard />
        </MemoryRouter>,
      )
    })
    expect(container.textContent).toContain('While you were away, Moonie left you…')
    expect(container.textContent).toContain('1 little feeling from Moonie')
    expect(container.textContent).toContain('2 new notes from Moonie')
  })

  it('R6: hides Hold hands when offline and toggles via keyboard when online', async () => {
    await act(async () => {
      root.render(<HoldHandsPill />)
    })
    expect(container.querySelector('[data-testid="hold-hands-pill"]')).toBeNull()

    cornerState.otherOnline = true
    await act(async () => {
      root.render(<HoldHandsPill />)
    })
    const pill = container.querySelector('[data-testid="hold-hands-pill"]') as HTMLButtonElement
    expect(pill).not.toBeNull()
    await act(async () => {
      pill.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(setHoldingMock).toHaveBeenCalledWith(true)
  })

  it('R8: renders first-month recap from 2027-01-22 and saves to Timeline', async () => {
    vi.setSystemTime(new Date('2027-01-22T12:00:00Z'))
    rpcMock.mockImplementation(async (name: string) => {
      if (name === 'first_month_recap') {
        return {
          data: {
            start_date: '2026-12-22',
            recap_date: '2027-01-22',
            hugs_count: 42,
            top_mood: 'rose',
            favorite_note: { id: 'n1', author_id: 'a', body: 'So glad we made this home', created_at: '2026-12-25T10:00:00Z' },
            best_streak: 12,
            saved_timeline_id: null,
          },
          error: null,
        }
      }
      return { data: { id: 'tl-1' }, error: null }
    })

    await act(async () => {
      root.render(
        <MemoryRouter>
          <FirstMonthRecapCard />
        </MemoryRouter>,
      )
    })
    expect(container.textContent).toContain('Our first month together')
    expect(container.textContent).toContain('42')
    expect(container.textContent).toContain('12d')
    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Save to our Timeline'))
    await act(async () => {
      saveBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('save_first_month_to_timeline')
    expect(container.textContent).toContain('Saved to our Timeline ✓')
  })

  it('WCAG 2.5.3: visible button/link labels are contained inside their aria-label', async () => {
    const assertLabelInName = (el: Element) => {
      const label = (el.getAttribute('aria-label') ?? '').toLowerCase()
      const clone = el.cloneNode(true) as Element
      clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
      const visible = (clone.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
      if (visible) {
        expect(label, `Expected aria-label "${label}" to contain visible text "${visible}"`).toContain(visible)
      }
    }

    // GoodnightCard (night)
    vi.setSystemTime(new Date('2027-01-22T23:15:00Z'))
    cornerState.data = baseCorner({ day: '2027-01-22', goodnightTucks: [] })
    await act(async () => {
      root.render(<MemoryRouter><GoodnightCard /></MemoryRouter>)
    })
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    // GoodnightCard (morning)
    vi.setSystemTime(new Date('2027-01-23T08:00:00Z'))
    cornerState.data = baseCorner({
      day: '2027-01-23',
      goodnightTucks: [{ id: 't2', night_day: '2027-01-22', from_id: 'b', to_id: 'a', created_at: '2027-01-22T23:42:00Z' }],
    })
    await act(async () => {
      root.render(<MemoryRouter><GoodnightCard /></MemoryRouter>)
    })
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    // WhileYouWereAwayCard
    cornerState.data = baseCorner({ feelingsUnseen: 1 })
    await act(async () => {
      root.render(<MemoryRouter><WhileYouWereAwayCard /></MemoryRouter>)
    })
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    // FirstMonthRecapCard
    vi.setSystemTime(new Date('2027-01-22T12:00:00Z'))
    rpcMock.mockResolvedValue({
      data: {
        start_date: '2026-12-22',
        recap_date: '2027-01-22',
        hugs_count: 5,
        top_mood: 'rose',
        favorite_note: null,
        best_streak: 3,
        saved_timeline_id: null,
      },
      error: null,
    })
    await act(async () => {
      root.render(<MemoryRouter><FirstMonthRecapCard /></MemoryRouter>)
    })
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    // TownHero building links: emoji is aria-hidden and name matches aria-label
    await act(async () => {
      root.render(<MemoryRouter><TownHero /></MemoryRouter>)
    })
    const bldgs = Array.from(container.querySelectorAll('a.bldg'))
    expect(bldgs.length).toBeGreaterThan(0)
    for (const a of bldgs) {
      const tipEmoji = a.querySelector('.tip > span[aria-hidden="true"]')
      expect(tipEmoji).not.toBeNull()
      assertLabelInName(a)
    }
  })
})
