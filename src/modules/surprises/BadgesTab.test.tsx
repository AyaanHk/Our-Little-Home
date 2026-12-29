import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock, refreshMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock }),
  useRealtimeTables: () => undefined,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: rpcMock },
}))

import { BadgesTab } from './BadgesTab'
import { BADGES } from '../../lib/surprises'

describe('BadgesTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    rpcMock.mockReset()
    refreshMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('calls sync_rewards, filters earned vs locked badges, and opens badge detail Sheet with halo', async () => {
    rpcMock.mockResolvedValue({
      data: {
        badges: [{ id: 'b1', badge_key: 'first_selfie', earned_at: '2026-12-22T10:00:00Z' }],
      },
      error: null,
    })

    await act(async () => {
      root.render(<BadgesTab />)
    })

    expect(rpcMock).toHaveBeenCalledWith('sync_rewards')
    expect(container.textContent).toContain(`1 / ${BADGES.length} badges earned`)

    const earnedFilter = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Earned (1)'),
    )!
    await act(async () => {
      earnedFilter.click()
    })
    expect(earnedFilter.getAttribute('aria-pressed')).toBe('true')
    expect(container.textContent).toContain('First Smile Together')
    expect(container.textContent).not.toContain('Soulmates in Sync')

    const medallion = container.querySelector('button.badge-medallion') as HTMLButtonElement
    await act(async () => {
      medallion.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('first confirmed daily selfie')
    expect(dialog.textContent).toContain('Earned together on')
    expect(dialog.querySelector('.badge-earned-halo')).not.toBeNull()
  })
})
