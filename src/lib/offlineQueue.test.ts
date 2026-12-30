import {
  MAX_OFFLINE_QUEUE,
  OFFLINE_QUEUE_EVENT,
  clearOfflineQueue,
  countOfflineQueue,
  dataUrlToBlob,
  enqueueOfflineAction,
  flushOfflineQueue,
  isLikelyOfflineError,
  listOfflineQueue,
  removeOfflineAction,
} from './offlineQueue'

describe('offlineQueue', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('enqueues safe offline actions, deduplicates by clientId, and isolates users', () => {
    const first = enqueueOfflineAction(
      'user-a',
      { kind: 'note', noteKind: 'sweet', body: 'Miss you!' },
      { clientId: 'cid-1', createdAt: '2026-12-28T01:00:00Z' },
    )
    const dupe = enqueueOfflineAction(
      'user-a',
      { kind: 'note', noteKind: 'sweet', body: 'Duplicate attempt' },
      { clientId: 'cid-1', createdAt: '2026-12-28T01:01:00Z' },
    )
    enqueueOfflineAction('user-b', { kind: 'goal_water', goalId: 'g-1' }, { clientId: 'cid-b' })

    expect(dupe).toEqual(first)
    expect(countOfflineQueue('user-a')).toBe(1)
    expect(countOfflineQueue('user-b')).toBe(1)
    expect(listOfflineQueue('user-a')[0].kind).toBe('note')

    removeOfflineAction('user-a', 'cid-1')
    expect(countOfflineQueue('user-a')).toBe(0)
    expect(countOfflineQueue('user-b')).toBe(1)
  })

  it('caps queue size at MAX_OFFLINE_QUEUE (dropping oldest first)', () => {
    for (let i = 0; i < MAX_OFFLINE_QUEUE + 5; i += 1) {
      enqueueOfflineAction(
        'user-a',
        { kind: 'gratitude', body: `thank you ${i}` },
        { clientId: `c-${i}` },
      )
    }
    const items = listOfflineQueue('user-a')
    expect(items).toHaveLength(MAX_OFFLINE_QUEUE)
    expect(items[0].clientId).toBe('c-5')
    expect(items[items.length - 1].clientId).toBe(`c-${MAX_OFFLINE_QUEUE + 4}`)

    clearOfflineQueue('user-a')
    expect(countOfflineQueue('user-a')).toBe(0)
  })

  it('flushes queued items in FIFO order, preserves retry items, and drops permanent rejections', async () => {
    enqueueOfflineAction('user-a', { kind: 'mood_orb', day: '2026-12-28', orb_color: 'blush', orb_shape: 'heart' }, { clientId: 'c1' })
    enqueueOfflineAction('user-a', { kind: 'feeling', to_id: 'user-b', feelingType: 'hug' }, { clientId: 'c2' })
    enqueueOfflineAction('user-a', { kind: 'goal_water', goalId: 'g1' }, { clientId: 'c3' })
    enqueueOfflineAction('user-a', { kind: 'mood_orb', day: '2026-12-01', orb_color: 'sky', orb_shape: 'cloud' }, { clientId: 'c4' })

    const seen: string[] = []
    const res = await flushOfflineQueue('user-a', async (item) => {
      seen.push(item.clientId)
      if (item.clientId === 'c2') return false
      if (item.clientId === 'c4') return 'permanent'
      return true
    })

    expect(seen).toEqual(['c1', 'c2', 'c3', 'c4'])
    expect(res).toEqual({ synced: 2, failed: 1, dropped: 1, remaining: 1 })
    expect(listOfflineQueue('user-a').map((i) => i.clientId)).toEqual(['c2'])
  })

  it('C3: runs single-flight when flushOfflineQueue is invoked concurrently for the same user', async () => {
    enqueueOfflineAction('user-a', { kind: 'goal_water', goalId: 'g1' }, { clientId: 'req-1' })
    let calls = 0
    const executor = async () => {
      calls += 1
      await Promise.resolve()
      return 'ok' as const
    }
    const [r1, r2] = await Promise.all([
      flushOfflineQueue('user-a', executor),
      flushOfflineQueue('user-a', executor),
    ])
    expect(calls).toBe(1)
    expect(r1).toEqual(r2)
    expect(r1.synced).toBe(1)
    expect(countOfflineQueue('user-a')).toBe(0)
  })

  it('ignores malformed localStorage entries safely', () => {
    localStorage.setItem(
      'olc-offline-queue|user-a',
      JSON.stringify([
        { clientId: 'bad-kind', kind: 'password_reset', createdAt: 'x' },
        { clientId: 'removed-kind', kind: 'mood_note', day: '2026-12-28', note: 'old', createdAt: '2026-12-28T00:00:00Z' },
        { clientId: 'good', kind: 'mood_orb', day: '2026-12-28', orb_color: 'sunny', orb_shape: 'circle', createdAt: '2026-12-28T00:00:00Z' },
      ]),
    )
    expect(listOfflineQueue('user-a').map((i) => i.clientId)).toEqual(['good'])
  })

  it('dispatches OFFLINE_QUEUE_EVENT on mutations and detects offline errors', () => {
    const events: string[] = []
    const onEvt = () => events.push(OFFLINE_QUEUE_EVENT)
    window.addEventListener(OFFLINE_QUEUE_EVENT, onEvt)
    enqueueOfflineAction('user-a', { kind: 'gratitude', body: 'hi', gratitudeKind: 'love' }, { clientId: 'evt-1' })
    removeOfflineAction('user-a', 'evt-1')
    window.removeEventListener(OFFLINE_QUEUE_EVENT, onEvt)
    expect(events).toHaveLength(2)

    expect(isLikelyOfflineError(new Error('TypeError: Failed to fetch'))).toBe(true)
    expect(isLikelyOfflineError({ message: 'NetworkError when attempting to fetch resource' })).toBe(true)
    expect(isLikelyOfflineError({ message: 'row-level security policy violation' })).toBe(false)
  })

  it('queues doodle actions and decodes data URLs safely into Blobs', () => {
    const sampleUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    enqueueOfflineAction(
      'user-a',
      { kind: 'doodle', title: 'Cozy cloud', dataUrl: sampleUrl },
      { clientId: 'doodle-1' },
    )
    const items = listOfflineQueue('user-a')
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('doodle')

    const blob = dataUrlToBlob(sampleUrl)
    expect(blob).not.toBeNull()
    expect(blob!.type).toBe('image/png')
    expect(blob!.size).toBeGreaterThan(0)
    expect(dataUrlToBlob('not-a-data-url')).toBeNull()
  })
})
