import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, updateMock, state, refreshMock, showMock } = vi.hoisted(() => ({
  insertMock: vi.fn(async () => ({ error: null })),
  updateMock: vi.fn(),
  state: {
    letters: [
      {
        id: 'l1',
        created_at: '2026-12-15T10:00:00Z',
        from_id: 'other',
        to_id: 'me',
        body: 'Hidden until opened',
        photo_path: null,
        stationery: 'lavender',
        deliver_at: '2026-12-16T09:00:00Z',
        opened_at: null,
      },
      {
        id: 'l2',
        created_at: '2026-12-14T10:00:00Z',
        from_id: 'other',
        to_id: 'me',
        body: 'Warm already opened note',
        photo_path: null,
        stationery: 'blush',
        deliver_at: '2026-12-15T09:00:00Z',
        opened_at: '2026-12-15T09:30:00Z',
      },
    ],
    upcoming: [{ id: 'u1', from_id: 'other', deliver_at: '2026-12-20T09:00:00Z' }],
  },
  refreshMock: vi.fn(async () => undefined),
  showMock: vi.fn(),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: 'Moonbeam', timezone: 'UTC', avatar: null, role: 'b', first_login_at: null, names_chosen: true },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: () => undefined,
  useCornerData: () => ({
    data: { pet: { name: 'Joonie' }, totalFeelingsCount: 3 },
    loading: false,
    failed: false,
    realtimeConnected: true,
    realtimeTick: 0,
    otherOnline: true,
    refresh: refreshMock,
  }),
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: showMock }),
}))

vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return {
    ...actual,
    sendPushNotice: vi.fn(async () => undefined),
  }
})

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args?: unknown) => {
      if (name === 'open_letter') {
        updateMock(args)
        return Promise.resolve({ data: { id: (args as { p_letter_id?: string })?.p_letter_id }, error: null })
      }
      if (name === 'open_when_letters_meta') {
        return Promise.resolve({ data: [], error: null })
      }
      return Promise.resolve({ data: state.upcoming, error: null })
    },
    from: () => ({
      select: () => ({
        eq: (col: string, val: string) => ({
          order: () => ({
            limit: () =>
              Promise.resolve({
                data: state.letters.filter((l) => (l as Record<string, unknown>)[col] === val),
                error: null,
              }),
          }),
        }),
        order: () => ({
          limit: () => Promise.resolve({ data: state.letters, error: null }),
        }),
      }),
      insert: insertMock,
      update: (patch: unknown) => {
        updateMock(patch)
        return { eq: () => Promise.resolve({ error: null }) }
      },
    }),
    storage: {
      from: () => ({
        upload: vi.fn(async () => ({ error: null })),
        remove: vi.fn(async () => ({ error: null })),
      }),
    },
  },
}))

import { MailboxTab } from './MailboxTab'

describe('MailboxTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    insertMock.mockClear()
    updateMock.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows sealed upcoming letters without body, keeps unopened delivered letter sealed until clicked, and displays opened letters', async () => {
    await act(async () => {
      root.render(<MailboxTab />)
    })

    expect(container.textContent).toContain('Sealed letter from Moonbeam')
    expect(container.textContent).toContain('A letter from Moonbeam has arrived!')
    expect(container.textContent).not.toContain('Hidden until opened')
    expect(container.textContent).toContain('Warm already opened note')

    const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open letter'),
    ) as HTMLButtonElement
    expect(openBtn).not.toBeUndefined()

    await act(async () => {
      openBtn.click()
    })
    expect(updateMock).toHaveBeenCalledWith({ p_letter_id: 'l1' })

    // Opened letter uses stationery-paper sketch class
    expect(container.querySelector('.stationery-blush.stationery-paper')).not.toBeNull()

    // Compose sheet uses "Letter paper" (not "Stationery") and the cozy calendar picker (no datetime-local)
    const writeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Write a letter'),
    ) as HTMLButtonElement
    await act(async () => {
      writeBtn.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain('Stationery & seal')
    expect(dialog.textContent).toContain('Letter paper')
    expect(Array.from(dialog.querySelectorAll('legend')).some((l) => l.textContent === 'Stationery')).toBe(false)
    expect(dialog.textContent).toContain('Mint garden')
    expect(dialog.textContent).toContain("Joonie's paper")
    expect(dialog.querySelector('.stationery-cream.stationery-paper')).not.toBeNull()

    // Opening composer does NOT auto-focus the textarea (prevents mobile keyboard pop-up), while showing cursor cue
    const textarea = dialog.querySelector('textarea')!
    expect(textarea.maxLength).toBe(4500)
    expect(dialog.textContent).toContain('0 / 4500')
    expect(document.activeElement).not.toBe(textarea)
    expect(dialog.querySelector('[data-testid="letter-caret-cue"]')).not.toBeNull()

    // Focusing the letter textarea scrolls the full letter box into view
    const letterBox = dialog.querySelector('.stationery-cream.stationery-paper') as HTMLElement
    const scrollSpy = vi.fn()
    letterBox.scrollIntoView = scrollSpy
    vi.useFakeTimers()
    try {
      await act(async () => {
        textarea.focus()
      })
      await act(async () => {
        vi.advanceTimersByTime(150)
      })
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    } finally {
      vi.useRealTimers()
    }

    const customBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pick date'),
    ) as HTMLButtonElement
    expect(customBtn).not.toBeUndefined()
    // Delivery options and "Open together" appear below the letter writing textarea
    expect(textarea.compareDocumentPosition(customBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const openTogetherLabel = Array.from(dialog.querySelectorAll('label')).find((l) =>
      l.textContent?.includes('Open together'),
    )!
    expect(openTogetherLabel).not.toBeUndefined()
    expect(textarea.compareDocumentPosition(openTogetherLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await act(async () => {
      customBtn.click()
    })

    expect(dialog.querySelector('input[type="datetime-local"]')).toBeNull()
    expect(dialog.querySelector('[data-testid="cozy-datetime-picker"]')).not.toBeNull()
  })
})
