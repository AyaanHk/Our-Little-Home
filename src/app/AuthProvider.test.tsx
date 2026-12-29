import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '@supabase/supabase-js'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { rpcMock, fromMock, getSessionMock, signOutMock, authState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  getSessionMock: vi.fn(),
  signOutMock: vi.fn(async () => ({ error: null })),
  authState: {
    cb: null as ((event: string, session: Session | null) => void) | null,
    unsubscribe: vi.fn(),
  },
}))

vi.mock('../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    auth: {
      onAuthStateChange: (cb: (event: string, session: Session | null) => void) => {
        authState.cb = cb
        return { data: { subscription: { unsubscribe: authState.unsubscribe } } }
      },
      getSession: getSessionMock,
      signOut: signOutMock,
    },
  },
}))

import { AuthProvider, useAuth } from './AuthProvider'

function makeSession(userId: string): Session {
  return { user: { id: userId } } as unknown as Session
}

function makeQuery(result: { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {
    select: () => q,
    limit: () => q,
    maybeSingle: () => Promise.resolve(result),
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  }
  return q
}

describe('AuthProvider claim_first_login deduplication', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    rpcMock.mockReset()
    fromMock.mockReset()
    getSessionMock.mockReset()
    signOutMock.mockClear()
    authState.cb = null
    authState.unsubscribe.mockClear()

    rpcMock.mockResolvedValue({ data: null, error: null })
    fromMock.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return makeQuery({
          data: [
            { id: 'u1', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: '2026-12-01T00:00:00Z', names_chosen: true },
            { id: 'u2', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b', first_login_at: '2026-12-01T00:00:00Z', names_chosen: true },
          ],
          error: null,
        })
      }
      if (table === 'app_settings') {
        return makeQuery({ data: { id: 1, site_name: 'Our Little Corner', start_date: '2026-12-01' }, error: null })
      }
      return makeQuery({ data: null, error: null })
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('calls claim_first_login once on initial session and skips it on subsequent refresh()', async () => {
    let api!: ReturnType<typeof useAuth>
    function Probe() {
      api = useAuth()
      return <div>{`${api.status}|${api.profile?.display_name ?? ''}`}</div>
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })

    expect(container.textContent).toBe('ready|Sunny')
    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(rpcMock).toHaveBeenCalledWith('claim_first_login', expect.objectContaining({ tz: expect.any(String) }))
    const initialProfilesReads = fromMock.mock.calls.filter(([t]) => t === 'profiles').length
    expect(initialProfilesReads).toBe(1)

    // Subsequent refresh() (e.g. from Realtime profiles event or settings save) must NOT re-call claim_first_login
    await act(async () => {
      await api.refresh()
    })

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(fromMock.mock.calls.filter(([t]) => t === 'profiles').length).toBe(2)
    expect(fromMock.mock.calls.filter(([t]) => t === 'app_settings').length).toBe(2)
    expect(container.textContent).toBe('ready|Sunny')
  })

  it('deduplicates concurrent INITIAL_SESSION and SIGNED_IN events to one claim_first_login RPC', async () => {
    let resolveClaim!: (v: { data: null; error: null }) => void
    rpcMock.mockImplementation(
      () =>
        new Promise<{ data: null; error: null }>((resolve) => {
          resolveClaim = resolve
        }),
    )

    function Probe() {
      const { status } = useAuth()
      return <div>{status}</div>
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      authState.cb?.('SIGNED_IN', makeSession('u1'))
      vi.advanceTimersByTime(0)
    })

    expect(rpcMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveClaim({ data: null, error: null })
      await Promise.resolve()
    })

    expect(container.textContent).toBe('ready')
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('retries claim_first_login on refresh() if the initial claim failed transiently', async () => {
    rpcMock
      .mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValueOnce({ data: null, error: null })

    let api!: ReturnType<typeof useAuth>
    function Probe() {
      api = useAuth()
      return <div>{api.status}</div>
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })

    expect(container.textContent).toBe('connection-error')
    expect(rpcMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await api.refresh()
    })

    expect(container.textContent).toBe('ready')
    expect(rpcMock).toHaveBeenCalledTimes(2)
  })

  it('resets claimed state on sign-out so a subsequent sign-in runs claim_first_login once again', async () => {
    function Probe() {
      const { status } = useAuth()
      return <div>{status}</div>
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })
    expect(container.textContent).toBe('ready')
    expect(rpcMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      authState.cb?.('SIGNED_OUT', null)
      await vi.runAllTimersAsync()
    })
    expect(container.textContent).toBe('signed-out')

    await act(async () => {
      authState.cb?.('SIGNED_IN', makeSession('u1'))
      await vi.runAllTimersAsync()
    })
    expect(container.textContent).toBe('ready')
    expect(rpcMock).toHaveBeenCalledTimes(2)
  })

  it('C1: skips reload on repeated SIGNED_IN for same user and preserves typed edits when refresh fails', async () => {
    let api!: ReturnType<typeof useAuth>
    function Probe() {
      api = useAuth()
      return (
        <div>
          <span data-testid="state">{`${api.status}|${api.connectionDegraded ? 'degraded' : 'ok'}`}</span>
          {api.status === 'ready' && <textarea defaultValue="" aria-label="draft note" />}
        </div>
      )
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })

    const textarea = container.querySelector('textarea')!
    textarea.value = 'Love you to the moon'
    const profilesBefore = fromMock.mock.calls.filter(([t]) => t === 'profiles').length

    // Repeated SIGNED_IN for the same ready user must NOT trigger a reload
    await act(async () => {
      authState.cb?.('SIGNED_IN', makeSession('u1'))
      await vi.runAllTimersAsync()
    })
    expect(fromMock.mock.calls.filter(([t]) => t === 'profiles').length).toBe(profilesBefore)
    expect(container.querySelector('textarea')?.value).toBe('Love you to the moon')

    // Simulated server error on refresh keeps screen and typed note intact
    fromMock.mockImplementation(() => makeQuery({ data: null, error: { message: '503 Service Unavailable' } }))
    await act(async () => {
      await api.refresh()
    })
    expect(container.querySelector('[data-testid="state"]')?.textContent).toBe('ready|degraded')
    expect(container.querySelector('textarea')?.value).toBe('Love you to the moon')

    // Simulated network throw also keeps screen and typed note intact
    fromMock.mockImplementation(() => {
      throw new Error('TypeError: Failed to fetch')
    })
    await act(async () => {
      await api.refresh()
    })
    expect(container.querySelector('[data-testid="state"]')?.textContent).toBe('ready|degraded')
    expect(container.querySelector('textarea')?.value).toBe('Love you to the moon')

    // Real lost membership (P0001) still locks the app immediately and clears the cache
    fromMock.mockImplementation(() => makeQuery({ data: null, error: { code: 'P0001', message: 'not a member' } }))
    await act(async () => {
      await api.refresh()
    })
    expect(container.querySelector('[data-testid="state"]')?.textContent).toBe('no-access|ok')
    expect(localStorage.getItem('olc-auth-cache|u1')).toBeNull()
  })

  it('C1: hydrates cached profile on offline cold start and clears cache on sign-out', async () => {
    localStorage.setItem(
      'olc-auth-cache|u1',
      JSON.stringify({
        profile: { id: 'u1', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: '2026-12-01T00:00:00Z', names_chosen: true },
        other: null,
        settings: { id: 1, site_name: 'Our Little Home', start_date: '2026-12-22' },
        cachedAt: '2026-12-29T00:00:00Z',
      }),
    )
    rpcMock.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } })
    fromMock.mockImplementation(() => makeQuery({ data: null, error: { message: 'TypeError: Failed to fetch' } }))

    let api!: ReturnType<typeof useAuth>
    function Probe() {
      api = useAuth()
      return <div>{`${api.status}|${api.connectionDegraded ? 'degraded' : 'ok'}|${api.profile?.display_name ?? ''}`}</div>
    }

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })

    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })
    expect(container.textContent).toBe('ready|degraded|Sunny')

    await act(async () => {
      await api.signOut()
    })
    expect(localStorage.getItem('olc-auth-cache|u1')).toBeNull()
    expect(signOutMock).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('S14: clears note drafts and unsubscribes push subscription on local sign-out', async () => {
    localStorage.setItem('olc-note-draft|u1', JSON.stringify({ kind: 'sweet', body: 'draft', tag: 'tiny', isDraft: false }))
    const unsubMock = vi.fn(async () => true)
    const delEq2 = vi.fn(async () => ({ error: null }))
    const delEq1 = vi.fn(() => ({ eq: delEq2 }))
    const prevSw = navigator.serviceWorker
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', unsubscribe: unsubMock })),
          },
        })),
      },
    })
    fromMock.mockImplementation((table: string) => {
      if (table === 'push_subscriptions') {
        return { delete: () => ({ eq: delEq1 }) }
      }
      if (table === 'profiles') {
        return makeQuery({
          data: [
            { id: 'u1', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: '2026-12-01T00:00:00Z', names_chosen: true },
          ],
          error: null,
        })
      }
      return makeQuery({ data: { id: 1, site_name: 'Our Little Corner', start_date: '2026-12-01' }, error: null })
    })

    let api!: ReturnType<typeof useAuth>
    function Probe() {
      api = useAuth()
      return <div>{api.status}</div>
    }
    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
    })
    await act(async () => {
      authState.cb?.('INITIAL_SESSION', makeSession('u1'))
      await vi.runAllTimersAsync()
    })
    await act(async () => {
      await api.signOut()
    })
    expect(unsubMock).toHaveBeenCalledTimes(1)
    expect(delEq1).toHaveBeenCalledWith('user_id', 'u1')
    expect(delEq2).toHaveBeenCalledWith('endpoint', 'https://fcm.googleapis.com/fcm/send/abc')
    expect(localStorage.getItem('olc-note-draft|u1')).toBeNull()
    expect(signOutMock).toHaveBeenCalledWith({ scope: 'local' })

    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: prevSw })
  })
})
