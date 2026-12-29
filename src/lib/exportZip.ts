import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_VERSION } from './version'

/**
 * Active tables exported by the RLS-safe backup ZIP.
 * STRICTLY excludes dropped `puzzles` & `puzzle_messages` (removed in 0028)
 * and device-secret `push_subscriptions`.
 */
export const EXPORT_TABLES = [
  'profiles',
  'app_settings',
  'notes',
  'gratitude_items',
  'questions',
  'daily_question_assignments',
  'question_answers',
  'weekly_reviews',
  'selfies',
  'pet_state',
  'room_unlocks',
  'goals',
  'bucket_places',
  'adventure_ideas',
  'wishlist_items',
  'feelings',
  'promises',
  'letters',
  'voice_notes',
  'capsules',
  'timeline_events',
  'corkboard_items',
  'moods',
  'comfort_items',
  'quiz_questions',
  'quiz_answers',
  'this_or_that_pairs',
  'this_or_that_choices',
  'badges_earned',
  'star_ledger',
  'events_feed',
  'daily_surprises',
] as const

export type ExportTableName = (typeof EXPORT_TABLES)[number]

export interface ZipEntryInput {
  name: string
  data: Uint8Array | string
}

export interface MediaRef {
  bucket: 'selfies' | 'memories' | 'voice'
  path: string
  table: ExportTableName
}

export interface ExportProgress {
  phase: 'tables' | 'media' | 'zip' | 'done'
  tablesDone: number
  tablesTotal: number
  mediaDone: number
  mediaTotal: number
  currentLabel?: string
}

export interface ExportSkippedFile {
  bucket: string
  path: string
  reason: string
}

export interface ExportManifest {
  appName: string
  appVersion: string
  exportedAt: string
  exportedBy: {
    id: string
    role: 'a' | 'b'
    displayName: string
  }
  privacyNote: string
  tableCounts: Record<string, number>
  tableErrors: Record<string, string>
  mediaCount: number
  mediaDownloaded: number
  skippedFiles: ExportSkippedFile[]
}

export interface ExportResult {
  blob: Blob
  filename: string
  manifest: ExportManifest
}

const PAGE_SIZE = 1000
const MEDIA_CONCURRENCY = 3
const SIGNED_URL_TTL_S = 120
const EXPORT_REMINDER_DAYS = 30
const LAST_EXPORT_KEY_PREFIX = 'olc-last-exported-at|'

// Standard IEEE CRC32 lookup table (zero dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

const te = new TextEncoder()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

/** Prevents path traversal or illegal ZIP path characters. */
export function sanitizeZipPath(raw: string): string {
  const stripUnsafe = (seg: string) => {
    let out = ''
    for (let i = 0; i < seg.length; i += 1) {
      const ch = seg[i]
      const code = seg.charCodeAt(i)
      out += code < 32 || ':*?"<>|'.includes(ch) ? '_' : ch
    }
    return out
  }
  const cleaned = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => stripUnsafe(seg.trim()))
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/')
  return cleaned || 'file'
}

function toDosTimeDate(date: Date): { time: number; date: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()))
  const dosTime =
    ((date.getUTCHours() & 0x1f) << 11) |
    ((date.getUTCMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getUTCSeconds() / 2)) & 0x1f)
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getUTCMonth() + 1) & 0x0f) << 5) |
    (date.getUTCDate() & 0x1f)
  return { time: dosTime, date: dosDate }
}

/**
 * Pure-TS zero-dependency ZIP archive builder using the Store method (no compression).
 * Opens natively on Windows Explorer, macOS Finder, iOS Files, and Android Files.
 */
export function buildStoreZip(entries: readonly ZipEntryInput[], now: Date = new Date()): Uint8Array<ArrayBuffer> {
  const { time: dosTime, date: dosDate } = toDosTimeDate(now)
  const prepared = entries.map((entry) => {
    const safeName = sanitizeZipPath(entry.name)
    const nameBytes = te.encode(safeName)
    const bodyBytes = typeof entry.data === 'string' ? te.encode(entry.data) : entry.data
    const checksum = crc32(bodyBytes)
    return { nameBytes, bodyBytes, checksum }
  })

  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const item of prepared) {
    const localHeader = new Uint8Array(30 + item.nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true) // Local file header signature
    lv.setUint16(4, 20, true) // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true) // General purpose bit flag (UTF-8)
    lv.setUint16(8, 0, true) // Compression method (0 = Store)
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, item.checksum, true)
    lv.setUint32(18, item.bodyBytes.length, true) // Compressed size
    lv.setUint32(22, item.bodyBytes.length, true) // Uncompressed size
    lv.setUint16(26, item.nameBytes.length, true)
    lv.setUint16(28, 0, true) // Extra field length
    localHeader.set(item.nameBytes, 30)

    localParts.push(localHeader, item.bodyBytes)

    const centralHeader = new Uint8Array(46 + item.nameBytes.length)
    const cv = new DataView(centralHeader.buffer)
    cv.setUint32(0, 0x02014b50, true) // Central directory header signature
    cv.setUint16(4, 20, true) // Version made by
    cv.setUint16(6, 20, true) // Version needed to extract
    cv.setUint16(8, 0x0800, true) // UTF-8
    cv.setUint16(10, 0, true) // Store
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, item.checksum, true)
    cv.setUint32(20, item.bodyBytes.length, true)
    cv.setUint32(24, item.bodyBytes.length, true)
    cv.setUint16(28, item.nameBytes.length, true)
    cv.setUint16(30, 0, true) // Extra field length
    cv.setUint16(32, 0, true) // Comment length
    cv.setUint16(34, 0, true) // Disk number start
    cv.setUint16(36, 0, true) // Internal file attributes
    cv.setUint32(38, 0, true) // External file attributes
    cv.setUint32(42, offset, true) // Relative offset of local header
    centralHeader.set(item.nameBytes, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + item.bodyBytes.length
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true) // End of central directory signature
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, prepared.length, true)
  ev.setUint16(10, prepared.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalBytes = offset + centralSize + eocd.length
  const outBuf = new ArrayBuffer(totalBytes)
  const out = new Uint8Array(outBuf)
  let pos = 0
  for (const p of localParts) {
    out.set(p, pos)
    pos += p.length
  }
  for (const p of centralParts) {
    out.set(p, pos)
    pos += p.length
  }
  out.set(eocd, pos)
  return out
}

export function buildStoreZipBlob(entries: readonly ZipEntryInput[], now: Date = new Date()): Blob {
  return new Blob([buildStoreZip(entries, now)], { type: 'application/zip' })
}

export function collectMediaRefs(tables: Record<string, Record<string, unknown>[]>): MediaRef[] {
  const seen = new Set<string>()
  const refs: MediaRef[] = []
  const add = (bucket: MediaRef['bucket'], path: unknown, table: ExportTableName) => {
    if (typeof path !== 'string') return
    const trimmed = path.trim()
    if (!trimmed) return
    const key = `${bucket}|${trimmed}`
    if (seen.has(key)) return
    seen.add(key)
    refs.push({ bucket, path: trimmed, table })
  }

  for (const row of tables.selfies ?? []) add('selfies', row.storage_path, 'selfies')
  for (const row of tables.profiles ?? []) {
    if (typeof row.avatar === 'string' && row.avatar.startsWith('avatars/')) {
      add('memories', row.avatar, 'profiles')
    }
  }
  for (const row of tables.notes ?? []) add('memories', row.photo_path, 'notes')
  for (const row of tables.letters ?? []) add('memories', row.photo_path, 'letters')
  for (const row of tables.timeline_events ?? []) add('memories', row.photo_path, 'timeline_events')
  for (const row of tables.corkboard_items ?? []) add('memories', row.photo_path, 'corkboard_items')
  for (const row of tables.bucket_places ?? []) add('memories', row.photo_path, 'bucket_places')
  for (const row of tables.adventure_ideas ?? []) add('memories', row.photo_path, 'adventure_ideas')
  for (const row of tables.capsules ?? []) {
    add('memories', row.photo_path, 'capsules')
    add('voice', row.voice_path, 'capsules')
  }
  for (const row of tables.voice_notes ?? []) add('voice', row.storage_path, 'voice_notes')

  return refs
}

async function fetchAllRows(
  client: SupabaseClient,
  table: ExportTableName,
): Promise<{ rows: Record<string, unknown>[]; error: string | null }> {
  const collected: Record<string, unknown>[] = []
  let offset = 0

  while (true) {
    const query = client
      .from(table)
      .select('*')
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    const { data, error } = await query
    if (error) {
      return { rows: collected, error: error.message || 'Could not read table' }
    }
    const page = Array.isArray(data) ? (data as Record<string, unknown>[]) : []
    collected.push(...page)
    if (page.length < PAGE_SIZE) break
    offset += PAGE_SIZE
  }

  return { rows: collected, error: null }
}

async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = nextIdx
      nextIdx += 1
      if (idx >= items.length) break
      await worker(items[idx])
    }
  })
  await Promise.all(workers)
}

export async function runFullExport(
  client: SupabaseClient,
  me: { id: string; role: 'a' | 'b'; displayName: string },
  opts: {
    now?: Date
    fetchImpl?: typeof fetch
    onProgress?: (progress: ExportProgress) => void
  } = {},
): Promise<ExportResult> {
  const now = opts.now ?? new Date()
  const fetchFn = opts.fetchImpl ?? globalThis.fetch
  const emit = opts.onProgress

  const tablesData: Record<string, Record<string, unknown>[]> = {}
  const tableCounts: Record<string, number> = {}
  const tableErrors: Record<string, string> = {}

  for (let i = 0; i < EXPORT_TABLES.length; i += 1) {
    const table = EXPORT_TABLES[i]
    emit?.({
      phase: 'tables',
      tablesDone: i,
      tablesTotal: EXPORT_TABLES.length,
      mediaDone: 0,
      mediaTotal: 0,
      currentLabel: table,
    })
    const res = await fetchAllRows(client, table)
    // Never include push_subscriptions even if present in a profile row returned by PostgREST.
    const rows =
      table === 'profiles'
        ? res.rows.map((r) => {
            const copy = { ...r }
            delete copy.push_subscriptions
            return copy
          })
        : res.rows
    tablesData[table] = rows
    tableCounts[table] = rows.length
    if (res.error) tableErrors[table] = res.error
  }

  const mediaRefs = collectMediaRefs(tablesData)
  const skippedFiles: ExportSkippedFile[] = []
  const mediaEntries: ZipEntryInput[] = []
  let mediaDone = 0

  emit?.({
    phase: 'media',
    tablesDone: EXPORT_TABLES.length,
    tablesTotal: EXPORT_TABLES.length,
    mediaDone: 0,
    mediaTotal: mediaRefs.length,
  })

  await mapWithConcurrency(mediaRefs, MEDIA_CONCURRENCY, async (ref) => {
    try {
      const { data: signed, error: signErr } = await client.storage
        .from(ref.bucket)
        .createSignedUrl(ref.path, SIGNED_URL_TTL_S)
      if (signErr || !signed?.signedUrl) {
        skippedFiles.push({
          bucket: ref.bucket,
          path: ref.path,
          reason: signErr?.message || 'Signed URL unavailable (may have expired)',
        })
        return
      }
      const response = await fetchFn(signed.signedUrl)
      if (!response.ok) {
        skippedFiles.push({
          bucket: ref.bucket,
          path: ref.path,
          reason: `HTTP ${response.status}`,
        })
        return
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      mediaEntries.push({
        name: `media/${ref.bucket}/${sanitizeZipPath(ref.path)}`,
        data: bytes,
      })
    } catch (err) {
      skippedFiles.push({
        bucket: ref.bucket,
        path: ref.path,
        reason: err instanceof Error ? err.message : 'Download failed',
      })
    } finally {
      mediaDone += 1
      emit?.({
        phase: 'media',
        tablesDone: EXPORT_TABLES.length,
        tablesTotal: EXPORT_TABLES.length,
        mediaDone,
        mediaTotal: mediaRefs.length,
        currentLabel: ref.path,
      })
    }
  })

  const exportedAt = now.toISOString()
  const manifest: ExportManifest = {
    appName: 'Our Little Home',
    appVersion: APP_VERSION,
    exportedAt,
    exportedBy: {
      id: me.id,
      role: me.role,
      displayName: me.displayName,
    },
    privacyNote:
      'Sealed future letters/capsules, private drafts, and unrevealed partner wishlist items stay protected by database RLS and are excluded until they unlock or reveal.',
    tableCounts,
    tableErrors,
    mediaCount: mediaRefs.length,
    mediaDownloaded: mediaEntries.length,
    skippedFiles,
  }

  emit?.({
    phase: 'zip',
    tablesDone: EXPORT_TABLES.length,
    tablesTotal: EXPORT_TABLES.length,
    mediaDone: mediaRefs.length,
    mediaTotal: mediaRefs.length,
  })

  const zipEntries: ZipEntryInput[] = [
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    ...EXPORT_TABLES.map((table) => ({
      name: `data/${table}.json`,
      data: JSON.stringify(tablesData[table] ?? [], null, 2),
    })),
    ...mediaEntries,
  ]

  const blob = buildStoreZipBlob(zipEntries, now)
  const daySlug = exportedAt.slice(0, 10)
  const filename = `our-little-home-backup-${daySlug}.zip`

  emit?.({
    phase: 'done',
    tablesDone: EXPORT_TABLES.length,
    tablesTotal: EXPORT_TABLES.length,
    mediaDone: mediaRefs.length,
    mediaTotal: mediaRefs.length,
  })

  return { blob, filename, manifest }
}

export function getLastExportedAt(userId: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(`${LAST_EXPORT_KEY_PREFIX}${userId}`) : null
  } catch {
    return null
  }
}

export function setLastExportedAt(userId: string, iso: string = new Date().toISOString()): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${LAST_EXPORT_KEY_PREFIX}${userId}`, iso)
    }
  } catch {
    // Ignore storage errors in private browsing mode.
  }
}

export function isExportReminderDue(lastIso: string | null | undefined, now: Date = new Date()): boolean {
  if (!lastIso) return true
  const ms = Date.parse(lastIso)
  if (!Number.isFinite(ms)) return true
  const ageDays = (now.getTime() - ms) / 86_400_000
  return ageDays >= EXPORT_REMINDER_DAYS
}
