// Deletes selfie photos that are older than 24 hours, sweeps orphaned selfie uploads,
// and cleans up unreferenced note photos in the memories bucket after deleted notes purge.
// - Removes expired selfie files from storage, keeping the database row (day, status, reaction)
//   so streaks, stars and the pet keep working. Unconfirmed selfies become "retry".
// - Sweeps any objects in the `selfies` bucket older than 24h not referenced by `public.selfies`.
// - Purges expired soft-deleted notes and sweeps any objects in `memories/notes/` older than 24h
//   not referenced by `public.notes`.
// Runs every hour from the database scheduler (see supabase/cron.sql).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const BATCH = 200
const LIST_LIMIT = 1000
const REMOVE_CHUNK = 100
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000

interface StorageListItem {
  id: string | null
  name: string
  created_at?: string | null
  updated_at?: string | null
}

async function listBucketFiles(
  supabase: SupabaseClient,
  bucket: string,
  prefix: string,
): Promise<{ path: string; createdAtMs: number | null }[]> {
  const files: { path: string; createdAtMs: number | null }[] = []
  let offset = 0

  while (true) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: LIST_LIMIT, offset })
    if (error || !data || data.length === 0) break

    for (const item of data as StorageListItem[]) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) {
        const nested = await listBucketFiles(supabase, bucket, fullPath)
        files.push(...nested)
      } else {
        const rawTime = item.created_at ?? item.updated_at ?? null
        const parsed = rawTime ? Date.parse(rawTime) : Number.NaN
        files.push({ path: fullPath, createdAtMs: Number.isFinite(parsed) ? parsed : null })
      }
    }

    if (data.length < LIST_LIMIT) break
    offset += data.length
  }

  return files
}

async function fetchAllReferencedPaths(
  supabase: SupabaseClient,
  table: 'selfies' | 'notes',
  column: 'storage_path' | 'photo_path',
): Promise<Set<string> | null> {
  const paths = new Set<string>()
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(column)
      .not(column, 'is', null)
      .range(offset, offset + LIST_LIMIT - 1)
    if (error) return null
    const rows = (data ?? []) as Record<string, unknown>[]
    for (const r of rows) {
      const val = r[column]
      if (typeof val === 'string' && val.length > 0) paths.add(val)
    }
    if (rows.length < LIST_LIMIT) break
    offset += rows.length
  }

  return paths
}

async function removeInChunks(supabase: SupabaseClient, bucket: string, paths: string[]): Promise<number> {
  let removed = 0
  for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + REMOVE_CHUNK)
    const { error } = await supabase.storage.from(bucket).remove(chunk)
    if (!error) removed += chunk.length
  }
  return removed
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) {
    return new Response('Not allowed', { status: 401 })
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const orphanCutoffMs = nowMs - ORPHAN_AGE_MS

  // 1. Delete expired selfie photos (rows remain for streaks/stars).
  const { data: rows, error } = await supabase
    .from('selfies')
    .select('id, storage_path, status')
    .not('storage_path', 'is', null)
    .lte('image_expires_at', nowIso)
    .limit(BATCH)
  if (error) return new Response(`Lookup failed: ${error.message}`, { status: 500 })

  let deleted = 0
  if (rows && rows.length > 0) {
    // Files first. If this fails we touch nothing, so the next hourly run simply tries again.
    const { error: removeError } = await supabase.storage
      .from('selfies')
      .remove(rows.map((r) => r.storage_path as string))
    if (removeError) return new Response(`Could not remove files: ${removeError.message}`, { status: 500 })

    const pending = rows.filter((r) => r.status === 'pending').map((r) => r.id)
    const rest = rows.filter((r) => r.status !== 'pending').map((r) => r.id)

    if (pending.length) {
      const { error: e } = await supabase
        .from('selfies')
        .update({ storage_path: null, image_deleted_at: nowIso, status: 'retry' })
        .in('id', pending)
      if (e) return new Response(`Update failed: ${e.message}`, { status: 500 })
    }
    if (rest.length) {
      const { error: e } = await supabase
        .from('selfies')
        .update({ storage_path: null, image_deleted_at: nowIso })
        .in('id', rest)
      if (e) return new Response(`Update failed: ${e.message}`, { status: 500 })
    }
    deleted = rows.length
  }

  // 2. Sweep orphaned objects in `selfies` bucket older than 24h not referenced by any selfie row.
  let orphanedSelfies = 0
  const referencedSelfies = await fetchAllReferencedPaths(supabase, 'selfies', 'storage_path')
  if (referencedSelfies !== null) {
    const selfieFiles = await listBucketFiles(supabase, 'selfies', '')
    const staleSelfieOrphans = selfieFiles
      .filter((f) => f.createdAtMs !== null && f.createdAtMs <= orphanCutoffMs && !referencedSelfies.has(f.path))
      .map((f) => f.path)
    if (staleSelfieOrphans.length > 0) {
      orphanedSelfies = await removeInChunks(supabase, 'selfies', staleSelfieOrphans)
    }
  }

  // 3. Purge expired soft-deleted notes (best-effort) and sweep orphaned note photos in `memories/notes/`.
  try {
    await supabase.rpc('purge_deleted_notes')
  } catch {
    // Safe if 0006 has not been applied yet.
  }

  let orphanedNotePhotos = 0
  const referencedNotes = await fetchAllReferencedPaths(supabase, 'notes', 'photo_path')
  if (referencedNotes !== null) {
    const noteFiles = await listBucketFiles(supabase, 'memories', 'notes')
    const staleNoteOrphans = noteFiles
      .filter((f) => f.createdAtMs !== null && f.createdAtMs <= orphanCutoffMs && !referencedNotes.has(f.path))
      .map((f) => f.path)
    if (staleNoteOrphans.length > 0) {
      orphanedNotePhotos = await removeInChunks(supabase, 'memories', staleNoteOrphans)
    }
  }

  return Response.json({ deleted, orphanedSelfies, orphanedNotePhotos })
})
