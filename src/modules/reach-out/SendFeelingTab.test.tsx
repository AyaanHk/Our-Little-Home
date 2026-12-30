import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, updateMock, rowsState, refreshMock, showMock } = vi.hoisted(() => ({
  insertMock: vi.fn(async () => ({ error: null })),
  updateMock: vi.fn(),
  rowsState: {
    rows: [
      { id: 'f1', created_at: '2026-12-16T10:00:00Z', from_id: 'other', to_id: 'me', type: 'miss-you', seen_at: null },
      { id: 'f2', created_at: '2026-12-16T09:00:00Z', from_id: 'me', to_id: 'other', type: 'hug', seen_at: '2026-12-16T09:05:00Z' },
    ],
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
  useCornerData: () => ({ data: null, loading: false, failed: false, realtimeConnected: true, realtimeTick: 0, otherOnline: false, refresh: refreshMock }),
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
    from: () => ({
      select: () => ({
        neq: () => ({
          order: () => ({
            limit: () => Promise.resolve({ data: rowsState.rows, error: null }),
          }),
        }),
      }),
      insert: insertMock,
      update: (patch: unknown) => {
        updateMock(patch)
        return { eq: () => Promise.resolve({ error: null }) }
      },
    }),
  },
}))

import { SendFeelingTab } from './SendFeelingTab'

describe('SendFeelingTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    insertMock.mockClear()
    updateMock.mockReset()
    refreshMock.mockClear()
    showMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders all 7 feeling buttons, inserts a feeling on click, and marks incoming feelings seen', async () => {
    await act(async () => {
      root.render(<SendFeelingTab />)
    })

    const buttons = Array.from(container.querySelectorAll('button'))
    const kissBtn = buttons.find((b) => b.textContent?.includes('Kiss')) as HTMLButtonElement
    expect(kissBtn).not.toBeUndefined()
    expect(container.textContent).toContain('Moonbeam is missing you right now')
    expect(container.textContent).toContain('Felt it 💗')

    await act(async () => {
      kissBtn.click()
    })
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), to_id: 'other', type: 'kiss' }))
    expect(refreshMock).toHaveBeenCalled()

    const gotItBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Got it'),
    ) as HTMLButtonElement
    expect(gotItBtn).not.toBeUndefined()
    await act(async () => {
      gotItBtn.click()
    })
    expect(updateMock).toHaveBeenCalledTimes(1)
  })

  it('opens the cozy flower picker with all 7 blooms and sends the chosen flower', async () => {
    await act(async () => {
      root.render(<SendFeelingTab />)
    })

    const flowerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Flower'),
    ) as HTMLButtonElement
    expect(flowerBtn).not.toBeUndefined()

    await act(async () => {
      flowerBtn.click()
    })

    for (const emoji of ['💐', '🌸', '💮', '🪷', '🌹', '🌻', '🌼']) {
      expect(document.body.textContent).toContain(emoji)
    }

    const roseBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Rose'),
    ) as HTMLButtonElement
    expect(roseBtn).not.toBeUndefined()

    await act(async () => {
      roseBtn.click()
    })
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), to_id: 'other', type: 'flower', item: 'rose' }))
    expect(showMock).toHaveBeenCalledWith({ message: 'Rose sent to Moonbeam 🌹' })
  })
})
