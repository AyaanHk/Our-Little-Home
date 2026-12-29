import {
  MAX_OFFLINE_QUEUE,
  OFFLINE_QUEUE_EVENT,
  clearOfflineQueue,
  countOfflineQueue,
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

  it('flushes queued items in FIFO order and preserves failed items', async () => {
    enqueueOfflineAction('user-a', { kind: 'mood_orb', day: '2026-12-28', orb_color: 'blush', orb_shape: 'heart' }, { clientId: 'c1' })
    enqueueOfflineAction('user-a', { kind: 'feeling', to_id: 'user-b', feelingType: 'hug' }, { clientId: 'c2' })
    enqueueOfflineAction('user-a', { kind: 'goal_water', goalId: 'g1' }, { clientId: 'c3' })

    const seen: string[] = []
    const res = await flushOfflineQueue('user-a', async (item) => {
      seen.push(item.clientId)
      if (item.clientId === 'c2') return false
      return true
    })

    expect(seen).toEqual(['c1', 'c2', 'c3'])
    expect(res).toEqual({ synced: 2, failed: 1, remaining: 1 })
    expect(listOfflineQueue('user-a').map((i) => i.clientId)).toEqual(['c2'])
  })

  it('ignores malformed localStorage entries safely', () => {
    localStorage.setItem(
      'olc-offline-queue|user-a',
      JSON.stringify([
        { clientId: 'bad-kind', kind: 'password_reset', createdAt: 'x' },
        { clientId: 'good', kind: 'mood_note', day: '2026-12-28', note: 'cozy', createdAt: '2026-12-28T00:00:00Z' },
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
})
