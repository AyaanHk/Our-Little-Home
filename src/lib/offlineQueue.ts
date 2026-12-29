import { makeUuid } from './id'

/**
 * Safe, non-sensitive, non-file offline actions ONLY.
 * Explicitly excludes: photo/voice uploads, password resets, secret wishlist reveals/approvals,
 * sealed capsules/letters, and locked hidden-until-both quiz/choice submits.
 */
export type OfflineActionKind = 'mood_orb' | 'mood_note' | 'note' | 'gratitude' | 'feeling' | 'goal_water'

export type OfflineActionPayload =
  | { kind: 'mood_orb'; day: string; orb_color: string; orb_shape: string; note?: string | null }
  | { kind: 'mood_note'; day: string; note: string }
  | { kind: 'note'; noteKind: 'sweet' | 'wish'; body: string; tag?: 'tiny' | 'medium' | 'lets_talk' | null }
  | { kind: 'gratitude'; body: string; gratitudeKind?: 'gratitude' | 'love' }
  | { kind: 'feeling'; to_id: string; feelingType: string; item?: string | null; note?: string | null }
  | { kind: 'goal_water'; goalId: string }

export type OfflineQueueItem = OfflineActionPayload & {
  clientId: string
  createdAt: string
}

const KEY_PREFIX = 'olc-offline-queue|'
export const OFFLINE_QUEUE_EVENT = 'olc-offline-queue'
export const MAX_OFFLINE_QUEUE = 50

export function isLikelyOfflineError(err?: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (!err) return false
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
        ? String((err as { message?: unknown }).message)
        : String(err)
  return /failed to fetch|network|offline|load failed|fetch failed|timeout/i.test(msg)
}

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`
}

function isValidKind(v: unknown): v is OfflineActionKind {
  return (
    v === 'mood_orb' ||
    v === 'mood_note' ||
    v === 'note' ||
    v === 'gratitude' ||
    v === 'feeling' ||
    v === 'goal_water'
  )
}

function readRaw(userId: string): OfflineQueueItem[] {
  if (!userId || typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is OfflineQueueItem =>
        Boolean(item && typeof item === 'object' && typeof item.clientId === 'string' && isValidKind(item.kind)),
    )
  } catch {
    return []
  }
}

function writeRaw(userId: string, items: OfflineQueueItem[]): void {
  if (!userId || typeof localStorage === 'undefined') return
  try {
    if (items.length === 0) localStorage.removeItem(storageKey(userId))
    else localStorage.setItem(storageKey(userId), JSON.stringify(items))
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  if (typeof window !== 'undefined' && typeof Event !== 'undefined') {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_EVENT))
  }
}

export function listOfflineQueue(userId: string): OfflineQueueItem[] {
  return readRaw(userId)
}

export function countOfflineQueue(userId: string): number {
  return readRaw(userId).length
}

/**
 * Adds a safe offline action with client-generated `clientId` deduplication.
 * Capped at `MAX_OFFLINE_QUEUE` (50 items); oldest item drops if full.
 */
export function enqueueOfflineAction(
  userId: string,
  payload: OfflineActionPayload,
  opts: { clientId?: string; createdAt?: string } = {},
): OfflineQueueItem {
  const existing = readRaw(userId)
  const clientId = opts.clientId ?? makeUuid()
  const dupe = existing.find((i) => i.clientId === clientId)
  if (dupe) return dupe

  const entry: OfflineQueueItem = {
    ...payload,
    clientId,
    createdAt: opts.createdAt ?? new Date().toISOString(),
  }
  const next = [...existing, entry]
  if (next.length > MAX_OFFLINE_QUEUE) {
    next.splice(0, next.length - MAX_OFFLINE_QUEUE)
  }
  writeRaw(userId, next)
  return entry
}

export function removeOfflineAction(userId: string, clientId: string): void {
  const existing = readRaw(userId)
  const next = existing.filter((i) => i.clientId !== clientId)
  if (next.length !== existing.length) writeRaw(userId, next)
}

export function clearOfflineQueue(userId: string): void {
  writeRaw(userId, [])
}

export interface FlushResult {
  synced: number
  failed: number
  remaining: number
}

/**
 * Replays queued actions in FIFO order using the provided executor.
 * Removes each item only if `execute(item)` returns `true`.
 * Stops early if the browser goes offline mid-flush.
 */
export async function flushOfflineQueue(
  userId: string,
  execute: (item: OfflineQueueItem) => Promise<boolean>,
): Promise<FlushResult> {
  const items = readRaw(userId)
  if (items.length === 0) return { synced: 0, failed: 0, remaining: 0 }

  let synced = 0
  let failed = 0
  for (const item of items) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      failed += 1
      break
    }
    try {
      const ok = await execute(item)
      if (ok) {
        removeOfflineAction(userId, item.clientId)
        synced += 1
      } else {
        failed += 1
      }
    } catch {
      failed += 1
    }
  }

  return { synced, failed, remaining: readRaw(userId).length }
}
