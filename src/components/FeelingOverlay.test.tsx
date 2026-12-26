import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { acquireUiBusy } from '../lib/uiBusy'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { updateMock, refreshMock, showMock, cornerState } = vi.hoisted(() => ({
  updateMock: vi.fn(async () => ({ error: null })),
  refreshMock: vi.fn(async () => undefined),
  showMock: vi.fn(),
  cornerState: {
    latestUnseenFeeling: null as {
      id: string
      from_id: string
      type: string
      item: string | null
      note: string | null
      created_at: string
      seen_at: string | null
    } | null,
  },
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', role: 'a' },
    other: { id: 'other', display_name: 'Moonie', nickname: 'Moonbeam', timezone: 'UTC', role: 'b' },
  }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({
    data: { latestUnseenFeeling: cornerState.latestUnseenFeeling },
    refresh: refreshMock,
  }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: showMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({
        eq: updateMock,
      }),
    }),
  },
}))

import { FeelingOverlay } from './FeelingOverlay'

describe('FeelingOverlay accessibility, busy deferral, and big-hug celebration', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    sessionStorage.clear()
    updateMock.mockClear()
    refreshMock.mockClear()
    cornerState.latestUnseenFeeling = null
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('traps Tab focus inside the overlay dialog and displays big-hug styling when item is big-hug', async () => {
    cornerState.latestUnseenFeeling = {
      id: 'f-big-1',
      from_id: 'other',
      type: 'hug',
      item: 'big-hug',
      note: null,
      created_at: '2026-12-16T10:00:00Z',
      seen_at: null,
    }

    await act(async () => {
      root.render(<FeelingOverlay />)
    })

    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('squeezed the literal soul outta you (with love)')

    const buttons = Array.from(dialog!.querySelectorAll('button'))
    expect(buttons).toHaveLength(2)
    expect(buttons[0].textContent).toContain('Got it')
    expect(buttons[1].textContent).toContain('Later')
    expect(document.activeElement).toBe(buttons[0])

    // Tab wraps between Got it and Later (S13)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(buttons[1])

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    })
    expect(document.activeElement).toBe(buttons[0])

    // Escape dismisses cleanly without marking seen
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('defers full-screen modal into a soft non-blocking banner while a Sheet or voice recording is active', async () => {
    const releaseSheet = acquireUiBusy('sheet')
    cornerState.latestUnseenFeeling = {
      id: 'f-deferred-1',
      from_id: 'other',
      type: 'kiss',
      item: null,
      note: null,
      created_at: '2026-12-16T10:05:00Z',
      seen_at: null,
    }

    try {
      await act(async () => {
        root.render(<FeelingOverlay />)
      })

      expect(container.querySelector('[role="dialog"]')).toBeNull()
      const banner = container.querySelector('[data-feeling-deferred="true"]')
      expect(banner).not.toBeNull()
      expect(banner?.textContent).toContain('Moonbeam')

      // Once Sheet closes, full modal appears seamlessly
      await act(async () => {
        releaseSheet()
      })
      expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    } finally {
      releaseSheet()
    }
  })
})
