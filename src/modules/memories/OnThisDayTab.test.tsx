import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fromMock, rpcMock, toastShowMock, pushMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
  toastShowMock: vi.fn(),
  pushMock: vi.fn(async () => undefined),
}))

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
vi.mock('../../app/Toast', () => ({ useToast: () => ({ show: toastShowMock }) }))
vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return { ...actual, sendPushNotice: pushMock }
})
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
    rpc: rpcMock,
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
    rpcMock.mockReset()
    toastShowMock.mockClear()
    pushMock.mockClear()
    rpcMock.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'missing rpc' } })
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

    expect(container.textContent).toContain('Our first echo is still growing 🌱')
    expect(container.textContent).toContain('Check back next month')
    expect(container.textContent).not.toContain('selfie')
  })

  it('uses the unified on_this_day_memories RPC when deployed (S1) and sends a hug from a memory (#7)', async () => {
    const inserts: Array<Record<string, unknown>> = []
    rpcMock.mockResolvedValueOnce({
      data: [
        {
          id: 'timeline-rpc-1',
          kind: 'timeline',
          note_kind: null,
          memory_date: '2025-12-20',
          author_id: 'other',
          title: 'First snow walk',
          body: 'Cold hands, warm tea',
          emoji: '❄️',
          photo_path: null,
        },
        {
          id: 'note-rpc-2',
          kind: 'note',
          note_kind: 'wish',
          memory_date: '2026-11-20',
          author_id: 'me',
          title: 'Little wish',
          body: 'Bake brownies together',
          emoji: null,
          photo_path: null,
        },
      ],
      error: null,
    })
    fromMock.mockImplementation((table: string) => ({
      insert: async (payload: Record<string, unknown>) => {
        if (table === 'feelings') inserts.push(payload)
        return { error: null }
      },
    }))

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    expect(rpcMock).toHaveBeenCalledWith('on_this_day_memories', { p_day: '2026-12-20', p_tz: 'UTC' })
    expect(fromMock).not.toHaveBeenCalled()
    expect(container.textContent).toContain('First snow walk')
    expect(container.textContent).toContain('Bake brownies together')
    expect(container.textContent).toContain('1 year ago')
    expect(container.textContent).toContain('1 month ago')

    const hugBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send a hug from this memory'),
    )!
    await act(async () => {
      hugBtn.click()
    })

    expect(inserts).toEqual([
      { to_id: 'other', type: 'thinking-of-you', note: 'Remembering: First snow walk' },
    ])
    expect(pushMock).toHaveBeenCalledWith(expect.objectContaining({ type: 'feelings', tag: 'feeling-otd-timeline-rpc-1' }))
    expect(toastShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('Sent Moonie a warm hug') }),
    )
  })

  it('renders URLs inside resurfaced notes as safe clickable links without toggling collapse', async () => {
    const longWithLink = `Look at https://example.com/memory ${'warm '.repeat(50)}`
    fromMock.mockImplementation((table: string) => {
      if (table === 'notes') {
        return makeSelectQuery([
          {
            id: 'n-link',
            author_id: 'other',
            created_at: '2025-12-20T09:00:00Z',
            kind: 'sweet',
            body: longWithLink,
            photo_path: null,
          },
        ])
      }
      return makeSelectQuery([])
    })

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    const link = container.querySelector('a[href="https://example.com/memory"]') as HTMLAnchorElement | null
    expect(link).not.toBeNull()
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')

    const expandBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tap to expand'),
    )!
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')

    await act(async () => {
      link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')
  })
})
