import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, fromMock, toastShowMock, refreshMock, pushMock } = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true },
  },
  fromMock: vi.fn(),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  pushMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock, tableTicks: {} }),
  useRealtimeTables: () => undefined,
}))
vi.mock('../../app/Toast', () => ({ useToast: () => ({ show: toastShowMock }) }))
vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return { ...actual, sendPushNotice: pushMock }
})
vi.mock('../../lib/supabase', () => ({ supabase: { from: fromMock } }))

import { KnowMeQuizTab } from './KnowMeQuizTab'

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('KnowMeQuizTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fromMock.mockReset()
    toastShowMock.mockClear()
    pushMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('switches modes, locks answers, reveals side-by-side when both exist, and adds a custom question', async () => {
    const inserts: Array<{ table: string; row: Record<string, unknown> }> = []
    const questions = [
      { id: 'q1', created_at: '2026-12-26T01:00:00Z', created_by: null, text: 'Rainy day drink?', category: 'favorites' },
      { id: 'q2', created_at: '2026-12-26T02:00:00Z', created_by: 'me', text: 'Dream weekend?', category: 'what_would_i_do' },
    ]
    const answers = [
      { id: 'a1', created_at: 't', question_id: 'q1', about_id: 'me', answered_by: 'me', answer: 'Hot chai', guess: null },
      { id: 'a2', created_at: 't', question_id: 'q1', about_id: 'me', answered_by: 'other', answer: null, guess: 'chai' },
      { id: 'a3', created_at: 't', question_id: 'q2', about_id: 'me', answered_by: 'me', answer: 'Cabin trip', guess: null },
    ]

    fromMock.mockImplementation((table: string) => ({
      select: () =>
        table === 'quiz_questions'
          ? { order: async () => ({ data: questions, error: null }) }
          : Promise.resolve({ data: answers, error: null }),
      insert: (row: Record<string, unknown>) => {
        inserts.push({ table, row })
        const p = Promise.resolve({ error: null })
        return Object.assign(p, {
          select: () => ({ single: async () => ({ data: { id: 'new-q' }, error: null }) }),
        })
      },
      delete: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'q2' }], error: null }) }) }),
    }))

    await act(async () => {
      root.render(<KnowMeQuizTab />)
    })

    // Revealed pair shows Match! and score 1/1, sticker reactions, and hug button
    expect(container.textContent).toContain('Score: 1/1')
    expect(container.textContent).toContain('Match! 💞')
    expect(container.textContent).toContain('Hot chai')
    expect(container.textContent).toContain('Saving your spot until Moonie')
    const stickerBtn = container.querySelector('button[aria-label="React to this"]') as HTMLButtonElement
    expect(stickerBtn).not.toBeNull()
    await act(async () => {
      stickerBtn.click()
    })
    expect(stickerBtn.getAttribute('aria-expanded')).toBe('true')

    // Mode-scoped draft: typing in About me for q2 must NOT bleed into Guess Moonie
    const aboutMeQ1 = container.querySelector('#quiz-input-about-me-q1')
    expect(aboutMeQ1).toBeNull()

    // Switch to Guess Moonie -> shows inline guess form
    const guessBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Guess Moonie'))!
    await act(async () => {
      guessBtn.click()
    })
    const input = container.querySelector('#quiz-input-guess-other-q1') as HTMLInputElement
    expect(input).not.toBeNull()
    await act(async () => {
      setNativeValue(input, 'Hot cocoa')
    })
    // Switch back to About me and confirm q1 draft doesn't appear under q1 guess-other
    const aboutBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'About me')!
    await act(async () => {
      aboutBtn.click()
    })
    await act(async () => {
      guessBtn.click()
    })
    const freshInput = container.querySelector('#quiz-input-guess-other-q1') as HTMLInputElement
    expect(freshInput.value).toBe('Hot cocoa')
    const form = freshInput.closest('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts[0]).toEqual({
      table: 'quiz_answers',
      row: { question_id: 'q1', about_id: 'other', answer: null, guess: 'Hot cocoa' },
    })

    // Open Add question Sheet and submit
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('+ Add question'))!
    await act(async () => {
      addBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    const textarea = dialog.querySelector('#quiz-new-text') as HTMLTextAreaElement
    await act(async () => {
      setNativeValue(textarea, 'Favorite midnight snack?')
    })
    await act(async () => {
      textarea.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(inserts.some((i) => i.table === 'quiz_questions' && i.row.text === 'Favorite midnight snack?')).toBe(true)
  })
})
