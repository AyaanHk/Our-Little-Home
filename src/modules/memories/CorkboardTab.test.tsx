import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllPendingMemoryHardDeletes } from '../../lib/memoryCleanup'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, storageRemoveMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
    settings: { id: 's1', site_name: 'Our Little Home', start_date: '2025-01-01', pet_species: 'puppy', pet_name: 'Biscuit' },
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
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/pin.webp' }, error: null })),
      }),
    },
  },
}))

import { CorkboardTab } from './CorkboardTab'

describe('CorkboardTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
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

  it('renders Polaroid pins, supports keyboard/inspect nudge clamping 0..100, stickers, and 10s Undo restore', async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const deletes: string[] = []
    const pins = [
      {
        id: 'cb-1',
        created_at: '2026-12-01T10:00:00Z',
        created_by: 'me',
        photo_path: 'corkboard/me/pic1.webp',
        caption: 'Tea time',
        x: 4,
        y: 50,
        rotation: 0,
        z: 1,
        stickers: ['pushpin'],
        deleted_at: null,
      },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({
        is: () => ({
          order: () => ({
            limit: async () => ({ data: pins, error: null }),
          }),
        }),
        eq: () => ({
          not: async () => ({ data: [], error: null }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        const res = {
          eq: async (_col: string, id: string) => {
            updates.push({ id, patch })
            return { error: null }
          },
          then: (fn: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(fn),
        }
        return res
      },
      delete: () => ({
        eq: async (_col: string, id: string) => {
          deletes.push(id)
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<CorkboardTab />)
    })

    const surface = container.querySelector('[data-testid="corkboard-surface"]')!
    expect(surface).toBeTruthy()
    expect(surface.className).not.toContain('touch-none')
    expect(container.textContent).toContain('Tea time')

    // Open inspect Sheet via keyboard Enter on pin handle
    const handle = container.querySelector<HTMLElement>('[data-pin-handle="cb-1"]')!
    expect(handle.className).toContain('cork-pin-handle')
    await act(async () => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog).toBeTruthy()

    // Nudge left from x=4 -> clamps cleanly to x=0
    const nudgeLeft = dialog.querySelector<HTMLButtonElement>('button[aria-label="Nudge left"]')!
    await act(async () => {
      nudgeLeft.click()
    })
    expect(updates.some((u) => u.id === 'cb-1' && u.patch.x === 0)).toBe(true)

    // Toggle Heart sticker
    const heartBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Heart'),
    )!
    await act(async () => {
      heartBtn.click()
    })
    expect(updates.some((u) => u.id === 'cb-1' && Array.isArray(u.patch.stickers) && u.patch.stickers.includes('heart'))).toBe(true)

    // Unpin & delete own photo -> Undo restores before hard delete
    const deleteBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Unpin & delete photo'),
    )!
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

    expect(updates.some((u) => u.id === 'cb-1' && u.patch.deleted_at === null)).toBe(true)
    expect(deletes).toEqual([])
  })
})
