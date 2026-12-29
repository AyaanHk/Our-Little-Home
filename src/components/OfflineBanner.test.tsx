import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, toastShowMock, refreshMock, sendPushMock } = vi.hoisted(() => ({
  insertMock: vi.fn<() => Promise<{ error: { code?: string; message?: string } | null }>>(async () => ({ error: null })),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  sendPushMock: vi.fn(async () => undefined),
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

vi.mock('../lib/notifications', () => ({
  formatPushTitle: (_k: string, name: string) => `${name} sent a note`,
  sendPushNotice: sendPushMock,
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
    insertMock.mockReset().mockResolvedValue({ error: null })
    toastShowMock.mockClear()
    refreshMock.mockClear()
    sendPushMock.mockClear()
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

  it('updates waiting count live while offline, deduplicates UUID inserts on 23505, and fires push on flush', async () => {
    const uuid1 = '11111111-1111-4111-8111-111111111111'
    const uuid2 = '22222222-2222-4222-8222-222222222222'

    await act(async () => {
      root.render(<OfflineBanner />)
    })
    expect(container.textContent).toBe('')

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(container.textContent).toContain("You're offline")

    // Live event updates count immediately while staying offline
    await act(async () => {
      enqueueOfflineAction('me', { kind: 'gratitude', body: 'So thankful for you', gratitudeKind: 'love' }, { clientId: uuid1 })
    })
    expect(container.textContent).toContain('1 waiting')

    await act(async () => {
      enqueueOfflineAction('me', { kind: 'note', noteKind: 'sweet', body: 'Already saved' }, { clientId: uuid2 })
    })
    expect(container.textContent).toContain('2 waiting')

    // Second insert simulates 23505 (already landed on prior flaky reconnect)
    insertMock
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate key value' } })

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(insertMock).toHaveBeenCalledWith({
      id: uuid1,
      author_id: 'me',
      body: 'So thankful for you',
      kind: 'love',
    })
    expect(countOfflineQueue('me')).toBe(0)
    expect(sendPushMock).toHaveBeenCalledTimes(1)
    expect(toastShowMock).toHaveBeenCalledWith({
      message: 'Back online — synced 2 sweet updates 💗',
    })
    expect(refreshMock).toHaveBeenCalled()
  })
})
