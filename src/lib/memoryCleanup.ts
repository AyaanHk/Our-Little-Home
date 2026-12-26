import { supabase } from './supabase'

export type MemoryDeleteKind = 'timeline' | 'corkboard'

export interface PendingMemoryDelete {
  kind: MemoryDeleteKind
  id: string
  photoPath: string | null
  purgeAt: number
}

const pendingHardDeletes = new Map<string, ReturnType<typeof setTimeout>>()
const PENDING_DELETES_KEY = 'olc:pending-memory-deletes'
const UNDO_GRACE_MS = 12_000

function entryKey(kind: MemoryDeleteKind, id: string): string {
  return `${kind}:${id}`
}

function readPendingDeletes(): PendingMemoryDelete[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(PENDING_DELETES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is PendingMemoryDelete =>
        Boolean(item) &&
        typeof item === 'object' &&
        ((item as PendingMemoryDelete).kind === 'timeline' || (item as PendingMemoryDelete).kind === 'corkboard') &&
        typeof (item as PendingMemoryDelete).id === 'string' &&
        typeof (item as PendingMemoryDelete).purgeAt === 'number',
    )
  } catch {
    return []
  }
}

function writePendingDeletes(entries: PendingMemoryDelete[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    if (entries.length === 0) {
      window.localStorage.removeItem(PENDING_DELETES_KEY)
    } else {
      window.localStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(entries))
    }
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

function upsertPendingDelete(entry: PendingMemoryDelete): void {
  const key = entryKey(entry.kind, entry.id)
  const rest = readPendingDeletes().filter((e) => entryKey(e.kind, e.id) !== key)
  writePendingDeletes([...rest, entry])
}

function removePendingDelete(kind: MemoryDeleteKind, id: string): void {
  const key = entryKey(kind, id)
  const current = readPendingDeletes()
  const next = current.filter((e) => entryKey(e.kind, e.id) !== key)
  if (next.length !== current.length) writePendingDeletes(next)
}

/** Schedules permanent DB/storage removal after the 10-second Undo window closes (persisted across reloads). */
export function scheduleMemoryHardDelete(
  kind: MemoryDeleteKind,
  id: string,
  executor: () => Promise<void>,
  delayMs = 10_500,
  photoPath: string | null = null,
): void {
  const key = entryKey(kind, id)
  const existing = pendingHardDeletes.get(key)
  if (existing) clearTimeout(existing)
  upsertPendingDelete({ kind, id, photoPath, purgeAt: Date.now() + delayMs })
  const timer = setTimeout(() => {
    pendingHardDeletes.delete(key)
    removePendingDelete(kind, id)
    void executor().catch(() => undefined)
  }, delayMs)
  pendingHardDeletes.set(key, timer)
}

/** True when a memory delete is currently inside the active client-side Undo window (S4). */
export function isPendingMemoryDelete(kind: MemoryDeleteKind, id: string): boolean {
  const key = entryKey(kind, id)
  if (pendingHardDeletes.has(key)) return true
  return readPendingDeletes().some((e) => entryKey(e.kind, e.id) === key && e.purgeAt > Date.now())
}

/** Cancels a scheduled permanent memory deletion (called immediately when Undo is tapped). */
export function cancelMemoryHardDelete(kind: MemoryDeleteKind, id: string): boolean {
  const key = entryKey(kind, id)
  const existing = pendingHardDeletes.get(key)
  removePendingDelete(kind, id)
  if (!existing) return false
  clearTimeout(existing)
  pendingHardDeletes.delete(key)
  return true
}

/** Flushes expired persisted hard-deletes and re-arms timers for ones still inside their Undo window. */
export async function flushPendingMemoryHardDeletes(
  deleteFn: (kind: MemoryDeleteKind, id: string, photoPath: string | null) => Promise<void>,
): Promise<void> {
  const entries = readPendingDeletes()
  if (entries.length === 0) return
  const now = Date.now()
  const due: PendingMemoryDelete[] = []
  const upcoming: PendingMemoryDelete[] = []
  for (const entry of entries) {
    if (entry.purgeAt <= now) due.push(entry)
    else upcoming.push(entry)
  }
  writePendingDeletes(upcoming)
  for (const entry of upcoming) {
    const key = entryKey(entry.kind, entry.id)
    if (!pendingHardDeletes.has(key)) {
      const remaining = Math.max(50, entry.purgeAt - now)
      scheduleMemoryHardDelete(
        entry.kind,
        entry.id,
        () => deleteFn(entry.kind, entry.id, entry.photoPath),
        remaining,
        entry.photoPath,
      )
    }
  }
  for (const entry of due) {
    const key = entryKey(entry.kind, entry.id)
    const existing = pendingHardDeletes.get(key)
    if (existing) {
      clearTimeout(existing)
      pendingHardDeletes.delete(key)
    }
    try {
      await deleteFn(entry.kind, entry.id, entry.photoPath)
    } catch {
      // Ignore transient network errors; next sweep or hourly orphan cleanup will retry.
    }
  }
}

/** Clears all pending memory hard-delete timers and persisted queue (used by tests for clean teardown). */
export function clearAllPendingMemoryHardDeletes(): void {
  for (const timer of pendingHardDeletes.values()) {
    clearTimeout(timer)
  }
  pendingHardDeletes.clear()
  writePendingDeletes([])
}

async function hardDeleteRow(table: 'timeline_events' | 'corkboard_items', id: string, photoPath: string | null): Promise<boolean> {
  try {
    const { error } = await supabase.from(table).delete().eq('id', id)
    if (error) return false
    if (photoPath && supabase.storage && typeof supabase.storage.from === 'function') {
      await supabase.storage.from('memories').remove([photoPath]).catch(() => undefined)
    }
    return true
  } catch {
    return false
  }
}

/** Permanently deletes a timeline event row from Postgres and removes its attached photo from memories storage. */
export async function hardDeleteTimelineEvent(id: string, photoPath: string | null): Promise<boolean> {
  return hardDeleteRow('timeline_events', id, photoPath)
}

/** Permanently deletes a corkboard item row from Postgres and removes its photo from memories storage. */
export async function hardDeleteCorkboardItem(id: string, photoPath: string | null): Promise<boolean> {
  return hardDeleteRow('corkboard_items', id, photoPath)
}

async function sweepTable(
  table: 'timeline_events' | 'corkboard_items',
  kind: MemoryDeleteKind,
  meId: string,
  hardDelete: (id: string, photoPath: string | null) => Promise<boolean>,
): Promise<void> {
  try {
    const query = supabase.from(table).select('id, photo_path, deleted_at')
    if (typeof query.eq !== 'function') return
    const scoped = query.eq('created_by', meId)
    if (typeof scoped.not !== 'function') return
    const { data, error } = await scoped.not('deleted_at', 'is', null)
    if (error || !Array.isArray(data)) return
    const now = Date.now()
    for (const row of data as Array<{ id: string; photo_path: string | null; deleted_at: string | null }>) {
      if (!row?.id || !row.deleted_at) continue
      // S4: skip rows still inside the local Undo window.
      if (isPendingMemoryDelete(kind, row.id)) continue
      const deletedMs = Date.parse(row.deleted_at)
      if (!Number.isFinite(deletedMs)) continue
      if (now - deletedMs >= UNDO_GRACE_MS) {
        await hardDelete(row.id, row.photo_path ?? null)
      }
    }
  } catch {
    // Ignore transient errors; next sweep or server cleanup will handle it.
  }
}

/** Flushes localStorage pending memory deletes and sweeps any of my own soft-deleted memories past the 10s Undo window. */
export async function sweepExpiredSoftDeletedMemories(meId: string): Promise<void> {
  if (!meId) return
  await flushPendingMemoryHardDeletes(async (kind, id, photoPath) => {
    if (kind === 'timeline') {
      await hardDeleteTimelineEvent(id, photoPath)
    } else {
      await hardDeleteCorkboardItem(id, photoPath)
    }
  })

  // S4: prefer server-clock purge RPC when available so a fast phone clock can't race Undo.
  try {
    if (typeof supabase.rpc === 'function') {
      const rpcRes = await supabase.rpc('purge_expired_soft_deleted_memories', { p_grace_seconds: 12 })
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        const photos = (rpcRes.data as Array<{ photo_path?: string | null }>)
          .map((r) => r.photo_path)
          .filter((p): p is string => typeof p === 'string' && p.length > 0)
        if (photos.length > 0 && supabase.storage && typeof supabase.storage.from === 'function') {
          await supabase.storage.from('memories').remove(photos).catch(() => undefined)
        }
        return
      }
    }
  } catch {
    // Fall back to client sweep if RPC is unavailable (older DB or unit test mock).
  }

  await Promise.all([
    sweepTable('timeline_events', 'timeline', meId, hardDeleteTimelineEvent),
    sweepTable('corkboard_items', 'corkboard', meId, hardDeleteCorkboardItem),
  ])
}
