import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b', first_login_at: null, names_chosen: true },
    settings: null,
  }),
}))
vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: vi.fn(), tableTicks: {} }),
  useRealtimeTables: () => undefined,
}))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
    storage: {
      from: () => ({
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/mem.webp' }, error: null })),
      }),
    },
  },
}))

import { OnThisDayTab } from './OnThisDayTab'

function makeSelectQuery(rows: unknown[]) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    is: () => q,
    limit: async () => ({ data: rows, error: null }),
  }
  return q
}

describe('OnThisDayTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('groups matching notes and timeline milestones as cards and excludes daily selfies and daily questions', async () => {
    const queriedTables: string[] = []
    fromMock.mockImplementation((table: string) => {
      queriedTables.push(table)
      if (table === 'notes') {
        return makeSelectQuery([
          { id: 'n1', author_id: 'other', created_at: '2026-09-20T09:00:00Z', kind: 'sweet', body: 'You made my morning!', photo_path: null },
        ])
      }
      if (table === 'timeline_events') {
        return makeSelectQuery([
          { id: 't1', created_by: 'me', title: 'Winter fair', event_date: '2025-12-20', emoji: '🎡', description: 'Hot chocolate', photo_path: null },
        ])
      }
      return makeSelectQuery([])
    })

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    // Only notes and timeline_events are queried (never daily selfies or daily questions)
    expect(queriedTables.sort()).toEqual(['notes', 'timeline_events'])
    expect(container.querySelectorAll('.grid article.on-this-day-memory-card')).toHaveLength(2)

    expect(container.textContent).toContain('Sweet little echoes from every 20th across months and years gone by.')
    expect(container.textContent).toContain('1 year ago')
    expect(container.textContent).toContain('3 months ago')
    expect(container.textContent).toContain('Winter fair')
    expect(container.textContent).toContain('Hot chocolate')
    expect(container.textContent).toContain('You made my morning!')
    expect(container.textContent).not.toContain('Daily selfie')
    expect(container.textContent).not.toContain('Question of the day')
  })

  it('collapses long or photo-attached cards with Photo attached + Tap to expand and toggles cleanly', async () => {
    const longBody = 'Sweet memory '.repeat(22).trim()
    fromMock.mockImplementation((table: string) => {
      if (table === 'notes') {
        return makeSelectQuery([
          {
            id: 'n-long',
            author_id: 'other',
            created_at: '2025-12-20T09:00:00Z',
            kind: 'sweet',
            body: longBody,
            photo_path: 'notes/other/pic.webp',
          },
        ])
      }
      if (table === 'timeline_events') {
        return makeSelectQuery([
          {
            id: 't-short',
            created_by: 'me',
            title: 'Short milestone',
            event_date: '2025-12-20',
            emoji: '✨',
            description: 'Tiny note',
            photo_path: null,
          },
        ])
      }
      return makeSelectQuery([])
    })

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    const grid = container.querySelector('.grid')
    expect(grid?.className).toContain('items-start')

    const cards = Array.from(container.querySelectorAll('article.on-this-day-memory-card'))
    expect(cards).toHaveLength(2)

    const longCard = cards.find((c) => c.textContent?.includes('Sweet memory'))!
    const shortCard = cards.find((c) => c.textContent?.includes('Short milestone'))!

    // Short text-only milestone stays expanded with no toggle
    expect(shortCard.textContent).not.toContain('Tap to expand')
    expect(shortCard.querySelector('[aria-label="Photo attached"]')).toBeNull()

    // Long note with photo starts collapsed
    expect(longCard.querySelector('p')?.className).toContain('note-body-clamped')
    expect(longCard.querySelector('img[data-path]')).toBeNull()
    expect(longCard.querySelector('[aria-label="Photo attached"]')).not.toBeNull()
    const expandBtn = Array.from(longCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tap to expand'),
    )!
    expect(expandBtn).toBeDefined()

    // Expanding reveals full text & photo and hides badge
    await act(async () => {
      expandBtn.click()
    })
    expect(longCard.querySelector('p')?.className).not.toContain('note-body-clamped')
    expect(longCard.querySelector('img[data-path]')?.getAttribute('data-path')).toBe('notes/other/pic.webp')
    expect(longCard.querySelector('[aria-label="Photo attached"]')).toBeNull()
    expect(longCard.textContent).toContain('Show less')

    // Collapsing hides photo and restores badge + clamp
    const collapseBtn = Array.from(longCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show less'),
    )!
    await act(async () => {
      collapseBtn.click()
    })
    expect(longCard.querySelector('p')?.className).toContain('note-body-clamped')
    expect(longCard.querySelector('img[data-path]')).toBeNull()
    expect(longCard.querySelector('[aria-label="Photo attached"]')).not.toBeNull()
  })

  it('shows a cozy EmptyState when no historical memories match today', async () => {
    fromMock.mockImplementation(() => makeSelectQuery([]))

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    expect(container.textContent).toContain("Quiet skies for today's date")
    expect(container.textContent).toContain('Biscuit checked every past 20th')
    expect(container.textContent).not.toContain('selfie')
  })
})
