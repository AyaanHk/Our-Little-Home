import { makeUuid } from './id'

/**
 * Safe, non-sensitive offline actions.
 * Explicitly excludes: photo/voice uploads, password resets, secret wishlist reveals/approvals,
 * sealed capsules/letters, and locked hidden-until-both quiz/choice submits.
 * Canvas doodles (`kind: 'doodle'`) are small user-drawn PNG data URLs queued safely for later upload.
 */
export type OfflineActionKind = 'mood_orb' | 'note' | 'gratitude' | 'feeling' | 'goal_water' | 'doodle'

export type OfflineActionPayload =
  | { kind: 'mood_orb'; day: string; orb_color: string; orb_shape: string; note?: string | null }
  | { kind: 'note'; noteKind: 'sweet' | 'wish'; body: string; tag?: 'tiny' | 'medium' | 'lets_talk' | null }
  | { kind: 'gratitude'; body: string; gratitudeKind?: 'gratitude' | 'love' }
  | { kind: 'feeling'; to_id: string; feelingType: string; item?: string | null; note?: string | null }
  | { kind: 'goal_water'; goalId: string }
  | { kind: 'doodle'; title: string | null; dataUrl: string }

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
    v === 'note' ||
    v === 'gratitude' ||
    v === 'feeling' ||
    v === 'goal_water' ||
    v === 'doodle'
  )
}

/** Decodes a base64 `data:image/...;base64,...` URL into a Blob without invoking `fetch()`. */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  if (typeof dataUrl !== 'string') return null
  const comma = dataUrl.indexOf(',')
  if (comma === -1) return null
  const header = dataUrl.slice(0, comma)
  const body = dataUrl.slice(comma + 1)
  const match = /^data:([^;,]+);base64$/i.exec(header)
  if (!match || !body) return null
  try {
    const binary = atob(body)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: match[1] || 'image/png' })
  } catch {
    return null
  }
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

export type OfflineExecOutcome = 'ok' | 'retry' | 'permanent'

export interface FlushResult {
  synced: number
  failed: number
  dropped: number
  remaining: number
}

const inFlightFlushes = new Map<string, Promise<FlushResult>>()

/**
 * Classifies a Supabase/network error into:
 * - `'ok'`: duplicate key (`23505`) — item already landed on an earlier attempt
 * - `'retry'`: offline/network, expired JWT, 429, or 5xx — keep in queue
 * - `'permanent'`: database rejected payload/business rule (e.g. stale mood date) — drop with notice
 */
export function classifyOfflineError(err: unknown): OfflineExecOutcome {
  if (!err) return 'ok'
  const rec = typeof err === 'object' ? (err as { code?: unknown; status?: unknown; message?: unknown }) : null
  const code = typeof rec?.code === 'string' ? rec.code : ''
  const status = typeof rec?.status === 'number' ? rec.status : 0
  const msg =
    err instanceof Error
      ? err.message
      : typeof rec?.message === 'string'
        ? rec.message
        : String(err)

  if (code === '23505' || /duplicate key/i.test(msg)) return 'ok'
  if (isLikelyOfflineError(err)) return 'retry'
  if (
    status === 401 ||
    status === 429 ||
    status >= 500 ||
    code === 'PGRST301' ||
    /jwt|expired|token|not authenticated|auth session/i.test(msg)
  ) {
    return 'retry'
  }
  if (
    code.startsWith('22') ||
    code === '23502' ||
    code === '23503' ||
    code === '23514' ||
    code === 'P0001' ||
    code === '42501' ||
    status === 400 ||
    status === 404 ||
    status === 422
  ) {
    return 'permanent'
  }
  return 'retry'
}

/**
 * Replays queued actions in FIFO order using the provided executor.
 * Single-flight per user: concurrent calls share one promise so an item never runs twice.
 * Removes each item on `'ok'` (or `true`) or `'permanent'` (counted in `dropped`).
 * Stops early if the browser goes offline mid-flush.
 */
export function flushOfflineQueue(
  userId: string,
  execute: (item: OfflineQueueItem) => Promise<boolean | OfflineExecOutcome>,
): Promise<FlushResult> {
  const active = inFlightFlushes.get(userId)
  if (active) return active

  const run = (async (): Promise<FlushResult> => {
    const items = readRaw(userId)
    if (items.length === 0) return { synced: 0, failed: 0, dropped: 0, remaining: 0 }

    let synced = 0
    let failed = 0
    let dropped = 0
    for (const item of items) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        failed += 1
        break
      }
      try {
        const raw = await execute(item)
        const outcome: OfflineExecOutcome = raw === true ? 'ok' : raw === false ? 'retry' : raw
        if (outcome === 'ok') {
          removeOfflineAction(userId, item.clientId)
          synced += 1
        } else if (outcome === 'permanent') {
          removeOfflineAction(userId, item.clientId)
          dropped += 1
        } else {
          failed += 1
        }
      } catch {
        failed += 1
      }
    }

    return { synced, failed, dropped, remaining: readRaw(userId).length }
  })()

  inFlightFlushes.set(userId, run)
  void run.finally(() => {
    if (inFlightFlushes.get(userId) === run) {
      inFlightFlushes.delete(userId)
    }
  })
  return run
}
