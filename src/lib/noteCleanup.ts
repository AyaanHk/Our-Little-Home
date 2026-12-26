import { isPendingNoteDelete, flushPendingNoteHardDeletes } from './notes'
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
    const query = supabase.from('notes').select('id, photo_path, deleted_at')
    if (typeof query.eq !== 'function') return
    const scoped = query.eq('author_id', authorId)
    if (typeof scoped.not !== 'function') return
    const { data, error } = await scoped.not('deleted_at', 'is', null)
    if (error || !Array.isArray(data)) return
    const now = Date.now()
    for (const row of data as Array<{ id: string; photo_path: string | null; deleted_at: string | null }>) {
      if (!row?.id || !row.deleted_at) continue
      // S4: never race an item still inside the local Undo window.
      if (isPendingNoteDelete(row.id)) continue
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
