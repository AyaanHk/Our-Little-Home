import { flushPendingNoteHardDeletes } from './notes'
import { supabase } from './supabase'

const UNDO_GRACE_MS = 12_000

/** Permanently deletes a note row from Postgres and removes its attached photo from memories storage. */
export async function hardDeleteNoteRow(noteId: string, photoPath: string | null): Promise<boolean> {
  try {
    const { error } = await supabase.from('notes').delete().eq('id', noteId)
    if (error) return false
    if (photoPath && supabase.storage && typeof supabase.storage.from === 'function') {
      await supabase.storage.from('memories').remove([photoPath]).catch(() => undefined)
    }
    return true
  } catch {
    return false
  }
}

/** Flushes localStorage pending note deletes and sweeps any of my own soft-deleted notes past the 10s Undo window. */
export async function sweepExpiredSoftDeletedNotes(authorId: string): Promise<void> {
  if (!authorId) return
  await flushPendingNoteHardDeletes(async (id, photoPath) => {
    await hardDeleteNoteRow(id, photoPath)
  })

  try {
    const q = supabase.from('notes').select('id, photo_path, deleted_at') as unknown as {
      eq?: (col: string, val: string) => {
        not?: (
          col: string,
          op: string,
          val: null,
        ) => Promise<{ data: Array<{ id: string; photo_path: string | null; deleted_at: string | null }> | null; error: unknown }>
      }
    }
    if (typeof q?.eq !== 'function') return
    const eqRes = q.eq('author_id', authorId)
    if (typeof eqRes?.not !== 'function') return
    const { data, error } = await eqRes.not('deleted_at', 'is', null)
    if (error || !Array.isArray(data)) return
    const now = Date.now()
    for (const row of data) {
      if (!row?.id || !row.deleted_at) continue
      const deletedMs = Date.parse(row.deleted_at)
      if (!Number.isFinite(deletedMs)) continue
      if (now - deletedMs >= UNDO_GRACE_MS) {
        await hardDeleteNoteRow(row.id, row.photo_path ?? null)
      }
    }
  } catch {
    // Ignore transient errors; next sweep or server cron will handle it.
  }
}
