import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { SelfieRow } from '../../lib/showUp'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME_ID = 'me'
const OTHER_ID = 'other'

const { queryLog, store, settingsState } = vi.hoisted(() => ({
  queryLog: [] as Array<{ gte?: string; lte?: string; eq?: string }>,
  store: { rows: [] as SelfieRow[] },
  settingsState: { value: null as { start_date: string } | null },
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    status: 'ready',
    profile: {
      id: ME_ID,
      display_name: 'Sunny',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'a' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
    },
    other: {
      id: OTHER_ID,
      display_name: 'Moonie',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'b' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
    },
    settings: settingsState.value,
    refresh: async () => undefined,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: () => undefined,
  useCornerData: () => ({
    data: { day: '2026-12-14', todaySelfies: [] },
    loading: false,
    failed: false,
    refresh: async () => undefined,
  }),
}))

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    from: () => {
      const filters: { gte?: string; lte?: string; eq?: string } = {}
      const q: Record<string, unknown> = {
        select: () => q,
        gte: (_c: string, v: string) => {
          filters.gte = v
          return q
        },
        lte: (_c: string, v: string) => {
          filters.lte = v
          return q
        },
        eq: (_c: string, v: string) => {
          filters.eq = v
          return q
        },
        order: () => q,
        then: (onFulfilled: (v: unknown) => unknown) => {
          queryLog.push({ ...filters })
          const filtered = store.rows.filter((r) => {
            if (filters.eq) return r.day === filters.eq
            if (filters.gte && r.day < filters.gte) return false
            if (filters.lte && r.day > filters.lte) return false
            return true
          })
          return Promise.resolve({ data: filtered, error: null }).then(onFulfilled)
        },
      }
      return q
    },
  },
}))

import { FacesOverTimeTab } from './FacesOverTimeTab'

function makeRow(day: string, author_id: string, status: SelfieRow['status'] = 'confirmed'): SelfieRow {
  return {
    id: `${author_id}-${day}`,
    created_at: `${day}T10:00:00Z`,
    author_id,
    day,
    storage_path: null,
    pose_prompt: 'Peace sign',
    status,
    confirmed_by: status === 'confirmed' ? (author_id === ME_ID ? OTHER_ID : ME_ID) : null,
    confirmed_at: status === 'confirmed' ? `${day}T11:00:00Z` : null,
    reaction: '💗',
    comment: 'Sweet!',
    image_expires_at: `${day}T23:59:59Z`,
    image_deleted_at: null,
  }
}

describe('FacesOverTimeTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    queryLog.length = 0
    settingsState.value = null
    store.rows = [
      makeRow('2026-12-10', ME_ID, 'confirmed'),
      makeRow('2026-12-10', OTHER_ID, 'confirmed'),
      makeRow('2026-12-11', ME_ID, 'confirmed'),
      makeRow('2026-11-14', ME_ID, 'confirmed'),
    ]
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('queries by visible month bounds, renders two dots per day, and switches months cleanly', async () => {
    await act(async () => {
      root.render(<FacesOverTimeTab />)
    })

    // Month-scoped query for December 2026
    expect(queryLog.some((q) => q.gte === '2026-12-01' && q.lte === '2026-12-31')).toBe(true)

    // Dec 10 has both dots confirmed
    const dec10 = container.querySelector('button[aria-label*="10 Dec"]') as HTMLButtonElement
    expect(dec10).toBeTruthy()
    expect(dec10.querySelector('[data-dot="me"]')?.getAttribute('data-state')).toBe('confirmed')
    expect(dec10.querySelector('[data-dot="them"]')?.getAttribute('data-state')).toBe('confirmed')

    // Dec 11 has only me confirmed, other empty
    const dec11 = container.querySelector('button[aria-label*="11 Dec"]') as HTMLButtonElement
    expect(dec11.querySelector('[data-dot="me"]')?.getAttribute('data-state')).toBe('confirmed')
    expect(dec11.querySelector('[data-dot="them"]')?.getAttribute('data-state')).toBe('empty')

    // Step to previous month -> queries November 2026
    const prevBtn = container.querySelector('button[aria-label="Previous month"]') as HTMLButtonElement
    await act(async () => {
      prevBtn.click()
    })
    expect(queryLog.some((q) => q.gte === '2026-11-01' && q.lte === '2026-11-30')).toBe(true)
    expect(container.textContent).toContain('November 2026')
  })

  it('omits completely empty pre-start_date weeks and shows a Day 1 caption for mid-month starts', async () => {
    settingsState.value = { start_date: '2026-12-22' }
    await act(async () => {
      root.render(<FacesOverTimeTab />)
    })

    expect(container.textContent).toContain('Begins on Day 1 (22 Dec) 🌱')
    // Dec 1..21 are hidden; Dec 22..31 are visible (10 day buttons)
    expect(container.querySelector('button[aria-label*="21 Dec"]')).toBeNull()
    expect(container.querySelector('button[aria-label*="22 Dec"]')).toBeTruthy()
    expect(container.querySelector('button[aria-label*="31 Dec"]')).toBeTruthy()
    const calendar = container.querySelector('section[aria-label="Monthly selfie calendar"]')!
    // Grid has 2 visible weeks (14 cells: 1 Mon pad + 22..31 = 10 days + 3 trailing pads) instead of 5 weeks (35 cells)
    const dayGrid = Array.from(calendar.querySelectorAll('div.grid.grid-cols-7')).pop()!
    expect(dayGrid.children.length).toBe(14)
  })
})
