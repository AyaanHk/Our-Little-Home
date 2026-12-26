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

  it('waits until wheel stops before showing winner, shows Delete on all cards, and uses compact tap-to-rate Done cards', async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const deletes: string[] = []
    let ideas = [
      { id: 'a1', created_at: 't1', created_by: 'me', title: 'Movie night', category: 'cozy', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'a2', created_at: 't2', created_by: 'other', title: 'Local hike', category: 'outdoors', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'a3', created_at: 't3', created_by: 'me', title: 'Bakery hop', category: 'food', long_distance_ok: false, status: 'done', done_on: '2026-12-20', rating_a: 5, rating_b: 4, photo_path: null },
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

    expect(container.querySelector('svg[aria-label="Adventure spin wheel"]')).not.toBeNull()
    expect(container.textContent).toContain('💗 4.5/5')
    expect(container.textContent).toContain('Romantic')
    expect(container.textContent).toContain('Other')

    // Delete button appears on BOTH own and partner-created / long-distance Up Next cards
    const otherDel = container.querySelector('button[aria-label="Delete Local hike"]') as HTMLButtonElement | null
    expect(otherDel).not.toBeNull()
    expect(container.querySelector('button[aria-label="Delete Movie night"]')).not.toBeNull()
    await act(async () => {
      otherDel!.click()
    })
    expect(deletes).toEqual(['a2'])

    // Filter to long-distance friendly -> spin wheel -> winner NOT shown mid-spin!
    const ldBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Long-distance friendly'))!
    await act(async () => {
      ldBtn.click()
    })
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
    expect(updates[0].id).toBe('a1')
    expect(updates[0].patch).toHaveProperty('status', 'done')
    expect(updates[0].patch).toHaveProperty('rating_a', 5)
    expect(updates[0].patch).not.toHaveProperty('rating_b')

    // Completed card opens tap-to-rate Sheet -> rating as role 'b' updates rating_b ONLY
    authState.profile.role = 'b'
    await act(async () => {
      root.render(<AdventureWheelTab />)
    })
    const bakeryCard = container.querySelector('button[aria-label="Open rating for Bakery hop"]') as HTMLButtonElement
    expect(bakeryCard).not.toBeNull()
    await act(async () => {
      bakeryCard.click()
    })
    const rateDialog = document.body.querySelector('[role="dialog"]')!
    const heart4 = rateDialog.querySelector('button[aria-label="Rate 4 out of 5 hearts"]') as HTMLButtonElement
    await act(async () => {
      heart4.click()
    })
    expect(updates[1]).toEqual({ id: 'a3', patch: { rating_b: 4 } })
  })
})
