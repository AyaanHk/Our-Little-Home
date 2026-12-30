import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, rpcMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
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
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock, rpc: rpcMock } }))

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
    rpcMock.mockReset()
    rpcMock.mockResolvedValue({ error: null })
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('groups wishes into corner-fanned occasion decks, confirms irreversible reveal, blocks javascript: links, and uses fulfillment approval RPCs', async () => {
    const freshIso = new Date(Date.now() - 60_000).toISOString()
    const inserts: Record<string, unknown>[] = []
    const updates: Array<{ target: string | string[]; patch: Record<string, unknown> }> = []
    const items = [
      { id: 'w1', created_at: freshIso, owner_id: 'me', title: 'Cozy slippers', link: 'https://example.com/slippers', note: null, occasion: 'Winter', revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w2', created_at: freshIso, owner_id: 'me', title: 'Wool beanie', link: null, note: null, occasion: 'Winter', revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w3', created_at: freshIso, owner_id: 'me', title: 'Fluffy scarf', link: null, note: null, occasion: 'Winter', revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w4', created_at: freshIso, owner_id: 'me', title: 'Anytime mug', link: null, note: null, occasion: null, revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w5', created_at: freshIso, owner_id: 'other', title: 'Matcha set', link: null, note: 'Ceremonial grade', occasion: 'Birthday', revealed: true, got_it: false, fulfill_requested_by: null },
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

    // Decks: Anytime first (1 -> 0 layers), Winter second (3 -> 2 layers)
    const decks = Array.from(container.querySelectorAll('.adventure-deck-wrap'))
    expect(decks).toHaveLength(2)
    expect(decks[0].getAttribute('data-deck-count')).toBe('1')
    expect(decks[0].querySelectorAll('.adventure-deck-layer')).toHaveLength(0)
    expect(decks[1].getAttribute('data-deck-count')).toBe('3')
    expect(decks[1].querySelectorAll('.adventure-deck-layer')).toHaveLength(2)
    expect(decks[1].textContent).not.toContain('Wool beanie')
    expect(container.textContent).not.toContain('Matcha set')

    // Click Winter deck -> opens popup Sheet with all 3 wishes and Reveal all button
    const winterDeckBtn = container.querySelector('button[aria-label="Open Winter wishes (3)"]') as HTMLButtonElement
    await act(async () => {
      winterDeckBtn.click()
    })
    const deckDialog = document.body.querySelector('[role="dialog"]')!
    expect(deckDialog.textContent).toContain('Cozy slippers')
    expect(deckDialog.textContent).toContain('Wool beanie')
    expect(deckDialog.textContent).toContain('Fluffy scarf')

    const revealAllBtn = Array.from(deckDialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reveal all for Winter'),
    )!
    await act(async () => {
      revealAllBtn.click()
    })
    expect(updates).toHaveLength(0)
    const confirmDialog = document.body.querySelector('[role="dialog"]')!
    expect(confirmDialog.textContent).toContain("can't be hidden or edited again")

    const confirmBtn = Array.from(confirmDialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Yes, reveal permanently'),
    )!
    await act(async () => {
      confirmBtn.click()
    })
    expect(updates[0]).toEqual({ target: ['w1', 'w2', 'w3'], patch: { revealed: true } })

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

    await act(async () => {
      setNativeValue(dialog.querySelector('#wish-link') as HTMLInputElement, 'https://example.com/tea')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts[0]).toMatchObject({ title: 'XSS test', link: 'https://example.com/tea', revealed: false })

    // Switch to Revealed for Me -> open Birthday deck -> Mark as fulfilled asks confirmation then calls request_wishlist_fulfill RPC
    const forMeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Revealed for Me'))!
    await act(async () => {
      forMeBtn.click()
    })
    const bdayDeckBtn = container.querySelector('button[aria-label="Open Birthday wishes (1)"]') as HTMLButtonElement
    await act(async () => {
      bdayDeckBtn.click()
    })
    const forMeSheet = document.body.querySelector('[role="dialog"]')!
    expect(forMeSheet.textContent).toContain('Matcha set')
    const markBtn = Array.from(forMeSheet.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mark as fulfilled'),
    )!
    await act(async () => {
      markBtn.click()
    })
    expect(rpcMock).not.toHaveBeenCalled()
    const sendApprovalBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) =>
      b.textContent?.includes('Send for approval'),
    )!
    await act(async () => {
      sendApprovalBtn.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('request_wishlist_fulfill', { p_item: 'w5' })
  })

  it('enforces 24h edit/delete windows, locks edits after reveal, and handles owner approve/decline + partner cancel', async () => {
    const now = Date.now()
    const freshIso = new Date(now - 60 * 60 * 1000).toISOString()
    const oldIso = new Date(now - 25 * 60 * 60 * 1000).toISOString()
    const items = [
      { id: 'fresh-priv', created_at: freshIso, owner_id: 'me', title: 'Fresh private', link: null, note: null, occasion: null, revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'fresh-rev', created_at: freshIso, owner_id: 'me', title: 'Fresh revealed', link: null, note: null, occasion: null, revealed: true, got_it: false, fulfill_requested_by: 'other' },
      { id: 'old-priv', created_at: oldIso, owner_id: 'me', title: 'Old private', link: null, note: null, occasion: null, revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'old-done', created_at: oldIso, owner_id: 'me', title: 'Old done', link: null, note: null, occasion: null, revealed: true, got_it: true, fulfill_requested_by: null },
      { id: 'p-wait', created_at: oldIso, owner_id: 'other', title: 'Partner waiting', link: null, note: null, occasion: null, revealed: true, got_it: false, fulfill_requested_by: 'me' },
      { id: 'p-done', created_at: oldIso, owner_id: 'other', title: 'Partner done', link: null, note: null, occasion: null, revealed: true, got_it: true, fulfill_requested_by: null },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: items, error: null }) }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }))

    await act(async () => {
      root.render(<SecretWishlistTab />)
    })

    // Open Anytime deck inside My Wishlist
    const anytimeDeck = container.querySelector('button[aria-label="Open Anytime wishes (4)"]') as HTMLButtonElement
    await act(async () => {
      anytimeDeck.click()
    })
    const sheet = document.body.querySelector('[role="dialog"]')!
    const cards = Array.from(sheet.querySelectorAll('article.wishlist-item-card'))
    expect(cards).toHaveLength(4)
    expect(sheet.textContent).not.toContain('Hide again')

    const btnLabels = (card: Element) => Array.from(card.querySelectorAll('button')).map((b) => b.textContent?.trim())
    expect(btnLabels(cards[0])).toEqual(['Reveal', 'Edit', 'Delete'])
    expect(btnLabels(cards[1])).toEqual(['Approve & complete ✓', 'Not yet'])
    // S-39: old unrevealed private wish remains editable & deletable until revealed
    expect(btnLabels(cards[2])).toEqual(['Reveal', 'Edit', 'Delete'])
    expect(btnLabels(cards[3])).toEqual([])
    expect(cards[3].textContent).toContain('Fulfilled ✓ 🎁')

    // Approve & complete opens irreversible confirmation Sheet before calling RPC
    const approveBtn = Array.from(cards[1].querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve & complete'),
    )!
    await act(async () => {
      approveBtn.click()
    })
    expect(rpcMock).not.toHaveBeenCalled()
    const yesComplete = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) =>
      b.textContent?.includes('Yes, mark fulfilled'),
    )!
    await act(async () => {
      yesComplete.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('respond_wishlist_fulfill', { p_item: 'fresh-rev', p_approve: true })
    expect(toastShowMock).toHaveBeenCalledWith({ message: 'Wish came true! 🎁💗' })

    // Switch to Revealed for Me -> open Anytime deck -> verify Cancel request and irreversible completed badge
    rpcMock.mockClear()
    const forMeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Revealed for Me'))!
    await act(async () => {
      forMeBtn.click()
    })
    const pDeck = container.querySelector('button[aria-label="Open Anytime wishes (2)"]') as HTMLButtonElement
    expect(container.textContent).toContain('New surprise unwrapped!')
    await act(async () => {
      pDeck.click()
    })
    const pSheet = document.body.querySelector('[role="dialog"]')!
    expect(pSheet.textContent).toContain('Saving your spot until Moonie confirms')
    expect(pSheet.textContent).toContain('Wish fulfilled ✓ 🎁')
    const cancelBtn = Array.from(pSheet.querySelectorAll('button')).find((b) => b.textContent === 'Cancel request')!
    await act(async () => {
      cancelBtn.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('respond_wishlist_fulfill', { p_item: 'p-wait', p_approve: false })
  })

  it('uses a dedicated NotesTab-style collapsible Filter card with dynamic occasions and status filter', async () => {
    const freshIso = new Date().toISOString()
    const items = [
      { id: 'w-ann', created_at: freshIso, owner_id: 'me', title: 'Silk scarf', link: null, note: null, occasion: 'Anniversary', revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w-any', created_at: freshIso, owner_id: 'me', title: 'Cozy socks', link: null, note: null, occasion: null, revealed: false, got_it: false, fulfill_requested_by: null },
      { id: 'w-eid', created_at: freshIso, owner_id: 'me', title: 'Perfume set', link: null, note: null, occasion: 'Eid', revealed: true, got_it: false, fulfill_requested_by: null },
    ]

    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: items, error: null }) }),
    }))

    await act(async () => {
      root.render(<SecretWishlistTab />)
    })

    const details = container.querySelector('details') as HTMLDetailsElement
    expect(details).not.toBeNull()
    const summary = details.querySelector('summary')!
    expect(summary.textContent).toContain('Filters')

    await act(async () => {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
    })

    const strip = details.querySelector('.wishlist-filter-strip')!
    expect(strip.textContent).toContain('Anytime (1)')
    expect(strip.textContent).toContain('Anniversary (1)')
    expect(strip.textContent).toContain('Eid (1)')

    // Selecting Eid switches to individual card view and updates Filters (1)
    const eidChip = Array.from(strip.querySelectorAll('button')).find((b) => b.textContent?.includes('Eid'))!
    await act(async () => {
      eidChip.click()
    })
    expect(summary.textContent).toContain('Filters (1)')
    expect(container.querySelectorAll('.adventure-deck-wrap')).toHaveLength(0)
    expect(container.textContent).toContain('Perfume set')
    expect(container.textContent).not.toContain('Cozy socks')

    // Clear filters restores decks
    const clearBtn = Array.from(details.querySelectorAll('button')).find((b) => b.textContent === 'Clear filters')!
    await act(async () => {
      clearBtn.click()
    })
    expect(container.querySelectorAll('.adventure-deck-wrap')).toHaveLength(3)
  })
})
