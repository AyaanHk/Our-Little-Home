import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, rpcMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock, tableTicks: {} }),
  useRealtimeTables: () => undefined,
}))
vi.mock('../../app/Toast', () => ({ useToast: () => ({ show: toastShowMock }) }))
vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return { ...actual, sendPushNotice: vi.fn(async () => undefined) }
})
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock, rpc: rpcMock } }))

import { GoalsGardenTab } from './GoalsGardenTab'

function setNativeValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('GoalsGardenTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
    rpcMock.mockReset()
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders active plants, selfie-watering note, and bloomed shelf; waters via RPC and adds/deletes goals', async () => {
    const inserts: Record<string, unknown>[] = []
    const deletes: string[] = []
    const goals = [
      { id: 'g1', created_at: 't1', created_by: 'me', title: 'Read 4 books', target: 4, progress: 2, plant_type: 'lavender', stage: 2, completed_at: null },
      { id: 'g2', created_at: 't2', created_by: 'other', title: 'Morning stretches', target: 5, progress: 5, plant_type: 'sunflower', stage: 4, completed_at: '2026-12-20T00:00:00Z' },
    ]

    rpcMock.mockResolvedValue({ data: { ...goals[0], progress: 3, stage: 3 }, error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: async () => ({ data: goals, error: null }) }),
      insert: async (row: Record<string, unknown>) => {
        inserts.push(row)
        return { error: null }
      },
      delete: () => ({
        eq: (_c: string, id: string) => ({
          select: async () => {
            deletes.push(id)
            return { data: [{ id }], error: null }
          },
        }),
      }),
    }))

    await act(async () => {
      root.render(<GoalsGardenTab />)
    })

    expect(container.textContent).toContain('Confirmed daily selfies automatically water every active plant')
    expect(container.textContent).toContain('Read 4 books')
    expect(container.textContent).toContain('Stage 2/4')
    expect(container.textContent).toContain('Bloomed shelf (1)')
    expect(container.textContent).toContain('Morning stretches')
    expect(container.textContent).toContain('Bloomed together on')
    expect(container.textContent).toContain('🌻 Sunflower')
    // Subtle flower-tinted pot color uses color-mix() per plant type
    const potFills = Array.from(container.querySelectorAll('svg path')).map((el) => el.getAttribute('fill') ?? '')
    expect(potFills.some((f) => f.includes('var(--lavender)'))).toBe(true)
    expect(potFills.some((f) => f.includes('var(--butter)'))).toBe(true)

    // Water goal via RPC with idempotency request ID (C3)
    const waterBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Water 🌱'))!
    await act(async () => {
      waterBtn.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('water_goal', {
      p_goal_id: 'g1',
      p_request_id: expect.any(String),
    })

    // Bloomed goal hides Delete; active goal requires inline confirmation (C5)
    expect(container.querySelector('button[aria-label="Delete Morning stretches"]')).toBeNull()
    const delBtn = container.querySelector('button[aria-label="Delete Read 4 books"]') as HTMLButtonElement
    await act(async () => {
      delBtn.click()
    })
    expect(deletes).toEqual([])
    const keepBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Keep')!
    await act(async () => {
      keepBtn.click()
    })
    expect(deletes).toEqual([])
    await act(async () => {
      (container.querySelector('button[aria-label="Delete Read 4 books"]') as HTMLButtonElement).click()
    })
    const yesDelBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Yes, delete')!
    await act(async () => {
      yesDelBtn.click()
    })
    expect(deletes).toEqual(['g1'])

    // Add new goal via Sheet
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Plant goal'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    const targetInput = dialog.querySelector('#goal-new-target') as HTMLInputElement
    expect(targetInput.value).toBe('10')
    expect(targetInput.placeholder).toBe('10')
    await act(async () => {
      setNativeValue(dialog.querySelector('#goal-new-title') as HTMLInputElement, 'Sunset walks')
      setNativeValue(targetInput, '10')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts[0]).toMatchObject({ title: 'Sunset walks', target: 10, progress: 0 })
  })
})
