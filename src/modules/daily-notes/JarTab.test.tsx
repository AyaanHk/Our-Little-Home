import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ToastProvider } from '../../app/Toast'
import type { GratitudeRow, Note } from '../../lib/notes'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME_ID = 'user-me'
const OTHER_ID = 'user-other'

const { store } = vi.hoisted(() => ({
  store: {
    notes: [] as Pick<Note, 'id' | 'created_at' | 'author_id' | 'body' | 'kind' | 'deleted_at'>[],
    gratitude: [] as GratitudeRow[],
  },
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
    settings: null,
    refresh: async () => undefined,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    from: (table: string) => {
      if (table === 'notes') {
        const q = {
          select: () => q,
          eq: () => q,
          is: () => q,
          lt: () => q,
          order: () => q,
          limit: () => q,
          then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
            Promise.resolve({ data: store.notes, count: store.notes.length, error: null }).then(onFulfilled, onRejected),
        }
        return q
      }
      if (table === 'gratitude_items') {
        const q = {
          select: () => q,
          is: () => q,
          lt: () => q,
          order: () => q,
          limit: () => q,
          then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
            Promise.resolve({ data: store.gratitude, count: store.gratitude.length, error: null }).then(
              onFulfilled,
              onRejected,
            ),
        }
        return q
      }
      throw new Error(`Unexpected table: ${table}`)
    },
  },
}))

import { JarTab, isLongJarNote } from './JarTab'

describe('isLongJarNote', () => {
  it('flags long bodies or multi-line notes while keeping short thank-yous compact', () => {
    expect(isLongJarNote('Thank you for making tea today!')).toBe(false)
    expect(isLongJarNote('H'.repeat(300))).toBe(true)
    expect(isLongJarNote('line 1\nline 2\nline 3\nline 4')).toBe(true)
  })
})

describe('JarTab jar shapes and memory slip overflow handling', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    store.notes = []
    store.gratitude = []
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  async function renderJar() {
    await act(async () => {
      root.render(
        <ToastProvider>
          <JarTab />
        </ToastProvider>,
      )
    })
  }

  it('uses 🎀 for sweet notes in the jar while keeping the 4-point star for thank-yous and heart for love notes', async () => {
    store.notes = [
      {
        id: 'sweet-1',
        created_at: '2026-12-10T10:00:00Z',
        author_id: ME_ID,
        kind: 'sweet',
        body: 'You smiled at the puppy',
        deleted_at: null,
      },
    ]
    store.gratitude = [
      {
        id: 'thanks-1',
        created_at: '2026-12-10T09:00:00Z',
        author_id: ME_ID,
        kind: 'gratitude',
        body: 'Thank you for checking in',
        source_note_id: null,
      },
      {
        id: 'love-1',
        created_at: '2026-12-10T08:00:00Z',
        author_id: OTHER_ID,
        kind: 'love',
        body: 'Being my favorite calm',
        source_note_id: null,
      },
    ]

    await renderJar()

    const ribbons = container.querySelectorAll('svg text[data-jar-shape="ribbon"]')
    expect(ribbons).toHaveLength(1)
    expect(ribbons[0].textContent).toBe('🎀')

    const stars4 = container.querySelectorAll('svg polygon[data-jar-shape="star4"]')
    expect(stars4).toHaveLength(1)
    expect(stars4[0].getAttribute('points')).toBe('0,-9 2.6,-2.6 9,0 2.6,2.6 0,9 -2.6,2.6 -9,0 -2.6,-2.6')

    // Ensure no 5-pointed star polygon remains in the jar SVG
    const allPolygons = container.querySelectorAll('svg polygon')
    expect(allPolygons).toHaveLength(1)

    const hearts = container.querySelectorAll('svg path[data-jar-shape="heart"]')
    expect(hearts).toHaveLength(1)
  })

  it('keeps short memories compact without a Read full note button', async () => {
    store.gratitude = [
      {
        id: 'thanks-short',
        created_at: '2026-12-10T09:00:00Z',
        author_id: ME_ID,
        kind: 'gratitude',
        body: 'Thank you for bringing me warm tea',
        source_note_id: null,
      },
    ]

    await renderJar()

    const pullBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pull out a memory'),
    )
    expect(pullBtn).toBeDefined()
    await act(async () => {
      pullBtn!.click()
    })

    const slipP = container.querySelector('[aria-live="polite"] p.font-hand')
    expect(slipP).not.toBeNull()
    expect(slipP?.textContent).toContain('Thank you for bringing me warm tea')
    expect(slipP?.className).toContain('[overflow-wrap:anywhere]')
    expect(slipP?.className).toContain('line-clamp-4')
    expect(slipP?.className).toContain('w-full')
    expect(container.textContent).not.toContain('Read full note')
  })

  it('clamps long unbroken notes cleanly inside the slip and opens the full note in Sheet on click', async () => {
    const longHs = 'H'.repeat(300)
    store.notes = [
      {
        id: 'sweet-long',
        created_at: '2026-12-10T10:00:00Z',
        author_id: ME_ID,
        kind: 'sweet',
        body: longHs,
        deleted_at: null,
      },
    ]

    await renderJar()

    const pullBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pull out a memory'),
    )
    await act(async () => {
      pullBtn!.click()
    })

    const slipCard = container.querySelector<HTMLDivElement>('[aria-live="polite"] > div')
    expect(slipCard?.className).toContain('overflow-hidden')
    expect(slipCard?.className).toContain('min-w-0')

    const readBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Read full note')
    expect(readBtn).toBeDefined()

    // Clicking "Read full note" opens the full memory in Sheet
    await act(async () => {
      readBtn!.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain(longHs)
    expect(dialog?.querySelector('p')?.className).toContain('[overflow-wrap:anywhere]')

    // Close via Escape
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Clicking the slip card itself also opens the full note Sheet
    await act(async () => {
      slipCard!.click()
    })
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(longHs)
  })

  it('cycles through all jar items when there is 1 old note plus newer notes instead of getting stuck', async () => {
    store.notes = [
      {
        id: 'old-note',
        created_at: '2025-12-01T10:00:00Z',
        author_id: ME_ID,
        kind: 'sweet',
        body: 'Oldest memory',
        deleted_at: null,
      },
    ]
    store.gratitude = [
      {
        id: 'new-1',
        created_at: new Date().toISOString(),
        author_id: ME_ID,
        kind: 'gratitude',
        body: 'New thank you one',
        source_note_id: null,
      },
      {
        id: 'new-2',
        created_at: new Date().toISOString(),
        author_id: OTHER_ID,
        kind: 'love',
        body: 'New love note two',
        source_note_id: null,
      },
    ]

    await renderJar()

    const pullBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pull out a memory'),
    )!

    const seen = new Set<string>()
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        pullBtn.click()
      })
      const text = container.querySelector('[aria-live="polite"] p.font-hand')?.textContent ?? ''
      seen.add(text)
    }

    expect(seen.size).toBe(3)
    expect(seen.has('“Oldest memory”')).toBe(true)
    expect(seen.has('“New thank you one”')).toBe(true)
    expect(seen.has('“New love note two”')).toBe(true)
  })
})
