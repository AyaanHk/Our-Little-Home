import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, updateMock, deleteMock, sendPushMock, sendTakenBackMock, rowsState, refreshMock, showMock } = vi.hoisted(() => ({
  insertMock: vi.fn((...args: unknown[]) => {
    void args
    return {
      select: () => ({
        single: async () => ({ data: { id: 'p-new' }, error: null }),
      }),
    }
  }),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
  sendPushMock: vi.fn(async () => undefined),
  sendTakenBackMock: vi.fn(async () => undefined),
  rowsState: {
    rows: [
      {
        id: 'p1',
        created_at: '2026-12-16T09:00:00Z',
        from_id: 'other',
        to_id: 'me',
        title: 'One free hug',
        description: 'Anytime',
        expires_at: null,
        redeemed_at: null,
      },
      {
        id: 'p2',
        created_at: '2026-12-15T09:00:00Z',
        from_id: 'other',
        to_id: 'me',
        title: 'Expired treat',
        description: null,
        expires_at: '2020-01-01T00:00:00Z',
        redeemed_at: null,
      },
      {
        id: 'p3',
        created_at: '2026-12-16T08:00:00Z',
        from_id: 'me',
        to_id: 'other',
        title: 'Movie choice',
        description: null,
        expires_at: null,
        redeemed_at: null,
      },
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
    sendPushNotice: sendPushMock,
    sendPushTakenBack: sendTakenBackMock,
  }
})

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => ({
          limit: () => Promise.resolve({ data: rowsState.rows, error: null }),
        }),
      }),
      insert: insertMock,
      update: (patch: unknown) => {
        updateMock(patch)
        return { eq: () => Promise.resolve({ error: null }) }
      },
      delete: () => ({
        eq: (_col: string, id: string) => {
          deleteMock(id)
          return Promise.resolve({ error: null })
        },
      }),
    }),
  },
}))

import { PromisesTab } from './PromisesTab'

describe('PromisesTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    insertMock.mockClear()
    updateMock.mockReset()
    deleteMock.mockReset()
    sendPushMock.mockClear()
    sendTakenBackMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('creates a promise from preset, redeems active coupon, hides Redeem on expired coupon, and removes own unredeemed coupon', async () => {
    await act(async () => {
      root.render(<PromisesTab />)
    })

    // Expired coupon shows Expired badge and only 1 Redeem button exists (for p1)
    expect(container.textContent).toContain('Expired')
    const redeemButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Redeem 🎟️'),
    )
    expect(redeemButtons).toHaveLength(1)

    await act(async () => {
      ;(redeemButtons[0] as HTMLButtonElement).click()
    })
    // S16: inline confirmation required before redeeming
    expect(updateMock).not.toHaveBeenCalled()
    const confirmRedeem = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Redeem now 🎟️'),
    ) as HTMLButtonElement
    await act(async () => {
      confirmRedeem.click()
    })
    expect(updateMock).toHaveBeenCalledTimes(1)

    // Uses cozy calendar picker instead of native date input
    expect(container.querySelector('input[type="date"]')).toBeNull()
    expect(container.querySelector('[data-testid="cozy-date-picker"]')).not.toBeNull()

    // Preset chip fills form and submits
    const presetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sweet treat on me'),
    ) as HTMLButtonElement
    await act(async () => {
      presetBtn.click()
    })
    const form = container.querySelector('form') as HTMLFormElement
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ to_id: 'other', title: 'Sweet treat on me' }),
    )
    expect(sendPushMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'promises', tag: 'promise-p-new' }),
    )

    // Inline-confirmed remove for own unredeemed promise p3
    const removeBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Remove') as HTMLButtonElement
    await act(async () => {
      removeBtn.click()
    })
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent === 'Yes, remove',
    ) as HTMLButtonElement
    await act(async () => {
      confirmBtn.click()
    })
    expect(deleteMock).toHaveBeenCalledWith('p3')
    expect(sendTakenBackMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'promises',
        tag: 'promise-p3',
        body: 'A promise was taken back.',
      }),
    )
  })
})
