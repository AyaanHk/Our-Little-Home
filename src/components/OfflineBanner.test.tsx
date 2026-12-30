import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { insertMock, rpcMock, storageUploadMock, storageRemoveMock, toastShowMock, refreshMock, sendPushMock, saveMoodMock } = vi.hoisted(() => ({
  insertMock: vi.fn<() => Promise<{ error: { code?: string; message?: string; status?: number } | null }>>(async () => ({ error: null })),
  rpcMock: vi.fn<() => Promise<{ error: { code?: string; message?: string; status?: number } | null }>>(async () => ({ error: null })),
  storageUploadMock: vi.fn<() => Promise<{ error: { code?: string; message?: string; status?: number } | null }>>(async () => ({ error: null })),
  storageRemoveMock: vi.fn(async () => ({ error: null })),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  sendPushMock: vi.fn(async () => undefined),
  saveMoodMock: vi.fn<() => Promise<{ ok: boolean; error: unknown }>>(async () => ({ ok: true, error: null })),
}))

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
    connectionDegraded: false,
    refresh: vi.fn(async () => undefined),
  }),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../lib/moodApi', () => ({
  saveMoodResult: saveMoodMock,
}))

vi.mock('../lib/notifications', () => ({
  formatPushTitle: (_k: string, name: string) => `${name} sent a note`,
  sendPushNotice: sendPushMock,
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({ insert: insertMock }),
    rpc: rpcMock,
    storage: {
      from: () => ({
        upload: storageUploadMock,
        remove: storageRemoveMock,
      }),
    },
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
    rpcMock.mockReset().mockResolvedValue({ error: null })
    storageUploadMock.mockReset().mockResolvedValue({ error: null })
    storageRemoveMock.mockReset().mockResolvedValue({ error: null })
    saveMoodMock.mockReset().mockResolvedValue({ ok: true, error: null })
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

  it('C3: waters once when online + focus fire together, drops permanently rejected mood, and supports Discard confirmation', async () => {
    const reqUuid = '33333333-3333-4333-8333-333333333333'
    enqueueOfflineAction('me', { kind: 'goal_water', goalId: 'goal-1' }, { clientId: reqUuid })
    enqueueOfflineAction(
      'me',
      { kind: 'mood_orb', day: '2026-12-01', orb_color: 'sky', orb_shape: 'cloud' },
      { clientId: '44444444-4444-4444-8444-444444444444' },
    )
    saveMoodMock.mockResolvedValueOnce({ ok: false, error: { code: 'P0001', message: 'mood day out of range' } })

    // Mount sync triggers automatically on mount while online; simultaneous online + focus must not double-water
    await act(async () => {
      root.render(<OfflineBanner />)
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('focus'))
    })

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(rpcMock).toHaveBeenCalledWith('water_goal', {
      p_goal_id: 'goal-1',
      p_request_id: reqUuid,
    })
    expect(countOfflineQueue('me')).toBe(0)
    expect(toastShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('Cleared 1 older update') }),
    )

    // Simulate going offline so a new queued item stays waiting for Discard confirmation
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
      enqueueOfflineAction('me', { kind: 'mood_orb', day: '2026-12-29', orb_color: 'blush', orb_shape: 'heart' })
    })
    await act(async () => {
      const discardBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.trim() === 'Discard',
      )!
      discardBtn.click()
    })
    expect(container.textContent).toContain('Discard waiting?')
    await act(async () => {
      const yesBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.trim() === 'Yes, discard',
      )!
      yesBtn.click()
    })
    expect(countOfflineQueue('me')).toBe(0)
  })

  it('syncs queued offline doodles to storage + doodles table and handles 23505 idempotently', async () => {
    const doodleUuid = '55555555-5555-4555-8555-555555555555'
    const sampleUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    enqueueOfflineAction(
      'me',
      { kind: 'doodle', title: 'Offline doodle', dataUrl: sampleUrl },
      { clientId: doodleUuid },
    )
    insertMock.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate key' } })

    await act(async () => {
      root.render(<OfflineBanner />)
    })

    expect(storageUploadMock).toHaveBeenCalledTimes(1)
    expect(storageUploadMock).toHaveBeenCalledWith(
      `doodles/me/${doodleUuid}.png`,
      expect.any(Blob),
      expect.objectContaining({ contentType: 'image/png', upsert: true }),
    )
    expect(insertMock).toHaveBeenCalledWith({
      id: doodleUuid,
      title: 'Offline doodle',
      photo_path: `doodles/me/${doodleUuid}.png`,
    })
    expect(countOfflineQueue('me')).toBe(0)
    expect(storageRemoveMock).not.toHaveBeenCalled()
  })
})
