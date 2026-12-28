import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, toastShowMock, refreshMock } = vi.hoisted(() => ({
  insertMock: vi.fn(async () => ({ error: null })),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
  }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({ insert: insertMock }),
    rpc: async () => ({ error: null }),
  },
}))

import { OfflineBanner } from './OfflineBanner'
import { countOfflineQueue, enqueueOfflineAction } from '../lib/offlineQueue'

describe('OfflineBanner', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const origOnLine = navigator.onLine

  beforeEach(() => {
    localStorage.clear()
    insertMock.mockClear()
    toastShowMock.mockClear()
    refreshMock.mockClear()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: origOnLine })
  })

  it('stays hidden when online with empty queue, shows offline pill when offline, and flushes queued actions on reconnect', async () => {
    await act(async () => {
      root.render(<OfflineBanner />)
    })
    expect(container.textContent).toBe('')

    enqueueOfflineAction('me', { kind: 'gratitude', body: 'So thankful for you' }, { clientId: 'q1' })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(container.textContent).toContain("You're offline")
    expect(container.textContent).toContain('1 waiting')

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(insertMock).toHaveBeenCalledWith({ author_id: 'me', body: 'So thankful for you' })
    expect(countOfflineQueue('me')).toBe(0)
    expect(toastShowMock).toHaveBeenCalledWith({
      message: 'Back online — synced 1 sweet update 💗',
    })
    expect(refreshMock).toHaveBeenCalled()
  })
})
