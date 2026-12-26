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

  it('renders wheel, filters long-distance ideas, spins, marks done, and updates only own role rating column', async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const ideas = [
      { id: 'a1', created_at: 't1', created_by: 'me', title: 'Movie night', category: 'cozy', long_distance_ok: true, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
      { id: 'a2', created_at: 't2', created_by: 'other', title: 'Local hike', category: 'outdoors', long_distance_ok: false, status: 'idea', done_on: null, rating_a: null, rating_b: null, photo_path: null },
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
      insert: async () => ({ error: null }),
    }))

    await act(async () => {
      root.render(<AdventureWheelTab />)
    })

    expect(container.querySelector('svg[aria-label="Adventure spin wheel"]')).not.toBeNull()
    expect(container.textContent).toContain('Avg 4.5/5')
    expect(container.textContent).toContain('Romantic')
    expect(container.textContent).toContain('Other')

    // Filter to long-distance friendly -> hides Local hike
    const ldBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Long-distance friendly'))!
    await act(async () => {
      ldBtn.click()
    })
    expect(container.textContent).toContain('Movie night')
    expect(container.textContent).not.toContain('Local hike')

    // Spin wheel -> announces Movie night winner
    const spinBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Spin!')!
    await act(async () => {
      spinBtn.click()
      vi.advanceTimersByTime(700)
    })
    expect(container.textContent).toContain('Picked for us')

    // Complete winner via "We did this!" Sheet -> sets rating_a only (role 'a')
    const doneBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('We did this! ✨'))!
    await act(async () => {
      doneBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(updates[0].id).toBe('a1')
    expect(updates[0].patch).toHaveProperty('status', 'done')
    expect(updates[0].patch).toHaveProperty('rating_a', 5)
    expect(updates[0].patch).not.toHaveProperty('rating_b')

    // Rating completed adventure as role 'b' updates rating_b ONLY
    authState.profile.role = 'b'
    await act(async () => {
      root.render(<AdventureWheelTab />)
    })
    const heart4 = container.querySelector('button[aria-label="Rate 4 out of 5 hearts"]') as HTMLButtonElement
    await act(async () => {
      heart4.click()
    })
    expect(updates[1]).toEqual({ id: 'a3', patch: { rating_b: 4 } })
  })
})
