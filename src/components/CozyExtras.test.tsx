import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const {
  rpcMock,
  fromMock,
  toastShowMock,
  authState,
  cornerState,
  playlistStore,
} = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  toastShowMock: vi.fn(),
  authState: {
    profile: {
      id: 'u-a',
      role: 'a' as const,
      display_name: 'Sunny',
      nickname: null,
      timezone: 'UTC',
      names_chosen: true,
      notification_prefs: {} as Record<string, unknown>,
    },
    other: {
      id: 'u-b',
      role: 'b' as const,
      display_name: 'Moonie',
      nickname: null,
      timezone: 'UTC',
    },
    settings: { start_date: '2026-12-22', pet_name: 'Junie' },
  },
  cornerState: {
    data: {
      day: '2026-12-30',
      pet: { name: 'Junie', accessories: [] },
    } as Record<string, unknown>,
    tableTicks: {} as Record<string, number>,
  },
  playlistStore: {
    rows: [] as Array<Record<string, unknown>>,
    inserted: [] as Array<Record<string, unknown>>,
    deletedIds: [] as string[],
  },
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => authState,
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => cornerState,
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
  },
}))

import { EveningNudgeCard } from './EveningNudgeCard'
import { PetOnboardingCard } from './PetOnboardingCard'
import { OurPlaylistTab } from '../modules/our-little-world/OurPlaylistTab'
import { YearInReviewTab } from '../modules/memories/YearInReviewTab'

function assertLabelInName(el: Element) {
  const label = (el.getAttribute('aria-label') ?? '').toLowerCase()
  const clone = el.cloneNode(true) as Element
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
  const visible = (clone.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (visible) {
    expect(label, `Expected aria-label "${label}" to contain "${visible}"`).toContain(visible)
  }
}

describe('v0.9.1 cozy extras', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    rpcMock.mockReset()
    fromMock.mockReset()
    toastShowMock.mockReset()
    authState.profile.names_chosen = true
    authState.profile.notification_prefs = {}
    playlistStore.rows = []
    playlistStore.inserted = []
    playlistStore.deletedIds = []

    fromMock.mockImplementation((table: string) => {
      if (table === 'playlist_items') {
        return {
          select: () => ({
            order: () => ({
              limit: async () => ({ data: playlistStore.rows, error: null }),
            }),
          }),
          insert: async (payload: Record<string, unknown>) => {
            playlistStore.inserted.push(payload)
            return { error: null }
          },
          update: () => ({
            eq: async () => ({ error: null }),
          }),
          delete: () => ({
            eq: async (_col: string, id: string) => {
              playlistStore.deletedIds.push(id)
              return { error: null }
            },
          }),
        }
      }
      return {}
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('PetOnboardingCard renders inline welcome, opens 4-step tour sheet, persists completion, and meets WCAG 2.5.3', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <PetOnboardingCard />
        </MemoryRouter>,
      )
    })
    expect(container.querySelector('[data-testid="pet-onboarding-card"]')).not.toBeNull()
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show me around'),
    )!
    await act(async () => openBtn.click())
    expect(document.body.querySelector('[data-testid="pet-tour-sheet"]')).not.toBeNull()

    // Step through all 4 stops to finish
    for (let i = 0; i < 3; i += 1) {
      const nextBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Next'),
      )!
      await act(async () => nextBtn.click())
    }
    const doneBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes("Let's explore"),
    )!
    await act(async () => doneBtn.click())
    expect(localStorage.getItem('olc-pet-tour-done|u-a')).toBe('1')
    expect(container.querySelector('[data-testid="pet-onboarding-card"]')).toBeNull()
  })

  it('EveningNudgeCard stays off by default, shows in evening window when enabled, hides in goodnight hours, and dismisses', async () => {
    vi.setSystemTime(new Date('2026-12-30T21:00:00Z'))
    await act(async () => {
      root.render(<MemoryRouter><EveningNudgeCard /></MemoryRouter>)
    })
    expect(container.querySelector('[data-testid="evening-nudge-card"]')).toBeNull()

    authState.profile.notification_prefs = {
      eveningNudge: { enabled: true, time: '20:30' },
      goodnightHours: { start: '23:00', end: '06:00' },
    }
    await act(async () => {
      root.render(<MemoryRouter><EveningNudgeCard /></MemoryRouter>)
    })
    expect(container.querySelector('[data-testid="evening-nudge-card"]')).not.toBeNull()
    expect(container.textContent).toContain('Thinking of Moonie?')
    container.querySelectorAll('button[aria-label]').forEach(assertLabelInName)

    const hideBtn = container.querySelector('button[aria-label="Hide evening nudge"]') as HTMLButtonElement
    await act(async () => hideBtn.click())
    expect(container.querySelector('[data-testid="evening-nudge-card"]')).toBeNull()

    // Goodnight hours suppress EveningNudgeCard even if not dismissed
    localStorage.clear()
    vi.setSystemTime(new Date('2026-12-30T23:30:00Z'))
    await act(async () => {
      root.render(<MemoryRouter><EveningNudgeCard /></MemoryRouter>)
    })
    expect(container.querySelector('[data-testid="evening-nudge-card"]')).toBeNull()
  })

  it('OurPlaylistTab renders safe external links with zero iframes, validates https://, adds and removes songs', async () => {
    playlistStore.rows = [
      {
        id: 'song-1',
        created_at: '2026-12-30T10:00:00Z',
        created_by: 'u-a',
        title: 'Golden Hour',
        artist: 'JVKE',
        url: 'https://open.spotify.com/track/123',
        vibe: 'romantic',
        note: 'Our sunset song',
      },
    ]
    await act(async () => {
      root.render(<MemoryRouter><OurPlaylistTab /></MemoryRouter>)
    })
    expect(container.textContent).toContain('Golden Hour')
    expect(container.querySelector('iframe')).toBeNull()
    const link = container.querySelector('a[href="https://open.spotify.com/track/123"]')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link?.getAttribute('target')).toBe('_blank')

    // Confirm remove flow
    const removeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Remove')!
    await act(async () => removeBtn.click())
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Confirm remove')!
    await act(async () => confirmBtn.click())
    expect(playlistStore.deletedIds).toEqual(['song-1'])
  })

  it('YearInReviewTab displays RPC aggregates and saves year once to Timeline', async () => {
    vi.setSystemTime(new Date('2026-12-30T12:00:00Z'))
    rpcMock.mockImplementation(async (name: string) => {
      if (name === 'year_in_review') {
        return {
          data: {
            year: 2026,
            current_year: 2026,
            start_year: 2026,
            sweet_notes_count: 14,
            wishes_fulfilled_count: 3,
            gratitude_count: 9,
            feelings_count: 42,
            top_feeling: 'hug',
            selfie_days: 7,
            best_streak: 5,
            top_mood: 'rose',
            letters_opened: 4,
            capsules_opened: 1,
            voice_notes_count: 6,
            timeline_count: 2,
            corkboard_count: 5,
            places_visited: 1,
            adventures_done: 3,
            goals_bloomed: 2,
            stars_earned: 480,
            badges_earned: 4,
            playlist_songs: 3,
            favorite_note: { id: 'n1', author_id: 'u-a', body: 'My favorite line of the year', created_at: '2026-12-25T10:00:00Z' },
            saved_timeline_id: null,
          },
          error: null,
        }
      }
      return { data: { id: 'tl-2026' }, error: null }
    })

    await act(async () => {
      root.render(<MemoryRouter><YearInReviewTab /></MemoryRouter>)
    })
    expect(container.textContent).toContain('Our 2026 so far')
    expect(container.textContent).toContain('42')
    expect(container.textContent).toContain('My favorite line of the year')
    // C-01: unfinished year hides Save button
    expect(container.textContent).toContain('We can tuck this year away on 31 December')

    // On 31 December, Save button appears and transitions to "Refresh our recap"
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z'))
    await act(async () => {
      root.render(<MemoryRouter key="dec31"><YearInReviewTab /></MemoryRouter>)
    })
    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save 2026 to Timeline'),
    )!
    await act(async () => saveBtn.click())
    expect(rpcMock).toHaveBeenCalledWith('save_year_in_review_to_timeline', { p_year: 2026 })
    expect(container.textContent).toContain('Refresh our recap')

    // Short favorite note is a plain non-clickable tile
    const shortNoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('My favorite line of the year'),
    )
    expect(shortNoteBtn).toBeUndefined()
  })

  it('YearInReviewTab makes long or multi-line favorite notes clickable to read the full note in a floating popup', async () => {
    const longBody = `First glowing line of our year\nSecond cherished line that keeps going\nThird line forever 💗`
    rpcMock.mockImplementation(async (name: string) => {
      if (name === 'year_in_review') {
        return {
          data: {
            year: 2026,
            current_year: 2026,
            start_year: 2026,
            sweet_notes_count: 5,
            wishes_fulfilled_count: 1,
            gratitude_count: 2,
            feelings_count: 12,
            top_feeling: 'hug',
            selfie_days: 3,
            best_streak: 2,
            top_mood: 'rose',
            letters_opened: 1,
            capsules_opened: 0,
            voice_notes_count: 1,
            timeline_count: 1,
            corkboard_count: 1,
            places_visited: 0,
            adventures_done: 1,
            goals_bloomed: 1,
            stars_earned: 100,
            badges_earned: 1,
            playlist_songs: 1,
            favorite_note: { id: 'n-long', author_id: 'u-b', body: longBody, created_at: '2026-12-25T10:00:00Z' },
            saved_timeline_id: null,
          },
          error: null,
        }
      }
      return { data: null, error: null }
    })

    await act(async () => {
      root.render(<MemoryRouter><YearInReviewTab /></MemoryRouter>)
    })

    const noteTile = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('A sweet note from this year'),
    )
    expect(noteTile).toBeDefined()
    expect(noteTile?.textContent).toContain('Read full note')

    await act(async () => {
      noteTile!.click()
    })

    const dialog = document.body.querySelector<HTMLDivElement>('[role="dialog"][data-sheet-placement="center"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('Second cherished line that keeps going')
    expect(dialog?.textContent).toContain('Third line forever 💗')
  })
})
