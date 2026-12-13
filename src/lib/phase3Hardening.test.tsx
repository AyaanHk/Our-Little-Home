import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { classifyAuthLoad, isNotMemberError } from './authStatus'
import { useLoad } from './useLoad'
import { ToastProvider, useToast } from '../app/Toast'

// Let React know we are in an act() test environment.
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fromMock, rpcMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  isConfigured: true,
  supabase: {
    from: fromMock,
    rpc: rpcMock,
  },
}))

import { loadCornerData } from './cornerData'

function makeQuery(result: { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    neq: () => q,
    is: () => q,
    lte: () => q,
    gte: () => q,
    order: () => q,
    limit: () => q,
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  }
  return q
}

describe('classifyAuthLoad', () => {
  it('returns ready when queries succeed and profile exists', () => {
    expect(classifyAuthLoad({ claimedError: null, profilesError: null, hasProfile: true })).toBe('ready')
  })

  it('returns no-access when queries succeed cleanly without a matching profile', () => {
    expect(classifyAuthLoad({ claimedError: null, profilesError: null, hasProfile: false })).toBe('no-access')
  })

  it('returns no-access for explicit not-a-member or permission errors', () => {
    expect(isNotMemberError({ code: 'P0001', message: 'not a member' })).toBe(true)
    expect(
      classifyAuthLoad({
        claimedError: { code: 'P0001', message: 'not a member' },
        profilesError: null,
        hasProfile: false,
      }),
    ).toBe('no-access')
    expect(
      classifyAuthLoad({
        claimedError: null,
        profilesError: { code: '42501', message: 'permission denied' },
        hasProfile: false,
      }),
    ).toBe('no-access')
  })

  it('returns connection-error for offline or network fetch failures', () => {
    expect(
      classifyAuthLoad({
        claimedError: { message: 'TypeError: Failed to fetch' },
        profilesError: { message: 'TypeError: Failed to fetch' },
        hasProfile: false,
      }),
    ).toBe('connection-error')
    expect(
      classifyAuthLoad({
        claimedError: { message: '503 Service Unavailable' },
        profilesError: null,
        hasProfile: false,
      }),
    ).toBe('connection-error')
  })
})

describe('loadCornerData question caching and care-package split', () => {
  beforeEach(() => {
    fromMock.mockReset()
    rpcMock.mockReset()
  })

  it('reuses todays_question return value, skips it when cached for the same day, and splits care packages', async () => {
    const queriedTables: string[] = []
    rpcMock.mockImplementation((name: string) => {
      if (name === 'todays_question') {
        return Promise.resolve({ data: [{ question_id: 'q-today', question_text: 'Hi?', category: 'gentle' }], error: null })
      }
      return Promise.resolve({ data: [], error: null })
    })
    fromMock.mockImplementation((table: string) => {
      queriedTables.push(table)
      if (table === 'question_answers') {
        return makeQuery({ data: [{ author_id: 'me' }], error: null })
      }
      if (table === 'feelings') {
        return makeQuery({
          data: [
            { id: 'f1', type: 'care-package', from_id: 'other', item: 'tea', note: null, created_at: '2026-12-10T09:00:00Z', seen_at: null },
            { id: 'f2', type: 'hug', from_id: 'other', item: null, note: null, created_at: '2026-12-10T09:05:00Z', seen_at: null },
          ],
          error: null,
        })
      }
      return makeQuery({ data: [], error: null })
    })

    const first = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:00:00Z'))
    expect(first.hasQuestionToday).toBe(true)
    expect(first.todayQuestionId).toBe('q-today')
    expect(first.answers).toEqual([{ author_id: 'me' }])
    expect(first.carePackagesUnseen).toBe(1)
    expect(first.feelingsUnseen).toBe(1)
    expect(queriedTables).not.toContain('daily_question_assignments')
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(1)

    // Second load on the same day with cachedQuestion skips todays_question RPC
    const second = await loadCornerData('me', 'UTC', new Date('2026-12-10T10:05:00Z'), {
      day: first.day,
      questionId: first.todayQuestionId!,
    })
    expect(second.todayQuestionId).toBe('q-today')
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(1)

    // Next calendar day invokes todays_question again
    await loadCornerData('me', 'UTC', new Date('2026-12-11T01:00:00Z'), {
      day: first.day,
      questionId: first.todayQuestionId!,
    })
    expect(rpcMock.mock.calls.filter(([n]) => n === 'todays_question')).toHaveLength(2)
  })
})

describe('useLoad visibility pause and non-destructive refresh failure', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('keeps loaded data on failed poll and pauses polling while hidden', async () => {
    let calls = 0
    const fetcher = vi.fn(async () => {
      calls += 1
      if (calls === 2) throw new Error('network blip')
      return `value-${calls}`
    })

    function Probe() {
      const state = useLoad(fetcher, 'k1', 1000)
      return (
        <div data-testid="probe">
          {state.data ?? 'none'}|{state.failed ? 'failed' : 'ok'}
        </div>
      )
    }

    await act(async () => {
      root.render(<Probe />)
    })
    expect(container.textContent).toBe('value-1|ok')

    // Next poll fails: loaded data stays visible and failed flag is set
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(container.textContent).toBe('value-1|failed')
    expect(fetcher).toHaveBeenCalledTimes(2)

    // Hide the tab: polling must stop
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(5000)
    })
    expect(fetcher).toHaveBeenCalledTimes(2)

    // Show the tab: refreshes immediately and resumes polling
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(container.textContent).toBe('value-3|ok')
  })
})

describe('ToastProvider actionable toast protection', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('does not clobber an active Undo toast when a status toast arrives, and supports multiple Undo toasts', async () => {
    const undoA = vi.fn()
    const undoB = vi.fn()
    let api!: ReturnType<typeof useToast>

    function Harness() {
      api = useToast()
      return null
    }

    await act(async () => {
      root.render(
        <ToastProvider>
          <Harness />
        </ToastProvider>,
      )
    })

    await act(async () => {
      api.show({ message: 'Note A deleted', actionLabel: 'Undo', onAction: undoA, durationMs: 10_000 })
      api.show({ message: 'Saved ☁️', durationMs: 4000 })
      api.show({ message: 'Note B deleted', actionLabel: 'Undo', onAction: undoB, durationMs: 10_000 })
    })

    expect(container.textContent).toContain('Note A deleted')
    expect(container.textContent).toContain('Note B deleted')
    expect(container.textContent).toContain('Saved ☁️')

    const buttons = container.querySelectorAll('button')
    expect(buttons).toHaveLength(2)

    await act(async () => {
      buttons[0].click()
    })
    expect(undoA).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toContain('Note A deleted')
    expect(container.textContent).toContain('Note B deleted')
  })
})
