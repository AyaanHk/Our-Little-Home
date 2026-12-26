import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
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
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock } }))

import { SecretWishlistTab } from './SecretWishlistTab'

function setNativeValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('SecretWishlistTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('keeps wishes private by default, confirms irreversible reveal, blocks javascript: links, and updates only got_it for other', async () => {
    const now = Date.now()
    const freshIso = new Date(now - 60_000).toISOString()
    const inserts: Record<string, unknown>[] = []
    const updates: Array<{ target: string | string[]; patch: Record<string, unknown> }> = []
    const items = [
      { id: 'w1', created_at: freshIso, owner_id: 'me', title: 'Cozy slippers', link: 'https://example.com/slippers', note: null, occasion: 'Winter', revealed: false, got_it: false },
      { id: 'w2', created_at: freshIso, owner_id: 'me', title: 'Wool beanie', link: null, note: null, occasion: 'Winter', revealed: false, got_it: false },
      { id: 'w3', created_at: freshIso, owner_id: 'other', title: 'Matcha set', link: null, note: 'Ceremonial grade', occasion: 'Birthday', revealed: true, got_it: false },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: items, error: null }) }),
      insert: async (row: Record<string, unknown>) => {
        inserts.push(row)
        return { error: null }
      },
      update: (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: string) => {
          updates.push({ target: id, patch })
          return { error: null }
        },
        in: async (_c: string, ids: string[]) => {
          updates.push({ target: ids, patch })
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<SecretWishlistTab />)
    })

    expect(container.textContent).toContain('Cozy slippers')
    expect(container.textContent).toContain('Private 🤫')
    expect(container.textContent).not.toContain('Matcha set')

    // Reveal all for Winter opens confirmation Sheet first (no DB write yet)
    const revealAllBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Reveal all for Winter'))!
    await act(async () => {
      revealAllBtn.click()
    })
    expect(updates).toHaveLength(0)
    const confirmDialog = document.body.querySelector('[role="dialog"]')!
    expect(confirmDialog.textContent).toContain("can't be hidden or edited again")

    // Confirming reveals permanently
    const confirmBtn = Array.from(confirmDialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Yes, reveal permanently'),
    )!
    await act(async () => {
      confirmBtn.click()
    })
    expect(updates[0]).toEqual({ target: ['w1', 'w2'], patch: { revealed: true } })

    // Add item blocks javascript: URL
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Add wish'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    await act(async () => {
      setNativeValue(dialog.querySelector('#wish-title') as HTMLInputElement, 'XSS test')
      setNativeValue(dialog.querySelector('#wish-link') as HTMLInputElement, 'javascript:alert(1)')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(dialog.textContent).toContain('Links must start with http:// or https://.')
    expect(inserts).toHaveLength(0)

    // Safe https URL succeeds with revealed: false
    await act(async () => {
      setNativeValue(dialog.querySelector('#wish-link') as HTMLInputElement, 'https://example.com/tea')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts[0]).toMatchObject({ title: 'XSS test', link: 'https://example.com/tea', revealed: false })

    // Switch to Revealed for Me -> toggle got_it only
    const forMeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Revealed for Me'))!
    await act(async () => {
      forMeBtn.click()
    })
    expect(container.textContent).toContain('Matcha set')
    const gotItBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Got it / done'))!
    await act(async () => {
      gotItBtn.click()
    })
    expect(updates[1]).toEqual({ target: 'w3', patch: { got_it: true } })
  })

  it('enforces 24h edit/delete windows, locks edits after reveal, and removes Hide again', async () => {
    const now = Date.now()
    const freshIso = new Date(now - 60 * 60 * 1000).toISOString()
    const oldIso = new Date(now - 25 * 60 * 60 * 1000).toISOString()
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const items = [
      { id: 'fresh-priv', created_at: freshIso, owner_id: 'me', title: 'Fresh private', link: null, note: null, occasion: null, revealed: false, got_it: false },
      { id: 'fresh-rev', created_at: freshIso, owner_id: 'me', title: 'Fresh revealed', link: null, note: null, occasion: null, revealed: true, got_it: false },
      { id: 'old-priv', created_at: oldIso, owner_id: 'me', title: 'Old private', link: null, note: null, occasion: null, revealed: false, got_it: false },
      { id: 'old-rev', created_at: oldIso, owner_id: 'me', title: 'Old revealed', link: null, note: null, occasion: null, revealed: true, got_it: false },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: items, error: null }) }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: string) => {
          updates.push({ id, patch })
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<SecretWishlistTab />)
    })

    const cards = Array.from(container.querySelectorAll('article.card'))
    expect(cards).toHaveLength(4)
    expect(container.textContent).not.toContain('Hide again')

    const btnLabels = (card: Element) => Array.from(card.querySelectorAll('button')).map((b) => b.textContent?.trim())

    // Fresh private: Reveal, Edit, Delete all visible
    expect(btnLabels(cards[0])).toEqual(['Reveal', 'Edit', 'Delete'])

    // Fresh revealed: NO Reveal/Hide, NO Edit, Delete still visible (<24h)
    expect(btnLabels(cards[1])).toEqual(['Delete'])

    // Old private (>24h): Reveal still visible, NO Edit, NO Delete
    expect(btnLabels(cards[2])).toEqual(['Reveal'])

    // Old revealed (>24h): NO Reveal/Hide, NO Edit, NO Delete
    expect(btnLabels(cards[3])).toEqual([])

    // Clicking single Reveal on >24h private wish asks confirmation, Cancel keeps secret, Confirm reveals
    const oldRevealBtn = Array.from(cards[2].querySelectorAll('button')).find((b) => b.textContent === 'Reveal')!
    await act(async () => {
      oldRevealBtn.click()
    })
    const keepBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent === 'Keep secret')!
    await act(async () => {
      keepBtn.click()
    })
    expect(updates).toHaveLength(0)

    await act(async () => {
      oldRevealBtn.click()
    })
    const yesBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) =>
      b.textContent?.includes('Yes, reveal permanently'),
    )!
    await act(async () => {
      yesBtn.click()
    })
    expect(updates).toEqual([{ id: 'old-priv', patch: { revealed: true } }])
  })

  it('shows Anytime wishes first and dynamically filters occasions via the Filter icon', async () => {
    const freshIso = new Date().toISOString()
    const items = [
      { id: 'w-ann', created_at: freshIso, owner_id: 'me', title: 'Silk scarf', link: null, note: null, occasion: 'Anniversary', revealed: false, got_it: false },
      { id: 'w-any', created_at: freshIso, owner_id: 'me', title: 'Cozy socks', link: null, note: null, occasion: null, revealed: false, got_it: false },
      { id: 'w-eid', created_at: freshIso, owner_id: 'me', title: 'Perfume set', link: null, note: null, occasion: 'Eid', revealed: false, got_it: false },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: items, error: null }) }),
    }))

    await act(async () => {
      root.render(<SecretWishlistTab />)
    })

    // Anytime heading appears before Anniversary and Eid
    const headings = Array.from(container.querySelectorAll('section h3')).map((h) => h.textContent?.trim())
    expect(headings).toEqual(['✨ Anytime', '🎀 Anniversary', '🎀 Eid'])

    // Open dynamic filter bar via Filter button
    const filterBtn = container.querySelector('button[aria-label="Filter wishes by occasion"]') as HTMLButtonElement
    expect(filterBtn).not.toBeNull()
    await act(async () => {
      filterBtn.click()
    })

    const strip = container.querySelector('.wishlist-filter-strip')!
    expect(strip.textContent).toContain('Anytime (1)')
    expect(strip.textContent).toContain('Anniversary (1)')
    expect(strip.textContent).toContain('Eid (1)')

    // Filter to Eid only
    const eidChip = Array.from(strip.querySelectorAll('button')).find((b) => b.textContent?.includes('Eid'))!
    await act(async () => {
      eidChip.click()
    })
    expect(container.textContent).toContain('Perfume set')
    expect(container.textContent).not.toContain('Cozy socks')
    expect(container.textContent).not.toContain('Silk scarf')
  })
})
