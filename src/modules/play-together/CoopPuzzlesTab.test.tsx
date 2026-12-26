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

import { CoopPuzzlesTab } from './CoopPuzzlesTab'

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('CoopPuzzlesTab', () => {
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

  it('shows only my_half until solved, handles chat + wrong/right guess, and adds custom puzzle using safe select(id)', async () => {
    const puzzlesState = [
      {
        id: 'pz-1',
        created_at: '2026-12-26T00:00:00Z',
        created_by: null,
        title: 'Warm light',
        data: { hint: 'Cozy room item' },
        my_half: { clue: 'I glow in dark rooms' },
        other_half: null as { clue: string } | null,
        solved_at: null as string | null,
        solved_by: null as string | null,
      },
    ]
    const inserts: Array<{ table: string; row: Record<string, unknown>; selectCols?: string }> = []

    rpcMock.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === 'get_coop_puzzles') return { data: puzzlesState, error: null }
      if (name === 'solve_coop_puzzle') {
        if (String(args?.p_guess).toLowerCase() === 'candle') {
          puzzlesState[0].solved_at = '2026-12-26T01:00:00Z'
          puzzlesState[0].other_half = { clue: 'and melt with wax.' }
          return { data: { solved: true, alreadySolved: false }, error: null }
        }
        return { data: { solved: false, alreadySolved: false }, error: null }
      }
      return { data: null, error: null }
    })

    fromMock.mockImplementation((table: string) => ({
      select: () => ({ order: async () => ({ data: [{ id: 'm1', created_at: 't', puzzle_id: 'pz-1', author_id: 'other', body: 'Mine mentions wax!' }], error: null }) }),
      insert: (row: Record<string, unknown>) => {
        const entry = { table, row, selectCols: undefined as string | undefined }
        inserts.push(entry)
        const p = Promise.resolve({ error: null })
        return Object.assign(p, {
          select: (cols: string) => {
            entry.selectCols = cols
            return { single: async () => ({ data: { id: 'pz-new' }, error: null }) }
          },
        })
      },
    }))

    await act(async () => {
      root.render(<CoopPuzzlesTab />)
    })

    expect(container.textContent).toContain('I glow in dark rooms')
    expect(container.textContent).toContain('Sealed until you solve this puzzle together')
    expect(container.textContent).not.toContain('and melt with wax.')
    expect(container.textContent).toContain('Mine mentions wax!')

    // Wrong guess shows gentle message
    const guessInput = container.querySelector('#puzzle-guess-input') as HTMLInputElement
    await act(async () => {
      setNativeValue(guessInput, 'lamp')
    })
    await act(async () => {
      guessInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(container.textContent).toContain('Not quite yet')

    // Correct guess unlocks other_half
    await act(async () => {
      setNativeValue(guessInput, 'candle')
    })
    await act(async () => {
      guessInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(container.textContent).toContain('Both halves unlocked!')
    expect(container.textContent).toContain('and melt with wax.')

    // Send chat message
    const chatInput = container.querySelector('#puzzle-chat-input') as HTMLInputElement
    await act(async () => {
      setNativeValue(chatInput, 'Nice teamwork!')
    })
    await act(async () => {
      chatInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts.some((i) => i.table === 'puzzle_messages' && i.row.body === 'Nice teamwork!')).toBe(true)

    // Add custom puzzle uses .select('id') (never '*')
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Add puzzle'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    await act(async () => {
      setNativeValue(dialog.querySelector('#puzzle-new-title') as HTMLInputElement, 'Morning cup')
      setNativeValue(dialog.querySelector('#puzzle-new-clue-a') as HTMLTextAreaElement, 'Warm and spiced')
      setNativeValue(dialog.querySelector('#puzzle-new-clue-b') as HTMLTextAreaElement, 'served in a mug')
      setNativeValue(dialog.querySelector('#puzzle-new-answer') as HTMLInputElement, 'chai')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    const pzInsert = inserts.find((i) => i.table === 'puzzles')
    expect(pzInsert?.selectCols).toBe('id')
  })
})
