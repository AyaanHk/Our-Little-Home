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

  it('keeps wishes private by default, blocks javascript: links, reveals individually & by occasion, and updates only got_it for other', async () => {
    const inserts: Record<string, unknown>[] = []
    const updates: Array<{ target: string | string[]; patch: Record<string, unknown> }> = []
    const items = [
      { id: 'w1', created_at: 't1', owner_id: 'me', title: 'Cozy slippers', link: 'https://example.com/slippers', note: null, occasion: 'Winter', revealed: false, got_it: false },
      { id: 'w2', created_at: 't2', owner_id: 'me', title: 'Wool beanie', link: null, note: null, occasion: 'Winter', revealed: false, got_it: false },
      { id: 'w3', created_at: 't3', owner_id: 'other', title: 'Matcha set', link: null, note: 'Ceremonial grade', occasion: 'Birthday', revealed: true, got_it: false },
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

    // Reveal all for Winter batch
    const revealAllBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Reveal all for Winter'))!
    await act(async () => {
      revealAllBtn.click()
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
})
