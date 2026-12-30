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

  it('renders grouped tiles with subtitles, hides save_dance, opens kiss/hug pickers, and marks incoming feelings seen', async () => {
    await act(async () => {
      root.render(<SendFeelingTab />)
    })

    expect(container.textContent).toContain('Pick a hug')
    expect(container.textContent).toContain('Pick a kiss')
    expect(container.textContent).toContain('Pick a bloom')
    expect(container.textContent).not.toContain('Save me a dance')
    expect(container.textContent).toContain('Moonbeam is missing you right now')
    expect(container.textContent).toContain('Felt it 💗')

    // Click Kiss tile -> opens picker with 3 kiss options -> sends Forehead kiss
    const kissBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pick a kiss'),
    ) as HTMLButtonElement
    expect(kissBtn).not.toBeUndefined()
    await act(async () => {
      kissBtn.click()
    })
    expect(document.body.textContent).toContain('Sweet kiss')
    expect(document.body.textContent).toContain('Forehead kiss')
    expect(document.body.textContent).toContain('Goodnight kiss')
    const foreheadBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Forehead kiss'),
    ) as HTMLButtonElement
    await act(async () => {
      foreheadBtn.click()
    })
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), to_id: 'other', type: 'forehead_kiss' }))
    expect(refreshMock).toHaveBeenCalled()

    // Click Hug tile -> opens picker with 5 hug options -> sends Cuddle
    insertMock.mockClear()
    const hugBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pick a hug'),
    ) as HTMLButtonElement
    expect(hugBtn).not.toBeUndefined()
    await act(async () => {
      hugBtn.click()
    })
    for (const label of ['Warm hug', 'Big squeeze', 'Cuddle', 'Holding you', 'Come here']) {
      expect(document.body.textContent).toContain(label)
    }
    const cuddleBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cuddle'),
    ) as HTMLButtonElement
    await act(async () => {
      cuddleBtn.click()
    })
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), to_id: 'other', type: 'cuddle' }))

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
