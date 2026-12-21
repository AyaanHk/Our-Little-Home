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

  it('groups matching selfies, notes, timeline events, and answers into years ago and months ago', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'selfies') {
        return makeSelectQuery([
          { id: 's1', author_id: 'other', day: '2025-12-20', storage_path: null, image_expires_at: null, reaction: '💛' },
        ])
      }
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
      if (table === 'question_answers') {
        return makeSelectQuery([
          { id: 'a1', author_id: 'me', question_id: 'q1', created_at: '2026-09-20T10:00:00Z', body: 'Warm toast' },
        ])
      }
      if (table === 'questions') {
        return makeSelectQuery([{ id: 'q1', text: 'Favourite cozy snack?' }])
      }
      return makeSelectQuery([])
    })

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    expect(container.textContent).toContain('Sweet little echoes from every 20th across months and years gone by.')
    expect(container.textContent).toContain('1 year ago')
    expect(container.textContent).toContain('3 months ago')
    expect(container.textContent).toContain('Winter fair')
    expect(container.textContent).toContain('You made my morning!')
    expect(container.textContent).toContain('Favourite cozy snack?')
    expect(container.textContent).toContain('Warm toast')
  })

  it('shows a cozy EmptyState when no historical memories match today', async () => {
    fromMock.mockImplementation(() => makeSelectQuery([]))

    await act(async () => {
      root.render(<OnThisDayTab />)
    })

    expect(container.textContent).toContain("Quiet skies for today's date")
    expect(container.textContent).toContain('Biscuit checked every past 20th')
  })
})
