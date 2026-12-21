import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllPendingMemoryHardDeletes } from '../../lib/memoryCleanup'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, storageRemoveMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
    settings: { id: 's1', site_name: 'Our Little Home', start_date: '2024-06-01' as string | null, pet_species: 'puppy', pet_name: 'Biscuit' },
  },
  fromMock: vi.fn(),
  storageRemoveMock: vi.fn(async () => ({ error: null })),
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
  return {
    ...actual,
    sendPushNotice: vi.fn(async () => undefined),
    dismissLocalNotification: vi.fn(async () => undefined),
  }
})
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
    storage: {
      from: () => ({
        upload: vi.fn(async () => ({ error: null })),
        remove: storageRemoveMock,
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/pic' }, error: null })),
      }),
    },
  },
}))

import { TimelinePathTab } from './TimelinePathTab'

describe('TimelinePathTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    authState.settings.start_date = '2024-06-01'
    fromMock.mockReset()
    storageRemoveMock.mockClear()
    toastShowMock.mockClear()
    clearAllPendingMemoryHardDeletes()
  })

  afterEach(() => {
    clearAllPendingMemoryHardDeletes()
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('merges milestones with auto-anniversaries, filters by year, and restores soft-deleted own milestone on Undo', async () => {
    const patches: Array<{ id: string; patch: Record<string, unknown> }> = []
    const deletes: string[] = []
    const rows = [
      { id: 'tl-1', created_at: '2025-05-01T10:00:00Z', created_by: 'me', title: 'First rainy walk', event_date: '2025-05-01', emoji: '☕', description: 'So cozy', photo_path: null, deleted_at: null },
      { id: 'tl-2', created_at: '2026-01-15T10:00:00Z', created_by: 'other', title: 'Winter tea', event_date: '2026-01-15', emoji: '🌙', description: null, photo_path: null, deleted_at: null },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({
        is: () => ({
          order: () => ({
            limit: async () => ({ data: rows, error: null }),
          }),
        }),
        eq: () => ({
          not: async () => ({ data: [], error: null }),
        }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          patches.push({ id, patch })
          return { error: null }
        },
      }),
      delete: () => ({
        eq: async (_col: string, id: string) => {
          deletes.push(id)
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<TimelinePathTab />)
    })

    expect(container.textContent).toContain('First rainy walk')
    expect(container.textContent).toContain('Winter tea')
    expect(container.textContent).toContain('Anniversary ✨')
    expect(container.textContent).toContain('1 year of us')

    // Year filter chip narrows to 2026 only
    const btn2026 = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '2026')!
    await act(async () => {
      btn2026.click()
    })
    expect(container.textContent).toContain('Winter tea')
    expect(container.textContent).not.toContain('First rainy walk')

    // Show all years and delete own milestone -> click Undo before 10s
    const allBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'All years')!
    await act(async () => {
      allBtn.click()
    })
    const deleteBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Delete')!
    await act(async () => {
      deleteBtn.click()
    })

    const undoToast = toastShowMock.mock.calls.find((c) => c[0]?.actionLabel === 'Undo')?.[0]
    expect(undoToast).toBeTruthy()
    await act(async () => {
      undoToast.onAction()
    })
    await act(async () => {
      vi.advanceTimersByTime(12_000)
    })

    expect(patches.some((p) => p.id === 'tl-1' && p.patch.deleted_at === null)).toBe(true)
    expect(deletes).toEqual([])
  })

  it('handles settings.start_date === null gracefully with an EmptyState', async () => {
    authState.settings.start_date = null
    fromMock.mockImplementation(() => ({
      select: () => ({
        is: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }),
        eq: () => ({ not: async () => ({ data: [], error: null }) }),
      }),
    }))

    await act(async () => {
      root.render(<TimelinePathTab />)
    })

    expect(container.textContent).toContain('No milestones on the path yet')
    expect(container.textContent).not.toContain('Anniversary ✨')
  })
})
