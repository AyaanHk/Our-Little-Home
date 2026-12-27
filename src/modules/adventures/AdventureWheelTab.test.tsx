import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as 'a' | 'b', first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as 'a' | 'b', first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock, tableTicks: {} }),
  useRealtimeTables: () => undefined,
}))
vi.mock('../../app/Toast', () => ({ useToast: () => ({ show: toastShowMock }) }))
vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return { ...actual, sendPushNotice: vi.fn(async () => undefined) }
})
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
    storage: {
      from: () => ({
        upload: vi.fn(async () => ({ error: null })),
        remove: vi.fn(async () => ({ error: null })),
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/pic' }, error: null })),
      }),
    },
  },
}))

import { AdventureWheelTab } from './AdventureWheelTab'

describe('AdventureWheelTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    authState.profile.role = 'a'
    fromMock.mockReset()
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('groups All view into corner-fanned decks with popup Sheet, supports wheel checkboxes, waits until spin stops, and uses compact tap-to-rate Done cards', async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const deletes: string[] = []
    let ideas = [
      { id: 'c1', created_at: 't1', created_by: 'me', title: 'Movie night', category: 'cozy', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'c2', created_at: 't2', created_by: 'other', title: 'Pillow fort', category: 'cozy', long_distance_ok: false, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'c3', created_at: 't3', created_by: 'me', title: 'Tea & reading', category: 'cozy', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'o1', created_at: 't4', created_by: 'other', title: 'Local hike', category: 'outdoors', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'o2', created_at: 't5', created_by: 'me', title: 'Park picnic', category: 'outdoors', long_distance_ok: false, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'f1', created_at: 't6', created_by: 'me', title: 'Ramen date', category: 'food', long_distance_ok: false, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'd1', created_at: 't7', created_by: 'me', title: 'Bakery hop', category: 'food', long_distance_ok: false, status: 'done', done_on: '2026-12-20', rating_a: 5, rating_b: 4, photo_path: null },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: ideas, error: null }) }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: string) => {
          updates.push({ id, patch })
          return { error: null }
        },
      }),
      delete: () => ({
        eq: (_c: string, id: string) => ({
          select: async () => {
            deletes.push(id)
            ideas = ideas.filter((i) => i.id !== id)
            return { data: [{ id }], error: null }
          },
        }),
      }),
      insert: async () => ({ error: null }),
    }))

    await act(async () => {
      root.render(<AdventureWheelTab />)
    })

    expect(container.textContent).toContain('Next to try (6)')
    expect(container.textContent).not.toContain('Up next')
    expect(container.textContent).toContain('💗 4.5/5')
    expect(container.textContent).toContain('Romantic')
    expect(container.textContent).toContain('Other')

    // All view shows 3 category fan decks in ADVENTURE_CATEGORIES order (cozy=3, food=1, outdoors=2)
    const decks = Array.from(container.querySelectorAll('.adventure-deck-wrap'))
    expect(decks).toHaveLength(3)
    expect(decks[0].getAttribute('data-deck-count')).toBe('3')
    expect(decks[0].querySelectorAll('.adventure-deck-layer')).toHaveLength(2)
    expect(decks[1].getAttribute('data-deck-count')).toBe('1')
    expect(decks[1].querySelectorAll('.adventure-deck-layer')).toHaveLength(0)
    expect(decks[2].getAttribute('data-deck-count')).toBe('2')
    expect(decks[2].querySelectorAll('.adventure-deck-layer')).toHaveLength(1)

    // Hidden card text underneath is NOT rendered on the deck surface (it only appears on the SVG wheel)
    expect(decks[0].textContent).toContain('Movie night')
    expect(decks[0].textContent).not.toContain('Pillow fort')
    expect(decks[0].textContent).not.toContain('Tea & reading')

    // Clicking Cozy deck opens popup Sheet with all 3 cozy ideas, checkboxes, and Delete buttons
    const cozyDeckBtn = container.querySelector('button[aria-label="Open Cozy ideas (3)"]') as HTMLButtonElement
    await act(async () => {
      cozyDeckBtn.click()
    })
    const deckDialog = document.body.querySelector('[role="dialog"]')!
    expect(deckDialog.textContent).toContain('Movie night')
    expect(deckDialog.textContent).toContain('Pillow fort')
    expect(deckDialog.textContent).toContain('Tea & reading')

    // Unchecking Pillow fort reduces wheel count from 6 to 5
    const pillowCheck = deckDialog.querySelector('input[aria-label="Include Pillow fort on the wheel"]') as HTMLInputElement
    await act(async () => {
      pillowCheck.click()
    })
    expect(container.textContent).toContain('5/6 in wheel')

    // Close deck Sheet
    const closeBtn = deckDialog.querySelector('button[aria-label="Close"]') as HTMLButtonElement
    await act(async () => {
      closeBtn.click()
    })

    // Selecting a specific category chip shows individual cards (no fan decks) with Delete on all + checkboxes
    const outdoorsFilter = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Outdoors'))!
    await act(async () => {
      outdoorsFilter.click()
    })
    expect(container.querySelectorAll('.adventure-deck-wrap')).toHaveLength(0)
    expect(container.querySelectorAll('.adventure-idea-card')).toHaveLength(2)
    expect(container.querySelector('input[aria-label="Include Local hike on the wheel"]')).not.toBeNull()

    // Deleting partner-created LD card works
    const otherDel = container.querySelector('button[aria-label="Delete Local hike"]') as HTMLButtonElement
    await act(async () => {
      otherDel.click()
    })
    expect(deletes).toEqual(['o1'])

    // Unchecking all remaining ideas shows empty wheel state with "Select all ideas" button
    const noneBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'None')!
    await act(async () => {
      noneBtn.click()
    })
    expect(container.textContent).toContain('No ideas selected for the wheel')
    const selectAllBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Select all ideas')!
    await act(async () => {
      selectAllBtn.click()
    })
    expect(container.querySelector('svg[aria-label="Adventure spin wheel"]')).not.toBeNull()

    // Spin waits until 3800ms before showing winner
    const spinBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Spin!')!
    await act(async () => {
      spinBtn.click()
    })
    expect(container.textContent).toContain('Spinning the wheel…')
    expect(container.textContent).not.toContain('Picked for us')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(container.textContent).not.toContain('Picked for us')
    await act(async () => {
      vi.advanceTimersByTime(2900)
    })
    expect(container.textContent).toContain('Picked for us')

    // Complete winner via "We did this!" Sheet -> sets rating_a only (role 'a')
    const doneBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('We did this! ✨'))!
    await act(async () => {
      doneBtn.click()
    })
    const doneDialog = document.body.querySelector('[role="dialog"]')!
    await act(async () => {
      doneDialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(updates[0].id).toBe('o2')
    expect(updates[0].patch).toHaveProperty('status', 'done')
    expect(updates[0].patch).toHaveProperty('rating_a', 5)
    expect(updates[0].patch).not.toHaveProperty('rating_b')

    // Completed card opens tap-to-rate Sheet -> rating as role 'b' updates rating_b ONLY
    authState.profile.role = 'b'
    await act(async () => {
      root.render(<AdventureWheelTab />)
    })
    const bakeryCard = container.querySelector('button[aria-label="Open rating for Bakery hop"]') as HTMLButtonElement
    await act(async () => {
      bakeryCard.click()
    })
    const rateDialog = document.body.querySelector('[role="dialog"]')!
    const heart4 = rateDialog.querySelector('button[aria-label="Rate 4 out of 5 hearts"]') as HTMLButtonElement
    await act(async () => {
      heart4.click()
    })
    expect(updates[1]).toEqual({ id: 'd1', patch: { rating_b: 4 } })
  })
})
