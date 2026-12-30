import type { SupabaseClient } from '@supabase/supabase-js'
import { todayIn } from './time'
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
  'goodnight_tucks',
  'playlist_items',
  'custom_feelings',
  'special_dates',
  'reactions',
  'photo_strips',
  'date_plans',
  'trivia_rounds',
  'wishlist_claims',
  'planted_surprises',
  'love_reasons',
  'little_vows',
  'doodles',
] as const

export type ExportTableName = (typeof EXPORT_TABLES)[number]

/**
 * User-added content & memories tables exported by the Keepsakes ZIP.
 * Strictly excludes website/system tables (app_settings, pet_state, room_unlocks,
 * star_ledger, events_feed, daily_question_assignments, badges_earned,
 * daily_surprises, feelings, push_subscriptions, puzzles, puzzle_messages).
 */
export const MEMORIES_EXPORT_TABLES = [
  'notes',
  'gratitude_items',
  'questions',
  'question_answers',
  'weekly_reviews',
  'letters',
  'capsules',
  'voice_notes',
  'timeline_events',
  'corkboard_items',
  'bucket_places',
  'adventure_ideas',
  'goals',
  'wishlist_items',
  'promises',
  'comfort_items',
  'moods',
  'selfies',
  'quiz_questions',
  'quiz_answers',
  'this_or_that_pairs',
  'this_or_that_choices',
  'playlist_items',
  'custom_feelings',
  'special_dates',
  'reactions',
  'photo_strips',
  'date_plans',
  'trivia_rounds',
  'wishlist_claims',
  'planted_surprises',
  'love_reasons',
  'little_vows',
  'doodles',
] as const

export type MemoriesExportTableName = (typeof MEMORIES_EXPORT_TABLES)[number]

export interface ZipEntryInput {
  name: string
  data: Uint8Array | string
}

export class ExportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExportError'
  }
}

export interface MediaRef {
  bucket: 'selfies' | 'memories' | 'voice'
  path: string
  table: ExportTableName
  expectedExpired?: boolean
}

export interface MemoriesMediaRef {
  bucket: 'selfies' | 'memories' | 'voice'
  path: string
  table: MemoriesExportTableName
  zipPath: string
  expectedExpired?: boolean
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
  expected?: boolean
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
  failedMediaCount: number
  expectedExpiredCount: number
  skippedFiles: ExportSkippedFile[]
}

export interface ExportResult {
  blob: Blob
  filename: string
  manifest: ExportManifest
}

export interface MemoriesExportSummary {
  exportedAt: string
  exportedBy: {
    id: string
    role: 'a' | 'b'
    displayName: string
  }
  itemsCount: number
  sectionsCount: number
  sectionCounts: Record<string, number>
  mediaCount: number
  mediaDownloaded: number
  failedMediaCount: number
  expectedExpiredCount: number
  skippedFiles: ExportSkippedFile[]
  tableErrors: Record<string, string>
}

export interface MemoriesExportResult {
  blob: Blob
  filename: string
  summary: MemoriesExportSummary
}

const PAGE_SIZE = 1000
const MEDIA_CONCURRENCY = 3
const SIGNED_URL_TTL_S = 120
const EXPORT_REMINDER_DAYS = 30
const LAST_EXPORT_KEY_PREFIX = 'olc-last-exported-at|'
const LAST_MEMORIES_EXPORT_KEY_PREFIX = 'olc-last-memories-exported-at|'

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

function isSelfieExpectedExpired(row: Record<string, unknown>, now: Date): boolean {
  if (row.image_deleted_at != null && row.image_deleted_at !== '') return true
  if (typeof row.image_expires_at === 'string') {
    const expMs = Date.parse(row.image_expires_at)
    if (Number.isFinite(expMs) && expMs <= now.getTime()) return true
  }
  return false
}

export function collectMediaRefs(
  tables: Record<string, Record<string, unknown>[]>,
  now: Date = new Date(),
): MediaRef[] {
  const seen = new Set<string>()
  const refs: MediaRef[] = []
  const add = (
    bucket: MediaRef['bucket'],
    path: unknown,
    table: ExportTableName,
    expectedExpired = false,
  ) => {
    if (typeof path !== 'string') return
    const trimmed = path.trim()
    if (!trimmed) return
    const key = `${bucket}|${trimmed}`
    if (seen.has(key)) return
    seen.add(key)
    refs.push(expectedExpired ? { bucket, path: trimmed, table, expectedExpired: true } : { bucket, path: trimmed, table })
  }

  for (const row of tables.selfies ?? []) {
    add('selfies', row.storage_path, 'selfies', isSelfieExpectedExpired(row, now))
  }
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
  for (const row of tables.photo_strips ?? []) add('memories', row.photo_path, 'photo_strips')
  for (const row of tables.planted_surprises ?? []) {
    add('memories', row.photo_path, 'planted_surprises')
    add('voice', row.voice_path, 'planted_surprises')
  }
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
    timeZone?: string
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

  if (Object.keys(tableErrors).length === EXPORT_TABLES.length) {
    throw new ExportError(
      "Couldn't read any of your data right now. No backup file was downloaded — please try again when you're online.",
    )
  }

  const mediaRefs = collectMediaRefs(tablesData, now)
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
          expected: Boolean(ref.expectedExpired),
        })
        return
      }
      const response = await fetchFn(signed.signedUrl)
      if (!response.ok) {
        skippedFiles.push({
          bucket: ref.bucket,
          path: ref.path,
          reason: `HTTP ${response.status}`,
          expected: Boolean(ref.expectedExpired),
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
        expected: Boolean(ref.expectedExpired),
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

  const failedMediaCount = skippedFiles.filter((f) => !f.expected).length
  const expectedExpiredCount = skippedFiles.filter((f) => f.expected).length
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
    failedMediaCount,
    expectedExpiredCount,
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
  const tz =
    opts.timeZone ??
    (tablesData.profiles?.find((p) => asStr(p.id) === me.id)?.timezone as string | undefined) ??
    'UTC'
  const daySlug = todayIn(tz, now)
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

export function getLastMemoriesExportedAt(userId: string): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(`${LAST_MEMORIES_EXPORT_KEY_PREFIX}${userId}`)
      : null
  } catch {
    return null
  }
}

export function setLastMemoriesExportedAt(userId: string, iso: string = new Date().toISOString()): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${LAST_MEMORIES_EXPORT_KEY_PREFIX}${userId}`, iso)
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

function asStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function fmtDate(val: unknown, timeZone = 'UTC'): string {
  const s = asStr(val)
  if (!s) return ''
  // Preserve plain calendar dates (YYYY-MM-DD) as-is.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const ms = Date.parse(s)
  if (Number.isFinite(ms)) return todayIn(timeZone, new Date(ms))
  return s.length >= 10 ? s.slice(0, 10) : s
}

function compareDesc(a: Record<string, unknown>, b: Record<string, unknown>, key = 'created_at'): number {
  const sa = asStr(a[key])
  const sb = asStr(b[key])
  if (sa === sb) return 0
  return sa < sb ? 1 : -1
}

function compareAsc(a: Record<string, unknown>, b: Record<string, unknown>, key: string): number {
  const sa = asStr(a[key])
  const sb = asStr(b[key])
  if (sa === sb) return 0
  return sa < sb ? -1 : 1
}

function safeBasename(path: string): string {
  const parts = sanitizeZipPath(path).split('/')
  return parts[parts.length - 1] || 'file'
}

function allocateUniqueZipPath(folder: string, rawPath: string, used: Set<string>): string {
  const base = safeBasename(rawPath)
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot) : ''

  let candidate = `${folder}/${base}`
  let counter = 2
  while (used.has(candidate)) {
    candidate = `${folder}/${stem}-${counter}${ext}`
    counter += 1
  }
  used.add(candidate)
  return candidate
}

function isSoftDeleted(row: Record<string, unknown>): boolean {
  return row.deleted_at != null && row.deleted_at !== ''
}

export function collectMemoriesMediaRefs(
  tables: Record<string, Record<string, unknown>[]>,
  now: Date = new Date(),
): { refs: MemoriesMediaRef[]; pathLookup: Map<string, string> } {
  const pathLookup = new Map<string, string>()
  const usedZipPaths = new Set<string>()
  const refs: MemoriesMediaRef[] = []

  const add = (
    bucket: MemoriesMediaRef['bucket'],
    rawPath: unknown,
    table: MemoriesExportTableName,
    folder: string,
    expectedExpired = false,
  ) => {
    const path = asStr(rawPath)
    if (!path) return
    const key = `${bucket}|${path}`
    if (pathLookup.has(key)) return
    const zipPath = allocateUniqueZipPath(folder, path, usedZipPaths)
    pathLookup.set(key, zipPath)
    refs.push(expectedExpired ? { bucket, path, table, zipPath, expectedExpired: true } : { bucket, path, table, zipPath })
  }

  for (const row of tables.notes ?? []) {
    if (isSoftDeleted(row)) continue
    add('memories', row.photo_path, 'notes', 'photos/notes')
  }
  for (const row of tables.letters ?? []) add('memories', row.photo_path, 'letters', 'photos/letters')
  for (const row of tables.capsules ?? []) {
    add('memories', row.photo_path, 'capsules', 'photos/capsules')
    add('voice', row.voice_path, 'capsules', 'voice-notes/capsules')
  }
  for (const row of tables.timeline_events ?? []) {
    if (isSoftDeleted(row)) continue
    add('memories', row.photo_path, 'timeline_events', 'photos/timeline')
  }
  for (const row of tables.corkboard_items ?? []) {
    if (isSoftDeleted(row)) continue
    add('memories', row.photo_path, 'corkboard_items', 'photos/corkboard')
  }
  for (const row of tables.bucket_places ?? []) {
    add('memories', row.photo_path, 'bucket_places', 'photos/bucket-list')
  }
  for (const row of tables.adventure_ideas ?? []) {
    add('memories', row.photo_path, 'adventure_ideas', 'photos/adventures')
  }
  for (const row of tables.photo_strips ?? []) {
    add('memories', row.photo_path, 'photo_strips', 'photos/photo-strips')
  }
  for (const row of tables.planted_surprises ?? []) {
    add('memories', row.photo_path, 'planted_surprises', 'photos/surprises')
    add('voice', row.voice_path, 'planted_surprises', 'voice-notes/surprises')
  }
  for (const row of tables.selfies ?? []) {
    add('selfies', row.storage_path, 'selfies', 'photos/selfies', isSelfieExpectedExpired(row, now))
  }
  for (const row of tables.voice_notes ?? []) {
    add('voice', row.storage_path, 'voice_notes', 'voice-notes/drawer')
  }

  return { refs, pathLookup }
}

function buildNameResolver(
  profiles: Record<string, unknown>[],
  me: { id: string; role: 'a' | 'b'; displayName: string },
): (id: unknown) => string {
  const byId = new Map<string, string>()
  const byRole = new Map<string, string>()
  for (const p of profiles) {
    const id = asStr(p.id)
    const display = asStr(p.nickname) || asStr(p.display_name)
    if (id && display) byId.set(id, display)
    const role = asStr(p.role)
    if (role && display) byRole.set(role, display)
  }
  return (raw: unknown): string => {
    const id = asStr(raw)
    if (!id) return 'Unknown'
    if (id === 'a' || id === 'b') return byRole.get(id) ?? (id === me.role ? me.displayName : 'Partner')
    if (id === 'both') return 'Both of us'
    if (id === 'self') return 'Myself'
    const found = byId.get(id)
    if (found) return found
    if (id === me.id) return me.displayName
    return 'Partner'
  }
}

function formatMediaLine(
  label: 'Photo' | 'Audio',
  bucket: MemoriesMediaRef['bucket'],
  rawPath: unknown,
  pathLookup: Map<string, string>,
): string | null {
  const path = asStr(rawPath)
  if (!path) return null
  const zipPath = pathLookup.get(`${bucket}|${path}`)
  if (!zipPath) return null
  return `- ${label}: \`../${zipPath}\``
}

function pushSectionHeader(title: string, subtitle: string): string[] {
  return [`# ${title}`, '', subtitle, '']
}

export function buildMemoriesKeepsakeFiles(
  tables: Record<string, Record<string, unknown>[]>,
  profiles: Record<string, unknown>[],
  me: { id: string; role: 'a' | 'b'; displayName: string },
  pathLookup: Map<string, string>,
  meta: {
    exportedAt: string
    timeZone?: string
    daysOfUs?: number | null
    mediaCount: number
    mediaDownloaded: number
    skippedFiles: ExportSkippedFile[]
    tableErrors: Record<string, string>
  },
): { entries: ZipEntryInput[]; sectionCounts: Record<string, number>; itemsCount: number } {
  const nameFor = buildNameResolver(profiles, me)
  const tz =
    meta.timeZone ??
    (profiles.find((p) => asStr(p.id) === me.id)?.timezone as string | undefined) ??
    'UTC'
  const fd = (val: unknown) => fmtDate(val, tz)
  const files: ZipEntryInput[] = []
  const sectionCounts: Record<string, number> = {}
  let itemsCount = 0

  const addFile = (filename: string, label: string, count: number, lines: string[]) => {
    if (count <= 0) return
    files.push({ name: `memories/${filename}`, data: lines.join('\n').trimEnd() + '\n' })
    sectionCounts[label] = count
    itemsCount += count
  }

  // 1. Sweet Things
  const sweetNotes = (tables.notes ?? [])
    .filter((r) => !isSoftDeleted(r) && asStr(r.kind) === 'sweet')
    .sort((a, b) => compareDesc(a, b))
  if (sweetNotes.length > 0) {
    const lines = pushSectionHeader('Sweet Things', 'Little moments and sweet notes we wrote for each other.')
    for (const r of sweetNotes) {
      const draftTag = r.is_draft ? ' [Draft]' : ''
      lines.push(`## ${fd(r.created_at) || 'Undated'} — ${nameFor(r.author_id)}${draftTag}`)
      lines.push('')
      lines.push(asStr(r.body))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('sweet-things.md', 'Sweet Things', sweetNotes.length, lines)
  }

  // 2. Little Wishes
  const wishNotes = (tables.notes ?? [])
    .filter((r) => !isSoftDeleted(r) && asStr(r.kind) === 'wish')
    .sort((a, b) => compareDesc(a, b))
  if (wishNotes.length > 0) {
    const lines = pushSectionHeader('Little Wishes', 'Gentle wishes, big and small, shared together.')
    for (const r of wishNotes) {
      const draftTag = r.is_draft ? ' [Draft]' : ''
      const details = [
        asStr(r.tag) ? `Tag: ${asStr(r.tag).replace('_', ' ')}` : '',
        asStr(r.status) ? `Status: ${asStr(r.status).replace('_', ' ')}` : '',
        fd(r.resolved_at) ? `Resolved: ${fd(r.resolved_at)}` : '',
      ].filter(Boolean)
      lines.push(`## ${fd(r.created_at) || 'Undated'} — ${nameFor(r.author_id)}${draftTag}`)
      if (details.length > 0) lines.push('', `*${details.join(' · ')}*`)
      lines.push('', asStr(r.body))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('little-wishes.md', 'Little Wishes', wishNotes.length, lines)
  }

  // 3. Gratitude & Love Notes
  const gratitude = [...(tables.gratitude_items ?? [])].sort((a, b) => compareDesc(a, b))
  if (gratitude.length > 0) {
    const lines = pushSectionHeader('Gratitude & Love Notes', 'Thank-yous and love notes from the jar.')
    for (const r of gratitude) {
      const kindLabel = asStr(r.kind) === 'love' ? 'Love note' : 'Thank you'
      lines.push(`## ${fd(r.created_at) || 'Undated'} — ${nameFor(r.author_id)} (${kindLabel})`)
      lines.push('', asStr(r.body), '', '---', '')
    }
    addFile('gratitude-and-love-notes.md', 'Gratitude & Love Notes', gratitude.length, lines)
  }

  // 4. Questions & Answers (only answered questions)
  const answersByQuestion = new Map<string, Record<string, unknown>[]>()
  for (const ans of tables.question_answers ?? []) {
    const qid = asStr(ans.question_id)
    if (!qid) continue
    const list = answersByQuestion.get(qid) ?? []
    list.push(ans)
    answersByQuestion.set(qid, list)
  }
  const questionsById = new Map<string, Record<string, unknown>>()
  for (const q of tables.questions ?? []) {
    const id = asStr(q.id)
    if (id) questionsById.set(id, q)
  }
  const answeredQuestionIds = Array.from(answersByQuestion.keys())
  if (answeredQuestionIds.length > 0) {
    answeredQuestionIds.sort((qa, qb) => {
      const latestA = (answersByQuestion.get(qa) ?? []).map((x) => asStr(x.created_at)).sort().pop() ?? ''
      const latestB = (answersByQuestion.get(qb) ?? []).map((x) => asStr(x.created_at)).sort().pop() ?? ''
      return latestA < latestB ? 1 : latestA > latestB ? -1 : 0
    })
    const lines = pushSectionHeader('Questions & Answers', 'Every question of the day we answered together.')
    for (const qid of answeredQuestionIds) {
      const q = questionsById.get(qid)
      const qText = asStr(q?.text) || 'Daily Question'
      lines.push(`## ${qText}`, '')
      const qAnswers = (answersByQuestion.get(qid) ?? []).sort((a, b) => compareAsc(a, b, 'created_at'))
      for (const a of qAnswers) {
        lines.push(`- **${nameFor(a.author_id)}** (${fd(a.created_at) || 'Undated'}): ${asStr(a.body)}`)
      }
      lines.push('', '---', '')
    }
    addFile('questions-and-answers.md', 'Questions & Answers', answeredQuestionIds.length, lines)
  }

  // 5. Weekly Reviews
  const reviews = [...(tables.weekly_reviews ?? [])].sort((a, b) => compareDesc(a, b, 'week_start'))
  if (reviews.length > 0) {
    const lines = pushSectionHeader('Weekly Reviews', 'Reflections on our highs, lows, and hopes for the week ahead.')
    for (const r of reviews) {
      lines.push(`## Week of ${fd(r.week_start) || 'Unknown'} — ${nameFor(r.author_id)}`, '')
      if (asStr(r.high)) lines.push(`- **High:** ${asStr(r.high)}`)
      if (asStr(r.low)) lines.push(`- **Low:** ${asStr(r.low)}`)
      if (asStr(r.next_week)) lines.push(`- **Next week:** ${asStr(r.next_week)}`)
      lines.push('', '---', '')
    }
    addFile('weekly-reviews.md', 'Weekly Reviews', reviews.length, lines)
  }

  // 6. Mailbox Letters
  const letters = [...(tables.letters ?? [])].sort((a, b) => compareDesc(a, b, 'deliver_at'))
  if (letters.length > 0) {
    const lines = pushSectionHeader('Letters', 'Mailbox letters delivered between us.')
    for (const r of letters) {
      const details = [
        `Deliver: ${fd(r.deliver_at) || 'Unknown'}`,
        asStr(r.stationery) ? `Stationery: ${asStr(r.stationery)}` : '',
        r.opened_at ? `Opened: ${fd(r.opened_at)}` : 'Unopened',
      ].filter(Boolean)
      lines.push(`## From ${nameFor(r.from_id)} to ${nameFor(r.to_id)}`)
      lines.push('', `*${details.join(' · ')}*`, '', asStr(r.body))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('letters.md', 'Letters', letters.length, lines)
  }

  // 7. Time Capsules
  const capsules = [...(tables.capsules ?? [])].sort((a, b) => compareDesc(a, b, 'unlock_at'))
  if (capsules.length > 0) {
    const lines = pushSectionHeader('Time Capsules', 'Messages, photos, and voice clips sealed for later.')
    for (const r of capsules) {
      const title = asStr(r.title) || 'Untitled capsule'
      const details = [
        `From: ${nameFor(r.author_id)}`,
        `To: ${nameFor(r.to)}`,
        `Unlock date: ${fd(r.unlock_at) || 'Unknown'}`,
        r.opened_at ? `Opened: ${fd(r.opened_at)}` : '',
      ].filter(Boolean)
      lines.push(`## ${title}`, '', `*${details.join(' · ')}*`)
      if (asStr(r.body)) lines.push('', asStr(r.body))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      const audio = formatMediaLine('Audio', 'voice', r.voice_path, pathLookup)
      if (photo || audio) lines.push('')
      if (photo) lines.push(photo)
      if (audio) lines.push(audio)
      lines.push('', '---', '')
    }
    addFile('time-capsules.md', 'Time Capsules', capsules.length, lines)
  }

  // 8. Voice Notes
  const voiceNotes = [...(tables.voice_notes ?? [])].sort((a, b) => compareDesc(a, b))
  if (voiceNotes.length > 0) {
    const lines = pushSectionHeader('Voice Notes', 'Voice recordings saved in the Voice Note Drawer.')
    for (const r of voiceNotes) {
      const fav = r.favorited ? ' · Favorite' : ''
      const dur = typeof r.duration_s === 'number' ? `${r.duration_s}s` : ''
      const headerMeta = [fd(r.created_at) || 'Undated', dur].filter(Boolean).join(' · ')
      lines.push(`## From ${nameFor(r.from_id)} to ${nameFor(r.to_id)} (${headerMeta}${fav})`)
      if (asStr(r.caption)) lines.push('', asStr(r.caption))
      const audio = formatMediaLine('Audio', 'voice', r.storage_path, pathLookup)
      if (audio) lines.push('', audio)
      lines.push('', '---', '')
    }
    addFile('voice-notes.md', 'Voice Notes', voiceNotes.length, lines)
  }

  // 9. Timeline Milestones
  const timeline = (tables.timeline_events ?? [])
    .filter((r) => !isSoftDeleted(r))
    .sort((a, b) => compareAsc(a, b, 'event_date'))
  if (timeline.length > 0) {
    const lines = pushSectionHeader('Timeline Milestones', 'Our story along the milestone path.')
    for (const r of timeline) {
      const emoji = asStr(r.emoji) ? `${asStr(r.emoji)} ` : ''
      lines.push(`## ${fd(r.event_date) || 'Undated'} — ${emoji}${asStr(r.title) || 'Milestone'}`)
      if (asStr(r.description)) lines.push('', asStr(r.description))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('timeline-milestones.md', 'Timeline Milestones', timeline.length, lines)
  }

  // 10. Photo Corkboard
  const corkboard = (tables.corkboard_items ?? [])
    .filter((r) => !isSoftDeleted(r))
    .sort((a, b) => compareDesc(a, b))
  if (corkboard.length > 0) {
    const lines = pushSectionHeader('Photo Corkboard', 'Polaroid snapshots pinned on our board.')
    for (const r of corkboard) {
      lines.push(`## ${fd(r.created_at) || 'Undated'} — ${nameFor(r.created_by)}`)
      if (asStr(r.caption)) lines.push('', asStr(r.caption))
      const stickers = Array.isArray(r.stickers)
        ? r.stickers.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : []
      if (stickers.length > 0) lines.push('', `- Stickers: ${stickers.join(' ')}`)
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('photo-corkboard.md', 'Photo Corkboard', corkboard.length, lines)
  }

  // 11. Bucket List
  const bucket = [...(tables.bucket_places ?? [])].sort((a, b) => compareDesc(a, b))
  if (bucket.length > 0) {
    const lines = pushSectionHeader('Bucket List', 'Places we are dreaming of and places we have visited.')
    for (const r of bucket) {
      const status = asStr(r.status) === 'visited' ? 'Visited' : 'Dreaming'
      const visited = fd(r.visited_on) ? ` · Visited on ${fd(r.visited_on)}` : ''
      lines.push(`## ${asStr(r.title) || 'Place'} (${status}${visited})`)
      if (asStr(r.note)) lines.push('', asStr(r.note))
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('bucket-list.md', 'Bucket List', bucket.length, lines)
  }

  // 12. Adventures
  const adventures = [...(tables.adventure_ideas ?? [])].sort((a, b) => compareDesc(a, b))
  if (adventures.length > 0) {
    const lines = pushSectionHeader('Adventures', 'Date ideas and adventures we planned or finished.')
    for (const r of adventures) {
      const status = asStr(r.status) === 'done' ? 'Done' : 'Idea'
      const details = [
        asStr(r.category) ? `Category: ${asStr(r.category).replace('_', ' ')}` : '',
        `Status: ${status}`,
        fd(r.done_on) ? `Done: ${fd(r.done_on)}` : '',
        typeof r.rating_a === 'number' ? `${nameFor('a')} rating: ${r.rating_a}/5` : '',
        typeof r.rating_b === 'number' ? `${nameFor('b')} rating: ${r.rating_b}/5` : '',
      ].filter(Boolean)
      lines.push(`## ${asStr(r.title) || 'Adventure'}`, '', `*${details.join(' · ')}*`)
      const photo = formatMediaLine('Photo', 'memories', r.photo_path, pathLookup)
      if (photo) lines.push('', photo)
      lines.push('', '---', '')
    }
    addFile('adventures.md', 'Adventures', adventures.length, lines)
  }

  // 13. Goals Garden
  const goals = [...(tables.goals ?? [])].sort((a, b) => compareDesc(a, b))
  if (goals.length > 0) {
    const lines = pushSectionHeader('Goals Garden', 'Shared goals and plants grown together.')
    for (const r of goals) {
      const progress = typeof r.progress === 'number' ? r.progress : 0
      const target = typeof r.target === 'number' ? r.target : 1
      const plant = asStr(r.plant_type) ? ` · Plant: ${asStr(r.plant_type)}` : ''
      const completed = fd(r.completed_at) ? ` · Bloomed on ${fd(r.completed_at)}` : ''
      lines.push(`- **${asStr(r.title) || 'Goal'}** — ${progress}/${target}${plant}${completed}`)
    }
    addFile('goals-garden.md', 'Goals Garden', goals.length, lines)
  }

  // 14. Wishlist
  const wishlist = [...(tables.wishlist_items ?? [])].sort((a, b) => compareDesc(a, b))
  if (wishlist.length > 0) {
    const lines = pushSectionHeader('Wishlist', 'Wishes visible to you (unrevealed partner wishes stay private).')
    for (const r of wishlist) {
      const status = r.got_it ? 'Got it / done' : r.revealed ? 'Revealed' : 'Private draft'
      const details = [
        `For: ${nameFor(r.owner_id)}`,
        asStr(r.occasion) ? `Occasion: ${asStr(r.occasion)}` : '',
        `Status: ${status}`,
      ].filter(Boolean)
      lines.push(`## ${asStr(r.title) || 'Wish'}`, '', `*${details.join(' · ')}*`)
      if (asStr(r.note)) lines.push('', asStr(r.note))
      if (asStr(r.link)) lines.push('', `- Link: ${asStr(r.link)}`)
      lines.push('', '---', '')
    }
    addFile('wishlist.md', 'Wishlist', wishlist.length, lines)
  }

  // 15. Little Promises
  const promises = [...(tables.promises ?? [])].sort((a, b) => compareDesc(a, b))
  if (promises.length > 0) {
    const lines = pushSectionHeader('Little Promises', 'Promise coupons written for each other.')
    for (const r of promises) {
      const details = [
        `From: ${nameFor(r.from_id)} to ${nameFor(r.to_id)}`,
        fd(r.expires_at) ? `Expires: ${fd(r.expires_at)}` : '',
        r.redeemed_at ? `Fulfilled: ${fd(r.redeemed_at)}` : 'Open',
      ].filter(Boolean)
      lines.push(`## ${asStr(r.title) || 'Promise'}`, '', `*${details.join(' · ')}*`)
      if (asStr(r.description)) lines.push('', asStr(r.description))
      lines.push('', '---', '')
    }
    addFile('little-promises.md', 'Little Promises', promises.length, lines)
  }

  // 16. Comfort Menu
  const comfort = [...(tables.comfort_items ?? [])].sort((a, b) => compareDesc(a, b))
  if (comfort.length > 0) {
    const lines = pushSectionHeader('Comfort Menu', 'Things that help us feel better on tough days.')
    for (const r of comfort) {
      lines.push(`- **${nameFor(r.owner_id)}:** ${asStr(r.text)}`)
    }
    addFile('comfort-menu.md', 'Comfort Menu', comfort.length, lines)
  }

  // 17. Mood Journal
  const moods = [...(tables.moods ?? [])].sort((a, b) => compareDesc(a, b, 'day'))
  if (moods.length > 0) {
    const lines = pushSectionHeader('Mood Journal', 'Daily mood check-ins, weather, and energy notes.')
    for (const r of moods) {
      const bits = [
        asStr(r.orb_color) ? `Mood: ${asStr(r.orb_color)}` : '',
        asStr(r.orb_shape) ? `Shape: ${asStr(r.orb_shape)}` : '',
        asStr(r.weather) ? `Weather: ${asStr(r.weather)}` : '',
        typeof r.battery === 'number' ? `Energy: ${r.battery}%` : '',
      ].filter(Boolean)
      lines.push(`## ${fd(r.day) || 'Undated'} — ${nameFor(r.author_id)}`)
      if (bits.length > 0) lines.push('', `*${bits.join(' · ')}*`)
      if (asStr(r.note)) lines.push('', asStr(r.note))
      if (asStr(r.battery_note)) lines.push('', `Energy note: ${asStr(r.battery_note)}`)
      lines.push('', '---', '')
    }
    addFile('mood-journal.md', 'Mood Journal', moods.length, lines)
  }

  // 18. Quiz & This or That (only answered or custom user-created items)
  const quizAnswersByQ = new Map<string, Record<string, unknown>[]>()
  for (const a of tables.quiz_answers ?? []) {
    const qid = asStr(a.question_id)
    if (!qid) continue
    const list = quizAnswersByQ.get(qid) ?? []
    list.push(a)
    quizAnswersByQ.set(qid, list)
  }
  const keepQuizQs = (tables.quiz_questions ?? []).filter(
    (q) => q.created_by != null || quizAnswersByQ.has(asStr(q.id)),
  )

  const totChoicesByPair = new Map<string, Record<string, unknown>[]>()
  for (const c of tables.this_or_that_choices ?? []) {
    const pid = asStr(c.pair_id)
    if (!pid) continue
    const list = totChoicesByPair.get(pid) ?? []
    list.push(c)
    totChoicesByPair.set(pid, list)
  }
  const keepTotPairs = (tables.this_or_that_pairs ?? []).filter(
    (p) => p.created_by != null || totChoicesByPair.has(asStr(p.id)),
  )

  const playCount = keepQuizQs.length + keepTotPairs.length
  if (playCount > 0) {
    const lines = pushSectionHeader('Know-Me Quiz & This or That', 'Answered and custom questions we played together.')
    if (keepQuizQs.length > 0) {
      lines.push('## Know-Me Quiz', '')
      for (const q of keepQuizQs) {
        lines.push(`### ${asStr(q.text)}`)
        const qAns = quizAnswersByQ.get(asStr(q.id)) ?? []
        if (qAns.length === 0) {
          lines.push('- *(No revealed answers yet)*')
        } else {
          for (const a of qAns) {
            const val = asStr(a.answer) ? `Answer: ${asStr(a.answer)}` : asStr(a.guess) ? `Guess: ${asStr(a.guess)}` : ''
            if (val) {
              lines.push(`- **${nameFor(a.answered_by)}** (about ${nameFor(a.about_id)}): ${val}`)
            }
          }
        }
        lines.push('')
      }
    }
    if (keepTotPairs.length > 0) {
      lines.push('## This or That', '')
      for (const p of keepTotPairs) {
        const optA = asStr(p.option_a)
        const optB = asStr(p.option_b)
        lines.push(`### ${optA} vs ${optB}`)
        const pChoices = totChoicesByPair.get(asStr(p.id)) ?? []
        if (pChoices.length === 0) {
          lines.push('- *(No revealed picks yet)*')
        } else {
          for (const c of pChoices) {
            const picked = asStr(c.choice) === 'a' ? optA : optB
            lines.push(`- **${nameFor(c.user_id)}:** ${picked}`)
          }
        }
        lines.push('')
      }
    }
    addFile('quiz-and-this-or-that.md', 'Quiz & This or That', playCount, lines)
  }

  // Our Shared Playlist (safe https:// links only, zero embeds)
  const playlistItems = (tables.playlist_items ?? []).slice().sort((a, b) => compareDesc(a, b))
  if (playlistItems.length > 0) {
    const lines = pushSectionHeader('Our Playlist', 'Songs that remind us of each other.')
    for (const s of playlistItems) {
      const artist = asStr(s.artist) ? ` — ${asStr(s.artist)}` : ''
      const vibe = asStr(s.vibe) ? ` (${asStr(s.vibe).replace(/_/g, ' ')})` : ''
      lines.push(`### ${asStr(s.title)}${artist}${vibe}`)
      lines.push(`- *Added by ${nameFor(s.created_by)} · ${fd(s.created_at)}*`)
      if (asStr(s.url)) lines.push(`- Link: ${asStr(s.url)}`)
      if (asStr(s.note)) lines.push('', asStr(s.note))
      lines.push('')
    }
    addFile('our-playlist.md', 'Our Playlist', playlistItems.length, lines)
  }

  // README.txt (human summary, no JSON or app config)
  const readmeLines = [
    'Our Little Home — Memories & Media Keepsakes Export',
    '====================================================',
    `Exported on: ${fd(meta.exportedAt)} (${meta.exportedAt})`,
    `Exported by: ${me.displayName}`,
    ...(meta.daysOfUs && meta.daysOfUs > 0 ? [`Milestone: Day ${meta.daysOfUs} of us`] : []),
    '',
    'This archive contains only your shared memories, notes, keepsakes,',
    'voice notes, and attached photos — without website settings or database JSON.',
    '',
    'Contents:',
    `- Readable keepsake files: ${files.length} file(s) in memories/`,
    `- Total saved items: ${itemsCount}`,
    `- Media downloaded: ${meta.mediaDownloaded} / ${meta.mediaCount} file(s) in photos/ and voice-notes/`,
  ]
  if (Object.keys(sectionCounts).length > 0) {
    readmeLines.push('', 'Sections included:')
    for (const [label, count] of Object.entries(sectionCounts)) {
      readmeLines.push(`- ${label}: ${count}`)
    }
  }
  if (meta.skippedFiles.length > 0) {
    readmeLines.push('', `Unavailable/skipped media files (${meta.skippedFiles.length}):`)
    for (const f of meta.skippedFiles) {
      readmeLines.push(`- ${f.bucket}/${f.path}: ${f.reason}`)
    }
  }
  const errorKeys = Object.keys(meta.tableErrors)
  if (errorKeys.length > 0) {
    readmeLines.push('', 'Sections that could not be read:')
    for (const k of errorKeys) {
      readmeLines.push(`- ${k}: ${meta.tableErrors[k]}`)
    }
  }
  readmeLines.push(
    '',
    'Privacy note:',
    'Sealed future letters/capsules, private drafts, and unrevealed partner',
    'wishlist items stay protected by database RLS and are excluded until',
    'they unlock or reveal.',
  )

  return {
    entries: [{ name: 'README.txt', data: readmeLines.join('\n') + '\n' }, ...files],
    sectionCounts,
    itemsCount,
  }
}

export async function runMemoriesExport(
  client: SupabaseClient,
  me: { id: string; role: 'a' | 'b'; displayName: string },
  opts: {
    now?: Date
    timeZone?: string
    daysOfUs?: number | null
    fetchImpl?: typeof fetch
    onProgress?: (progress: ExportProgress) => void
  } = {},
): Promise<MemoriesExportResult> {
  const now = opts.now ?? new Date()
  const fetchFn = opts.fetchImpl ?? globalThis.fetch
  const emit = opts.onProgress

  const totalTablesToRead = MEMORIES_EXPORT_TABLES.length + 1 // +1 for profiles name lookup
  const tablesData: Record<string, Record<string, unknown>[]> = {}
  const tableErrors: Record<string, string> = {}

  emit?.({
    phase: 'tables',
    tablesDone: 0,
    tablesTotal: totalTablesToRead,
    mediaDone: 0,
    mediaTotal: 0,
    currentLabel: 'names',
  })

  // Read profiles strictly in memory for human-readable author names (never written to ZIP).
  const profilesRes = await fetchAllRows(client, 'profiles')
  const profiles = profilesRes.rows.map((r) => {
    const copy = { ...r }
    delete copy.push_subscriptions
    return copy
  })

  for (let i = 0; i < MEMORIES_EXPORT_TABLES.length; i += 1) {
    const table = MEMORIES_EXPORT_TABLES[i]
    emit?.({
      phase: 'tables',
      tablesDone: i + 1,
      tablesTotal: totalTablesToRead,
      mediaDone: 0,
      mediaTotal: 0,
      currentLabel: table,
    })
    const res = await fetchAllRows(client, table)
    tablesData[table] = res.rows
    if (res.error) tableErrors[table] = res.error
  }

  if (Object.keys(tableErrors).length === MEMORIES_EXPORT_TABLES.length) {
    throw new ExportError(
      "Couldn't read any of your memories right now. No ZIP file was downloaded — please try again when you're online.",
    )
  }

  const { refs: mediaRefs, pathLookup } = collectMemoriesMediaRefs(tablesData, now)
  const skippedFiles: ExportSkippedFile[] = []
  const mediaEntries: ZipEntryInput[] = []
  let mediaDone = 0

  emit?.({
    phase: 'media',
    tablesDone: totalTablesToRead,
    tablesTotal: totalTablesToRead,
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
          expected: Boolean(ref.expectedExpired),
        })
        return
      }
      const response = await fetchFn(signed.signedUrl)
      if (!response.ok) {
        skippedFiles.push({
          bucket: ref.bucket,
          path: ref.path,
          reason: `HTTP ${response.status}`,
          expected: Boolean(ref.expectedExpired),
        })
        return
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      mediaEntries.push({
        name: sanitizeZipPath(ref.zipPath),
        data: bytes,
      })
    } catch (err) {
      skippedFiles.push({
        bucket: ref.bucket,
        path: ref.path,
        reason: err instanceof Error ? err.message : 'Download failed',
        expected: Boolean(ref.expectedExpired),
      })
    } finally {
      mediaDone += 1
      emit?.({
        phase: 'media',
        tablesDone: totalTablesToRead,
        tablesTotal: totalTablesToRead,
        mediaDone,
        mediaTotal: mediaRefs.length,
        currentLabel: ref.path,
      })
    }
  })

  const failedMediaCount = skippedFiles.filter((f) => !f.expected).length
  const expectedExpiredCount = skippedFiles.filter((f) => f.expected).length
  const exportedAt = now.toISOString()

  emit?.({
    phase: 'zip',
    tablesDone: totalTablesToRead,
    tablesTotal: totalTablesToRead,
    mediaDone: mediaRefs.length,
    mediaTotal: mediaRefs.length,
  })

  const tz =
    opts.timeZone ??
    (profiles.find((p) => asStr(p.id) === me.id)?.timezone as string | undefined) ??
    'UTC'
  const { entries: docEntries, sectionCounts, itemsCount } = buildMemoriesKeepsakeFiles(
    tablesData,
    profiles,
    me,
    pathLookup,
    {
      exportedAt,
      timeZone: tz,
      daysOfUs: opts.daysOfUs ?? null,
      mediaCount: mediaRefs.length,
      mediaDownloaded: mediaEntries.length,
      skippedFiles,
      tableErrors,
    },
  )

  const summary: MemoriesExportSummary = {
    exportedAt,
    exportedBy: {
      id: me.id,
      role: me.role,
      displayName: me.displayName,
    },
    itemsCount,
    sectionsCount: Object.keys(sectionCounts).length,
    sectionCounts,
    mediaCount: mediaRefs.length,
    mediaDownloaded: mediaEntries.length,
    failedMediaCount,
    expectedExpiredCount,
    skippedFiles,
    tableErrors,
  }

  const blob = buildStoreZipBlob([...docEntries, ...mediaEntries], now)
  const daySlug = todayIn(tz, now)
  const filename = `our-little-home-memories-${daySlug}.zip`

  emit?.({
    phase: 'done',
    tablesDone: totalTablesToRead,
    tablesTotal: totalTablesToRead,
    mediaDone: mediaRefs.length,
    mediaTotal: mediaRefs.length,
  })

  return { blob, filename, summary }
}
