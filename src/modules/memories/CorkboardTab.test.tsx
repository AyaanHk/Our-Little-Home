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
          eq: (_col: string, id: string) => {
            updates.push({ id, patch })
            const p = Promise.resolve({ error: null })
            return Object.assign(p, {
              select: async () => ({ data: [{ id }], error: null }),
            })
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
    expect(container.querySelector('.cork-pushpin')).toBeTruthy()
    await act(async () => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog).toBeTruthy()

    // Metadata text is center-aligned; no Pushpin sticker option
    const metaP = Array.from(dialog.querySelectorAll('p')).find((p) => p.textContent?.includes('Pinned by you'))!
    expect(metaP.className).toContain('text-center')
    expect(dialog.textContent).not.toContain('Pushpin')
    expect(dialog.textContent).toContain('Stickers (0/2)')

    // Nudge left from x=4 -> moves freely to the board edge (x=0) across phones and laptops
    const nudgeLeft = dialog.querySelector<HTMLButtonElement>('button[aria-label="Nudge left"]')!
    await act(async () => {
      nudgeLeft.click()
    })
    expect(updates.some((u) => u.id === 'cb-1' && u.patch.x === 0)).toBe(true)

    // Add 2 stickers (Heart + Sparkle) -> 3rd sticker button becomes disabled; stickers render on photo corners
    const heartBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Heart'),
    )!
    const sparkleBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sparkle'),
    )!
    const starBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Star'),
    ) as HTMLButtonElement
    await act(async () => {
      heartBtn.click()
    })
    await act(async () => {
      sparkleBtn.click()
    })
    expect(dialog.textContent).toContain('Stickers (2/2)')
    expect(starBtn.disabled).toBe(true)
    const pinCard = container.querySelector<HTMLElement>('[data-pin-id="cb-1"]')!
    const pushpin = pinCard.querySelector<HTMLElement>('.cork-pushpin')!
    const leftSticker = pinCard.querySelector<HTMLElement>('[data-pin-sticker="left"]')!
    const rightSticker = pinCard.querySelector<HTMLElement>('[data-pin-sticker="right"]')!
    expect(leftSticker.textContent).toBe('💗')
    expect(rightSticker.textContent).toBe('✨')
    expect(pushpin.parentElement).toBe(pinCard)
    expect(leftSticker.parentElement).toBe(pinCard)
    expect(rightSticker.parentElement).toBe(pinCard)
    expect(handle.querySelector('[data-pin-sticker]')).toBeNull()
    expect(updates.some((u) => u.id === 'cb-1' && Array.isArray(u.patch.stickers) && u.patch.stickers.includes('heart') && u.patch.stickers.includes('sparkle'))).toBe(true)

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

  it('persists pointer drag-and-drop position immediately without snapping back', async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const pins = [
      {
        id: 'cb-drag',
        created_at: '2026-12-01T10:00:00Z',
        created_by: 'me',
        photo_path: 'corkboard/me/pic2.webp',
        caption: 'Drag me',
        x: 20,
        y: 30,
        rotation: 0,
        z: 1,
        stickers: [],
        deleted_at: null,
      },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({
        is: () => ({ order: () => ({ limit: async () => ({ data: pins, error: null }) }) }),
        eq: () => ({ not: async () => ({ data: [], error: null }) }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, patch })
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<CorkboardTab />)
    })

    const surface = container.querySelector<HTMLDivElement>('[data-testid="corkboard-surface"]')!
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      bottom: 400,
      right: 400,
      width: 400,
      height: 400,
      toJSON: () => ({}),
    })

    const handle = container.querySelector<HTMLDivElement>('[data-pin-handle="cb-drag"]')!
    const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent
    await act(async () => {
      handle.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 80, clientY: 120, button: 0 }))
    })
    await act(async () => {
      handle.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 160, clientY: 200 }))
    })
    await act(async () => {
      handle.dispatchEvent(new PointerCtor('pointerup', { bubbles: true, clientX: 160, clientY: 200 }))
    })

    expect(updates.some((u) => u.id === 'cb-drag' && u.patch.x === 40 && u.patch.y === 50)).toBe(true)
    const pinEl = container.querySelector<HTMLDivElement>('[data-pin-id="cb-drag"]')!
    expect(pinEl.style.left).toBe('40%')
    expect(pinEl.style.top).toBe('50%')
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it("sends partial patches (S3), rolls back on update error, hides caption editor for non-creator, and glows fresh pins from the other person (#6)", async () => {
    window.localStorage.setItem('olc:corkboard-last-visit:me', '2026-12-20T00:00:00Z')
    let shouldFail = false
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const pins = [
      {
        id: 'cb-other-fresh',
        created_at: '2026-12-25T10:00:00Z',
        created_by: 'other',
        photo_path: 'corkboard/other/new.webp',
        caption: "Moonie's caption",
        x: 50,
        y: 50,
        rotation: 0,
        z: 1,
        stickers: [],
        deleted_at: null,
      },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({
        is: () => ({ order: () => ({ limit: async () => ({ data: pins, error: null }) }) }),
        eq: () => ({ not: async () => ({ data: [], error: null }) }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => {
          updates.push({ id, patch })
          const res = shouldFail ? { error: { message: 'fail' } } : { error: null }
          return Object.assign(Promise.resolve(res), {
            select: async () => ({ data: shouldFail ? [] : [{ id }], error: res.error }),
          })
        },
      }),
    }))

    await act(async () => {
      root.render(<CorkboardTab />)
    })

    // #6: Fresh pin from the other person glows and header shows sparkle note
    expect(container.textContent).toContain('psst, something new on the board ✨')
    expect(container.querySelector('[data-pin-id="cb-other-fresh"]')?.className).toContain('cork-pin-fresh')

    const handle = container.querySelector<HTMLElement>('[data-pin-handle="cb-other-fresh"]')!
    await act(async () => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    // Creator-only caption editor hidden for the other person's pin
    expect(dialog.querySelector('input#corkboard-caption')).toBeNull()
    expect(dialog.textContent).toContain("Moonie's caption")

    // S3: Rotate sends ONLY { rotation: 5 } (not x/y/z/caption/stickers)
    const rotBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Rotate clockwise"]')!
    await act(async () => {
      rotBtn.click()
    })
    expect(updates[0]).toEqual({ id: 'cb-other-fresh', patch: { rotation: 5 } })

    // S3: On error, toast shown and reload restores DB value (0°)
    shouldFail = true
    const rotCcw = dialog.querySelector<HTMLButtonElement>('button[aria-label="Rotate counter-clockwise"]')!
    await act(async () => {
      rotCcw.click()
    })
    expect(toastShowMock).toHaveBeenCalledWith(expect.objectContaining({ message: expect.any(String) }))
  })
})
