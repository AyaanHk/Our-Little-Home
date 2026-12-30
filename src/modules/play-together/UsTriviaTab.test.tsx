import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, rtState } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
  rtState: { tables: [] as string[], cb: null as (() => void) | null },
}))

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: (tables: string[], cb: () => void) => {
    rtState.tables = tables
    rtState.cb = cb
  },
}))
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock } }))

import { UsTriviaTab } from './UsTriviaTab'

describe('UsTriviaTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows EmptyState when fewer than 3 facts exist', async () => {
    fromMock.mockImplementation((table: string) => ({
      select: () =>
        table === 'timeline_events'
          ? { is: async () => ({ data: [{ id: 't1', title: 'First chat', event_date: '2026-12-22', emoji: '💬' }], error: null }) }
          : table === 'wishlist_items'
            ? { eq: async () => ({ data: [], error: null }) }
            : Promise.resolve({ data: [], error: null }),
    }))

    await act(async () => {
      root.render(<MemoryRouter><UsTriviaTab /></MemoryRouter>)
    })

    expect(container.textContent).toContain('Almost ready for Us Trivia')
  })

  it('generates multiple-choice questions excluding unrevealed wishlist items, tracks score, and replays', async () => {
    fromMock.mockImplementation((table: string) => ({
      select: () => {
        if (table === 'timeline_events') {
          return { is: async () => ({ data: [{ id: 't1', title: 'First call', event_date: '2026-12-22', emoji: '📞' }], error: null }) }
        }
        if (table === 'bucket_places') {
          return Promise.resolve({ data: [{ id: 'b1', title: 'Kyoto', status: 'dreaming', visited_on: null }], error: null })
        }
        if (table === 'wishlist_items') {
          return {
            eq: async () => ({
              data: [
                { id: 'w1', title: 'Warm scarf', revealed: true, occasion: 'Winter', owner_id: 'me' },
                { id: 'w2', title: 'HIDDEN SECRET', revealed: false, occasion: 'Birthday', owner_id: 'other' },
              ],
              error: null,
            }),
          }
        }
        return Promise.resolve({ data: [], error: null })
      },
    }))

    await act(async () => {
      root.render(<MemoryRouter><UsTriviaTab /></MemoryRouter>)
    })

    expect(container.textContent).toContain('Question 1 of 3')
    expect(container.textContent).not.toContain('HIDDEN SECRET')

    // Answer all 3 questions and verify completion + replay
    for (let i = 0; i < 3; i += 1) {
      const optBtn = container.querySelector('article button[aria-pressed]') as HTMLButtonElement
      await act(async () => {
        optBtn.click()
      })
      const nextBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.includes('Next question') || b.textContent?.includes('See score'),
      ) as HTMLButtonElement
      await act(async () => {
        nextBtn.click()
      })
    }

    expect(container.textContent).toContain('Round complete!')
    const replayBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Play again'))!
    await act(async () => {
      replayBtn.click()
    })
    expect(container.textContent).toContain('Question 1 of 3')
    expect(rtState.tables).toEqual(['timeline_events', 'bucket_places', 'wishlist_items', 'quiz_questions', 'quiz_answers'])
  })
})
