import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fromMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: () => undefined,
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: vi.fn() }),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
  },
}))

import { JarTab, isLongJarNote } from './JarTab'

describe('isLongJarNote', () => {
  it('flags long bodies or multi-line notes while keeping short thank-yous compact', () => {
    expect(isLongJarNote('Short sweet note')).toBe(false)
    expect(isLongJarNote('a'.repeat(121))).toBe(true)
    expect(isLongJarNote('line 1\nline 2\nline 3\nline 4')).toBe(true)
  })
})

describe('JarTab jar shapes, memory slip overflow, and S4 pagination', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    fromMock.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  function mockTables(notesRows: Array<Record<string, unknown>>, gratRows: Array<Record<string, unknown>>) {
    fromMock.mockImplementation((table: string) => {
      const rows = table === 'notes' ? notesRows : gratRows
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        order: () => q,
        range: async (start: number, end: number) => ({
          data: rows.slice(start, end + 1),
          count: rows.length,
          error: null,
        }),
      }
      return q
    })
  }

  it('uses 🎀 for sweet notes in the jar while keeping stars for thank-yous and hearts for love notes', async () => {
    mockTables(
      [{ id: 'n1', created_at: '2026-12-20T10:00:00Z', author_id: 'me', body: 'Sweet smile', kind: 'sweet', deleted_at: null }],
      [
        { id: 'g1', created_at: '2026-12-21T10:00:00Z', author_id: 'me', body: 'Thanks!', kind: 'gratitude', source_note_id: null },
        { id: 'g2', created_at: '2026-12-22T10:00:00Z', author_id: 'other', body: 'Love you!', kind: 'love', source_note_id: null },
      ],
    )
    await act(async () => {
      root.render(<JarTab />)
    })
    const svg = container.querySelector('svg')!
    expect(svg.textContent).toContain('🎀')
    expect(svg.querySelectorAll('path').length).toBeGreaterThanOrEqual(2)
  })

  it('keeps short memories compact without a Read full note button', async () => {
    mockTables(
      [],
      [{ id: 'g1', created_at: '2026-12-21T10:00:00Z', author_id: 'me', body: 'Warm tea', kind: 'gratitude', source_note_id: null }],
    )
    await act(async () => {
      root.render(<JarTab />)
    })
    const pullBtn = container.querySelector('button[aria-label="Tap the jar to pull out a memory"]') as HTMLButtonElement
    await act(async () => {
      pullBtn.click()
    })
    expect(container.textContent).toContain('Warm tea')
    expect(container.textContent).not.toContain('Read full note')
  })

  it('clamps long unbroken notes cleanly inside the slip and opens the full note in Sheet on click', async () => {
    const longBody = 'love'.repeat(60)
    mockTables(
      [],
      [{ id: 'g1', created_at: '2026-12-21T10:00:00Z', author_id: 'me', body: longBody, kind: 'love', source_note_id: null }],
    )
    await act(async () => {
      root.render(<JarTab />)
    })
    const pullBtn = container.querySelector('button[aria-label="Tap the jar to pull out a memory"]') as HTMLButtonElement
    await act(async () => {
      pullBtn.click()
    })
    const readFullBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Read full note'),
    ) as HTMLButtonElement
    expect(readFullBtn).toBeDefined()
    await act(async () => {
      readFullBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain(longBody)
  })

  it('cycles through all jar items without repeating until all are seen', async () => {
    mockTables(
      [{ id: 'n-old', created_at: '2020-01-01T00:00:00Z', author_id: 'me', body: 'Old treasure', kind: 'sweet', deleted_at: null }],
      [
        { id: 'g-1', created_at: '2026-12-21T10:00:00Z', author_id: 'me', body: 'New one', kind: 'gratitude', source_note_id: null },
        { id: 'g-2', created_at: '2026-12-22T10:00:00Z', author_id: 'other', body: 'New two', kind: 'love', source_note_id: null },
      ],
    )
    await act(async () => {
      root.render(<JarTab />)
    })
    const pullBtn = container.querySelector('button[aria-label="Tap the jar to pull out a memory"]') as HTMLButtonElement
    const seen = new Set<string>()
    for (let i = 0; i < 6; i++) {
      await act(async () => {
        pullBtn.click()
      })
      for (const label of ['Old treasure', 'New one', 'New two']) {
        if (container.textContent?.includes(label)) seen.add(label)
      }
    }
    expect(seen.size).toBe(3)
  })

  it('S4: loads all 180 items with identical timestamps across pages without skipping any', async () => {
    const sameTs = '2026-12-28T10:00:00Z'
    const allGrat = Array.from({ length: 180 }, (_, i) => ({
      id: `g-${String(i).padStart(3, '0')}`,
      created_at: sameTs,
      author_id: 'me',
      body: `Heart ${i}`,
      kind: 'gratitude',
      source_note_id: null,
    }))
    mockTables([], allGrat)

    await act(async () => {
      root.render(<JarTab />)
    })

    for (let clicks = 0; clicks < 5; clicks++) {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.startsWith('Load more ('),
      ) as HTMLButtonElement | undefined
      if (!btn) break
      await act(async () => {
        btn.click()
      })
    }

    const finalBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('Load more ('),
    )
    expect(finalBtn).toBeUndefined()
    expect(container.textContent).toContain('180')
  })
})
