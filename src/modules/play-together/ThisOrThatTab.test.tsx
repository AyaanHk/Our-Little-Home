import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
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
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock } }))

import { ThisOrThatTab } from './ThisOrThatTab'

function setNativeValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('ThisOrThatTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
    toastShowMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows matches, mismatches, hidden-until-both waiting state, and adds a custom pair', async () => {
    const pairs = [
      { id: 'p1', created_at: 't1', created_by: null, option_a: 'Chai', option_b: 'Coffee' },
      { id: 'p2', created_at: 't2', created_by: null, option_a: 'Beach', option_b: 'Mountains' },
      { id: 'p3', created_at: 't3', created_by: null, option_a: 'Morning', option_b: 'Night' },
    ]
    const choices: Array<{ id: string; created_at: string; pair_id: string; user_id: string; choice: 'a' | 'b' }> = [
      { id: 'c1', created_at: 't', pair_id: 'p1', user_id: 'me', choice: 'a' },
      { id: 'c2', created_at: 't', pair_id: 'p1', user_id: 'other', choice: 'a' },
      { id: 'c3', created_at: 't', pair_id: 'p2', user_id: 'me', choice: 'a' },
      { id: 'c4', created_at: 't', pair_id: 'p2', user_id: 'other', choice: 'b' },
    ]
    const inserts: Array<{ table: string; row: Record<string, unknown> }> = []

    fromMock.mockImplementation((table: string) => ({
      select: () =>
        table === 'this_or_that_pairs'
          ? { order: async () => ({ data: pairs, error: null }) }
          : Object.assign(Promise.resolve({ data: choices, error: null }), {
              eq: async (_c: string, pid: string) => ({
                data: choices.filter((c) => c.pair_id === pid),
                error: null,
              }),
            }),
      insert: async (row: Record<string, unknown>) => {
        inserts.push({ table, row })
        if (table === 'this_or_that_choices') {
          choices.push({ id: 'c-new', created_at: 't', pair_id: String(row.pair_id), user_id: 'me', choice: row.choice as 'a' | 'b' })
        }
        return { error: null }
      },
    }))

    await act(async () => {
      root.render(<ThisOrThatTab />)
    })

    expect(container.textContent).toContain('Matches: 1')
    // S-34: opens on first unanswered card (Morning vs Night)
    expect(container.textContent).toContain('Morning')
    expect(container.textContent).toContain('Night')

    // Switch to Mismatches view to verify opposites filter
    const mismatchBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Mismatches'))!
    await act(async () => {
      mismatchBtn.click()
    })
    expect(container.textContent).toContain("Opposites we'll laugh about")
    expect(container.textContent).toContain('Beach')
    expect(container.textContent).not.toContain('Match! You both picked Chai')

    // Switch to All pairs to verify match + mismatch + picking waiting pair
    const allBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('All pairs'))!
    await act(async () => {
      allBtn.click()
    })
    expect(container.textContent).toContain('Match! You both picked Chai')
    expect(container.textContent).toContain('Opposites attract! You picked Beach, Moonie picked Mountains')

    const nightBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Night')!
    await act(async () => {
      nightBtn.click()
    })
    expect(container.textContent).toContain('saving your spot until Moonie gets here')

    // Add custom pair Sheet
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Add pair'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    await act(async () => {
      setNativeValue(dialog.querySelector('#tot-option-a') as HTMLInputElement, 'Pancakes')
      setNativeValue(dialog.querySelector('#tot-option-b') as HTMLInputElement, 'Waffles')
    })
    await act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts.some((i) => i.table === 'this_or_that_pairs' && i.row.option_a === 'Pancakes')).toBe(true)
  })

  it('fires heart-burst after post-insert fetch detects a match, renders Sync Meter at >= 5 revealed, and ignores diagonal swipes', async () => {
    const pairs = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      created_at: `t${i + 1}`,
      created_by: null,
      option_a: `A${i + 1}`,
      option_b: `B${i + 1}`,
    }))
    const choices: Array<{ id: string; created_at: string; pair_id: string; user_id: string; choice: 'a' | 'b' }> = [
      // 5 already revealed (4 matches, 1 mismatch -> 80%)
      ...Array.from({ length: 4 }, (_, i) => [
        { id: `cm${i}`, created_at: 't', pair_id: `p${i + 1}`, user_id: 'me', choice: 'a' as const },
        { id: `co${i}`, created_at: 't', pair_id: `p${i + 1}`, user_id: 'other', choice: 'a' as const },
      ]).flat(),
      { id: 'cm5', created_at: 't', pair_id: 'p5', user_id: 'me', choice: 'a' },
      { id: 'co5', created_at: 't', pair_id: 'p5', user_id: 'other', choice: 'b' },
    ]
    let insertedP6 = false
    fromMock.mockImplementation((table: string) => ({
      select: () =>
        table === 'this_or_that_pairs'
          ? { order: async () => ({ data: pairs, error: null }) }
          : Object.assign(Promise.resolve({ data: choices, error: null }), {
              eq: async (_c: string, pid: string) => ({
                data:
                  pid === 'p6' && insertedP6
                    ? [
                        { user_id: 'me', choice: 'a' },
                        { user_id: 'other', choice: 'a' },
                      ]
                    : choices.filter((c) => c.pair_id === pid),
                error: null,
              }),
            }),
      insert: async (row: Record<string, unknown>) => {
        if (row.pair_id === 'p6') {
          insertedP6 = true
          choices.push(
            { id: 'c6m', created_at: 't', pair_id: 'p6', user_id: 'me', choice: 'a' },
            { id: 'c6o', created_at: 't', pair_id: 'p6', user_id: 'other', choice: 'a' },
          )
        }
        return { error: null }
      },
    }))

    await act(async () => {
      root.render(<ThisOrThatTab />)
    })

    expect(container.textContent).toContain('80% same brain 💞')

    // Go to card 6
    const nextBtn = () => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Next'))!
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        nextBtn().click()
      })
    }

    // Diagonal swipe (dx=-80, dy=90) must NOT submit p6
    const article = container.querySelector('article')!
    await act(async () => {
      article.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 100, bubbles: true }))
      article.dispatchEvent(new PointerEvent('pointerup', { clientX: 120, clientY: 190, bubbles: true }))
    })
    expect(insertedP6).toBe(false)

    // Clicking A6 inserts and post-insert fetch reveals partner match -> heart burst fires!
    const a6Btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'A6')!
    await act(async () => {
      a6Btn.click()
    })
    expect(insertedP6).toBe(true)
    expect(container.querySelector('.tot-heart-burst')).not.toBeNull()
  })
})
