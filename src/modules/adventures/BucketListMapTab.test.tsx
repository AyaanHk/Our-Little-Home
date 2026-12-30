import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, storageRemoveMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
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
  return { ...actual, sendPushNotice: vi.fn(async () => undefined) }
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

import { BucketListMapTab } from './BucketListMapTab'

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('BucketListMapTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
    storageRemoveMock.mockClear()
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders SVG world map + pins, filters, adds from city preset, stamps visited, and guards storage delete with select(id)', async () => {
    const inserts: Record<string, unknown>[] = []
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    let deleteReturnsRow = false
    const places = [
      { id: 'b1', created_at: 't1', created_by: 'me', title: 'Istanbul', lat: 41.0082, lng: 28.9784, status: 'visited', visited_on: '2026-05-01', note: 'Bosporus ferry', photo_path: 'bucket/me/ist.webp' },
      { id: 'b2', created_at: 't2', created_by: 'other', title: 'Reykjavik', lat: 64.1466, lng: -21.9426, status: 'dreaming', visited_on: null, note: 'Aurora sky https://example.com/aurora', photo_path: null },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: places, error: null }) }),
      insert: (row: Record<string, unknown>) => {
        inserts.push(row)
        return { select: () => ({ single: async () => ({ data: { id: 'b-new' }, error: null }) }) }
      },
      update: (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: string) => {
          updates.push({ id, patch })
          return { error: null }
        },
      }),
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: deleteReturnsRow ? [{ id: 'b1' }] : [], error: null }),
        }),
      }),
    }))

    await act(async () => {
      root.render(<MemoryRouter><BucketListMapTab /></MemoryRouter>)
    })

    expect(container.querySelector('svg[aria-label="Pastel world map of bucket list places"]')).not.toBeNull()
    expect(container.textContent).toContain('1 visited · 1 dreaming')
    expect(container.textContent).toContain('VISITED · ISTANBUL')
    expect(container.textContent).toContain('Istanbul')
    expect(container.textContent).toContain('Reykjavik')
    // All view shows 2 stacked decks (Visited & Dreaming) instead of flat cards
    const visitedDeckBtn = container.querySelector('button[aria-label="Open Visited places (1)"]') as HTMLButtonElement
    const dreamingDeckBtn = container.querySelector('button[aria-label="Open Dreaming places (1)"]') as HTMLButtonElement
    expect(visitedDeckBtn).not.toBeNull()
    expect(dreamingDeckBtn).not.toBeNull()
    expect(container.querySelectorAll('article')).toHaveLength(0)

    // Opening Dreaming deck popup displays the place card & clickable link
    await act(async () => {
      dreamingDeckBtn.click()
    })
    const dreamingSheet = document.body.querySelector('[role="dialog"]')!
    expect(dreamingSheet.querySelector('.bucket-deck-list')).not.toBeNull()
    expect(dreamingSheet.querySelector('a[href="https://example.com/aurora"]')).not.toBeNull()
    expect(Array.from(dreamingSheet.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Edit')).toBe(false)

    // Filter to Dreaming only -> shows flat cards directly without decks
    const dreamingBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Dreaming ('))!
    await act(async () => {
      dreamingBtn.click()
    })
    expect(container.querySelector('button[aria-label^="Open Dreaming places"]')).toBeNull()
    expect(container.textContent).toContain('Reykjavik')
    expect(container.textContent).not.toContain('Bosporus ferry')

    // Stamp Reykjavik visited
    const stampBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Stamp visited'))!
    await act(async () => {
      stampBtn.click()
    })
    expect(updates.some((u) => u.id === 'b2' && u.patch.status === 'visited')).toBe(true)

    // Switch back to All -> open Visited deck popup and test C2 storage guard (no row returned -> no storage remove)
    const allBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.startsWith('All ('))!
    await act(async () => {
      allBtn.click()
    })
    await act(async () => {
      (container.querySelector('button[aria-label="Open Visited places (1)"]') as HTMLButtonElement).click()
    })
    const visitedSheet = document.body.querySelector('[role="dialog"]')!
    const delBtn = visitedSheet.querySelector('button[aria-label="Delete Istanbul"]') as HTMLButtonElement
    await act(async () => {
      delBtn.click()
    })
    expect(storageRemoveMock).not.toHaveBeenCalled()
    let confirmGroup = visitedSheet.querySelector('[aria-label="Confirm delete Istanbul"]')!
    await act(async () => {
      Array.from(confirmGroup.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Delete')!.click()
    })
    expect(storageRemoveMock).not.toHaveBeenCalled()

    // When DB delete returns a row -> storage file IS removed after confirm
    deleteReturnsRow = true
    await act(async () => {
      (visitedSheet.querySelector('button[aria-label="Delete Istanbul"]') as HTMLButtonElement).click()
    })
    confirmGroup = visitedSheet.querySelector('[aria-label="Confirm delete Istanbul"]')!
    await act(async () => {
      Array.from(confirmGroup.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Delete')!.click()
    })
    expect(storageRemoveMock).toHaveBeenCalledWith(['bucket/me/ist.webp'])

    // Add place using city preset lookup
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Add place'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    const searchInput = dialog.querySelector('#bucket-city-search') as HTMLInputElement
    await act(async () => {
      setNativeValue(searchInput, 'kyoto')
    })
    const kyotoPreset = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes('Kyoto, Japan'))!
    await act(async () => {
      kyotoPreset.click()
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts[0]).toMatchObject({ title: 'Kyoto', lat: 35.0116, lng: 135.7681, status: 'dreaming' })
  })

  it('auto-fills the nearest place name when tapping the map to place a pin', async () => {
    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: [], error: null }) }),
    }))

    await act(async () => {
      root.render(<MemoryRouter><BucketListMapTab /></MemoryRouter>)
    })

    const tapBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tap map to place'),
    )!
    await act(async () => {
      tapBtn.click()
    })

    const svg = container.querySelector('svg[aria-label="Pastel world map of bucket list places"]') as SVGSVGElement
    Object.defineProperty(svg, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500 }),
    })

    // Bali (-8.3405, 115.092) -> x = ((115.092 + 180) / 360) * 1000 ≈ 819.7, y = ((90 + 8.3405) / 180) * 500 ≈ 273.2
    await act(async () => {
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 820, clientY: 273 }))
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    const titleInput = dialog.querySelector('#bucket-title') as HTMLInputElement
    expect(titleInput.value).toBe('Bali')
  })

  it('scrolls to the map and renders a teardrop location marker when clicking Locate', async () => {
    const places = [
      { id: 'b1', created_at: 't1', created_by: 'me', title: 'Istanbul', lat: 41.0082, lng: 28.9784, status: 'visited', visited_on: '2026-05-01', note: 'Bosporus ferry', photo_path: null },
      { id: 'b2', created_at: 't2', created_by: 'other', title: 'Reykjavik', lat: 64.1466, lng: -21.9426, status: 'dreaming', visited_on: null, note: null, photo_path: null },
    ]
    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: places, error: null }) }),
    }))

    const origScrollIntoView = HTMLElement.prototype.scrollIntoView
    const origRaf = window.requestAnimationFrame
    const scrollSpy = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollSpy
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    }

    try {
      await act(async () => {
        root.render(<MemoryRouter><BucketListMapTab /></MemoryRouter>)
      })

      expect(container.querySelector('[data-pin-marker="teardrop"]')).toBeNull()
      expect(Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Edit')).toBe(false)

      const mapWrap = container.querySelector('.bucket-map-wrap')!
      // Open Visited deck popup in All view -> clicking Locate closes the popup, scrolls to map, and shows teardrop pin
      const visitedDeckBtn = container.querySelector('button[aria-label="Open Visited places (1)"]') as HTMLButtonElement
      await act(async () => {
        visitedDeckBtn.click()
      })
      const deckDialog = document.body.querySelector('[role="dialog"]')!
      const locateBtn = Array.from(deckDialog.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Locate')!
      await act(async () => {
        locateBtn.click()
      })

      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
      expect(container.querySelector('[data-pin-marker="teardrop"]')).not.toBeNull()
      expect(scrollSpy).toHaveBeenCalledTimes(1)
      expect(scrollSpy.mock.instances[0]).toBe(mapWrap)

      const clearBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Clear pin')!
      await act(async () => {
        clearBtn.click()
      })
      expect(container.querySelector('[data-pin-marker="teardrop"]')).toBeNull()
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView
      window.requestAnimationFrame = origRaf
    }
  })

  it('renders 3-card fan layers on decks with 3+ places in All view', async () => {
    const places = [
      { id: 'd1', created_at: 't1', created_by: 'me', title: 'Bali', lat: -8.34, lng: 115.09, status: 'dreaming', visited_on: null, note: null, photo_path: null },
      { id: 'd2', created_at: 't2', created_by: 'me', title: 'Paris', lat: 48.85, lng: 2.35, status: 'dreaming', visited_on: null, note: null, photo_path: null },
      { id: 'd3', created_at: 't3', created_by: 'me', title: 'Dubai', lat: 25.2, lng: 55.27, status: 'dreaming', visited_on: null, note: null, photo_path: null },
    ]
    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: places, error: null }) }),
    }))

    await act(async () => {
      root.render(<MemoryRouter><BucketListMapTab /></MemoryRouter>)
    })

    const deckWrap = container.querySelector('.adventure-deck-wrap[data-deck-count="3"]')!
    expect(deckWrap).not.toBeNull()
    expect(deckWrap.querySelector('.adventure-deck-layer-1')).not.toBeNull()
    expect(deckWrap.querySelector('.adventure-deck-layer-2')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Open Visited places"]')).toBeNull()
  })
})
