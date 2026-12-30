// Deletes selfie photos that are older than 24 hours, purges expired soft-deleted notes & memories,
// and sweeps orphaned storage objects (>24h old and unreferenced in Postgres) across:
//   - selfies bucket (selfies.storage_path)
//   - memories/notes/ (notes.photo_path)
//   - voice bucket (voice_notes.storage_path AND capsules.voice_path)
//   - memories/capsules/ (capsules.photo_path)
//   - memories/letters/ (letters.photo_path)
//   - memories/timeline/ (timeline_events.photo_path)
//   - memories/corkboard/ (corkboard_items.photo_path)
//   - memories/bucket/ (bucket_places.photo_path)
//   - memories/adventures/ (adventure_ideas.photo_path)
//   - memories/avatars/ (profiles.avatar)
//   - memories/strips/ (photo_strips.photo_path)
//   - memories/surprises/ (planted_surprises.photo_path)
//   - voice/surprises/ (planted_surprises.voice_path)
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

interface OrphanSource {
  table:
    | 'selfies'
    | 'notes'
    | 'voice_notes'
    | 'letters'
    | 'capsules'
    | 'timeline_events'
    | 'corkboard_items'
    | 'bucket_places'
    | 'adventure_ideas'
    | 'profiles'
    | 'photo_strips'
    | 'planted_surprises'
    | 'doodles'
    | 'goodnight_tucks'
  column: 'storage_path' | 'photo_path' | 'voice_path' | 'avatar'
}

interface OrphanTarget {
  resultKey:
    | 'orphanedSelfies'
    | 'orphanedNotePhotos'
    | 'orphanedVoiceNotes'
    | 'orphanedCapsulePhotos'
    | 'orphanedLetterPhotos'
    | 'orphanedTimelinePhotos'
    | 'orphanedCorkboardPhotos'
    | 'orphanedBucketPhotos'
    | 'orphanedAdventurePhotos'
    | 'orphanedAvatarPhotos'
    | 'orphanedStripPhotos'
    | 'orphanedSurprisePhotos'
    | 'orphanedDoodlePhotos'
  bucket: 'selfies' | 'memories' | 'voice'
  prefix: string
  sources: readonly OrphanSource[]
}

const ORPHAN_TARGETS: readonly OrphanTarget[] = [
  {
    resultKey: 'orphanedSelfies',
    bucket: 'selfies',
    prefix: '',
    sources: [{ table: 'selfies', column: 'storage_path' }],
  },
  {
    resultKey: 'orphanedNotePhotos',
    bucket: 'memories',
    prefix: 'notes',
    sources: [{ table: 'notes', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedVoiceNotes',
    bucket: 'voice',
    prefix: '',
    sources: [
      { table: 'voice_notes', column: 'storage_path' },
      { table: 'capsules', column: 'voice_path' },
      { table: 'planted_surprises', column: 'voice_path' },
      { table: 'goodnight_tucks', column: 'voice_path' },
    ],
  },
  {
    resultKey: 'orphanedCapsulePhotos',
    bucket: 'memories',
    prefix: 'capsules',
    sources: [{ table: 'capsules', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedLetterPhotos',
    bucket: 'memories',
    prefix: 'letters',
    sources: [{ table: 'letters', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedTimelinePhotos',
    bucket: 'memories',
    prefix: 'timeline',
    sources: [{ table: 'timeline_events', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedCorkboardPhotos',
    bucket: 'memories',
    prefix: 'corkboard',
    sources: [{ table: 'corkboard_items', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedBucketPhotos',
    bucket: 'memories',
    prefix: 'bucket',
    sources: [{ table: 'bucket_places', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedAdventurePhotos',
    bucket: 'memories',
    prefix: 'adventures',
    sources: [{ table: 'adventure_ideas', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedAvatarPhotos',
    bucket: 'memories',
    prefix: 'avatars',
    sources: [{ table: 'profiles', column: 'avatar' }],
  },
  {
    resultKey: 'orphanedStripPhotos',
    bucket: 'memories',
    prefix: 'strips',
    sources: [{ table: 'photo_strips', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedSurprisePhotos',
    bucket: 'memories',
    prefix: 'surprises',
    sources: [{ table: 'planted_surprises', column: 'photo_path' }],
  },
  {
    resultKey: 'orphanedDoodlePhotos',
    bucket: 'memories',
    prefix: 'doodles',
    sources: [{ table: 'doodles', column: 'photo_path' }],
  },
]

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
  sources: readonly OrphanSource[],
): Promise<Set<string> | null> {
  const paths = new Set<string>()

  for (const src of sources) {
    let offset = 0
    while (true) {
      const { data, error } = await supabase
        .from(src.table)
        .select(src.column)
        .not(src.column, 'is', null)
        .order('id', { ascending: true })
        .range(offset, offset + LIST_LIMIT - 1)
      // If ANY lookup fails, return null so we abort sweeping safely without deleting real photos.
      if (error) return null
      const rows = (data ?? []) as Record<string, unknown>[]
      for (const r of rows) {
        const val = r[src.column]
        if (typeof val === 'string' && val.length > 0) paths.add(val)
      }
      if (rows.length < LIST_LIMIT) break
      offset += rows.length
    }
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
  const expired = (rows ?? []) as Array<{ id: string; storage_path: string; status: string }>
  if (expired.length > 0) {
    // Files first. If this fails we touch nothing, so the next hourly run simply tries again.
    const { error: removeError } = await supabase.storage
      .from('selfies')
      .remove(expired.map((r) => r.storage_path))
    if (removeError) return new Response(`Could not remove files: ${removeError.message}`, { status: 500 })

    const pending = expired.filter((r) => r.status === 'pending').map((r) => r.id)
    const rest = expired.filter((r) => r.status !== 'pending').map((r) => r.id)

    // S-16: keep pending selfies pending for 24h after photo floats away so partner can still say "I saw it".
    if (pending.length) {
      const { error: e } = await supabase
        .from('selfies')
        .update({ storage_path: null, image_deleted_at: nowIso })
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

  // 1b. S-16: Flip pending selfies whose 24h post-expiry grace window has also passed to 'retry'.
  try {
    const retryCutoffIso = new Date(nowMs - ORPHAN_AGE_MS).toISOString()
    await supabase
      .from('selfies')
      .update({ status: 'retry' })
      .eq('status', 'pending')
      .is('storage_path', null)
      .not('image_deleted_at', 'is', null)
      .lte('image_deleted_at', retryCutoffIso)
  } catch {
    // Non-fatal if column missing in old schema.
  }

  // 2. Purge expired soft-deleted notes & memories (server clock) before sweeping photos.
  try {
    await supabase.rpc('purge_deleted_notes')
  } catch {
    // Safe if 0006 has not been applied yet.
  }
  try {
    await supabase.rpc('purge_expired_soft_deleted_memories', { p_grace_seconds: 12 })
  } catch {
    // Safe if 0022 has not been applied yet.
  }

  // 3. Table-driven orphan sweep across selfies, notes, voice (+ capsule voice), capsule/letter/timeline/corkboard/bucket/adventure photos.
  const counts: Record<OrphanTarget['resultKey'], number> = {
    orphanedSelfies: 0,
    orphanedNotePhotos: 0,
    orphanedVoiceNotes: 0,
    orphanedCapsulePhotos: 0,
    orphanedLetterPhotos: 0,
    orphanedTimelinePhotos: 0,
    orphanedCorkboardPhotos: 0,
    orphanedBucketPhotos: 0,
    orphanedAdventurePhotos: 0,
    orphanedAvatarPhotos: 0,
    orphanedStripPhotos: 0,
    orphanedSurprisePhotos: 0,
    orphanedDoodlePhotos: 0,
  }

  // Fetch ALL referenced path sets first; if ANY lookup fails, abort deletion for this run.
  const referencedByTarget = new Map<OrphanTarget['resultKey'], Set<string>>()
  for (const target of ORPHAN_TARGETS) {
    const referenced = await fetchAllReferencedPaths(supabase, target.sources)
    if (referenced === null) {
      return Response.json({ deleted, skippedOrphanSweep: true, ...counts })
    }
    referencedByTarget.set(target.resultKey, referenced)
  }

  for (const target of ORPHAN_TARGETS) {
    const referenced = referencedByTarget.get(target.resultKey)!
    const files = await listBucketFiles(supabase, target.bucket, target.prefix)
    const staleOrphans = files
      .filter((f) => f.createdAtMs !== null && f.createdAtMs <= orphanCutoffMs && !referenced.has(f.path))
      .map((f) => f.path)
    if (staleOrphans.length > 0) {
      counts[target.resultKey] = await removeInChunks(supabase, target.bucket, staleOrphans)
    }
  }

  return Response.json({ deleted, ...counts })
})
