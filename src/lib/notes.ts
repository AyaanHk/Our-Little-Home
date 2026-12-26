import { todayIn } from './time'

export type NoteKind = 'sweet' | 'wish'
export type WishStatus = 'open' | 'talked_about' | 'resolved'
export type WishTag = 'tiny' | 'medium' | 'lets_talk'

export interface Note {
  id: string
  created_at: string
  author_id: string
  kind: NoteKind
  body: string
  tag: WishTag | null
  status: WishStatus | null
  is_draft: boolean
  photo_path: string | null
  resolved_at: string | null
  resolve_requested_by?: string | null
  resolve_requested_at?: string | null
  deleted_at: string | null
}

export const TAG_LABEL: Record<WishTag, string> = {
  tiny: 'tiny',
  medium: 'medium',
  lets_talk: "let's talk",
}

export const STATUS_LABEL: Record<WishStatus, string> = {
  open: 'open',
  talked_about: 'talked about',
  resolved: 'resolved',
}

export const STATUS_ORDER: WishStatus[] = ['open', 'talked_about', 'resolved']

export interface NoteFilters {
  author: 'all' | 'me' | 'them'
  kind: 'all' | NoteKind
  tag: 'all' | WishTag
  status: 'all' | WishStatus
  from: string
  to: string
}

export const NO_FILTERS: NoteFilters = {
  author: 'all',
  kind: 'all',
  tag: 'all',
  status: 'all',
  from: '',
  to: '',
}

export function activeFilterCount(f: NoteFilters): number {
  let n = 0
  if (f.author !== 'all') n++
  if (f.kind !== 'all') n++
  if (f.tag !== 'all') n++
  if (f.status !== 'all') n++
  if (f.from) n++
  if (f.to) n++
  return n
}

export function noteDay(note: Pick<Note, 'created_at'>, tz: string): string {
  return todayIn(tz, new Date(note.created_at))
}

export function filterNotes(notes: Note[], f: NoteFilters, meId: string, tz: string): Note[] {
  return notes.filter((n) => {
    if (n.deleted_at) return false
    if (f.author === 'me' && n.author_id !== meId) return false
    if (f.author === 'them' && n.author_id === meId) return false
    if (f.kind !== 'all' && n.kind !== f.kind) return false
    if (f.tag !== 'all' && n.tag !== f.tag) return false
    if (f.status !== 'all' && n.status !== f.status) return false
    if (f.from || f.to) {
      const day = noteDay(n, tz)
      if (f.from && day < f.from) return false
      if (f.to && day > f.to) return false
    }
    return true
  })
}

export type SortKey = 'date' | 'author' | 'kind' | 'tag' | 'status'
export type SortDir = 'asc' | 'desc'

function statusRank(s: WishStatus | null): number {
  if (!s) return STATUS_ORDER.length
  const i = STATUS_ORDER.indexOf(s)
  return i === -1 ? STATUS_ORDER.length : i
}

export function sortNotes(notes: Note[], key: SortKey, dir: SortDir, names: Record<string, string>): Note[] {
  const mult = dir === 'asc' ? 1 : -1
  return [...notes].sort((a, b) => {
    let cmp = 0
    if (key === 'date') {
      cmp = Date.parse(a.created_at) - Date.parse(b.created_at)
    } else if (key === 'author') {
      cmp = (names[a.author_id] ?? '').localeCompare(names[b.author_id] ?? '')
    } else if (key === 'kind') {
      cmp = a.kind.localeCompare(b.kind)
    } else if (key === 'tag') {
      cmp = (a.tag ? TAG_LABEL[a.tag] : '').localeCompare(b.tag ? TAG_LABEL[b.tag] : '')
    } else if (key === 'status') {
      cmp = statusRank(a.status) - statusRank(b.status)
    }
    if (cmp !== 0) return cmp * mult
    return Date.parse(b.created_at) - Date.parse(a.created_at)
  })
}

export type GratitudeKind = 'gratitude' | 'love'

export interface GratitudeRow {
  id: string
  created_at: string
  author_id: string
  body: string
  kind: GratitudeKind
  source_note_id: string | null
}

export interface JarItem {
  id: string
  created_at: string
  author_id: string
  body: string
  kind: 'sweet' | 'thanks' | 'love'
}

export function jarItems(
  notes: Pick<Note, 'id' | 'created_at' | 'author_id' | 'body' | 'kind' | 'deleted_at'>[],
  thanks: GratitudeRow[],
): JarItem[] {
  const fromNotes: JarItem[] = notes
    .filter((n) => !n.deleted_at && n.kind === 'sweet')
    .map((n) => ({ id: n.id, created_at: n.created_at, author_id: n.author_id, body: n.body, kind: 'sweet' }))
  const fromThanks: JarItem[] = thanks
    .filter((t) => t.source_note_id == null)
    .map((t) => ({
      id: t.id,
      created_at: t.created_at,
      author_id: t.author_id,
      body: t.body,
      kind: t.kind === 'love' ? 'love' : 'thanks',
    }))
  return [...fromNotes, ...fromThanks].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

export const NOTES_PAGE_SIZE = 50
export const JAR_PAGE_SIZE = 50
export const NOTE_EDIT_WINDOW_MS = 15 * 60 * 1000
export const NOTE_DELETE_WINDOW_MS = 48 * 60 * 60 * 1000

/** Own notes/wishes can be edited for 15 minutes after sending (private drafts stay editable until shared). */
export function canEditNote(
  note: Pick<Note, 'created_at' | 'is_draft' | 'deleted_at'>,
  now: Date = new Date(),
): boolean {
  if (note.deleted_at) return false
  if (note.is_draft) return true
  const createdMs = Date.parse(note.created_at)
  if (!Number.isFinite(createdMs)) return false
  return now.getTime() - createdMs <= NOTE_EDIT_WINDOW_MS
}

/** Own notes/wishes can be deleted for 48 hours (2 days) after sending (private drafts stay deletable until shared). */
export function canDeleteNote(
  note: Pick<Note, 'created_at' | 'is_draft' | 'deleted_at'>,
  now: Date = new Date(),
): boolean {
  if (note.deleted_at) return false
  if (note.is_draft) return true
  const createdMs = Date.parse(note.created_at)
  if (!Number.isFinite(createdMs)) return false
  return now.getTime() - createdMs <= NOTE_DELETE_WINDOW_MS
}

/** Collapses line breaks and repeated whitespace for a clean single-line table preview. */
export function notePreview(body: string): string {
  return body.replace(/\s+/g, ' ').trim()
}

/** Merges a freshly polled latest page with older paginated rows, deduplicating by id (latest wins) newest-first. */
export function mergePaginatedById<T extends { id: string; created_at: string }>(latest: T[], older: T[]): T[] {
  const byId = new Map<string, T>()
  for (const item of older) byId.set(item.id, item)
  for (const item of latest) byId.set(item.id, item)
  return [...byId.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

export function jarLevel(count: number): number {
  return Math.min(1, Math.max(0, count) / 50)
}

/** Picks a random memory from the jar with equal chance for every item, avoiding excluded ids until all items have been seen. */
export function pickMemory(
  items: JarItem[],
  _now?: Date,
  rng: () => number = Math.random,
  excludeId?: string | ReadonlySet<string> | readonly string[],
): JarItem | null {
  if (items.length === 0) return null
  const excludedList =
    excludeId === undefined
      ? []
      : typeof excludeId === 'string'
        ? [excludeId]
        : Array.from(excludeId)
  const excluded = new Set(excludedList)
  const lastExcluded = excludedList[excludedList.length - 1]
  const allUnseen = items.filter((i) => !excluded.has(i.id))
  const pool =
    allUnseen.length > 0
      ? allUnseen
      : lastExcluded && items.length > 1
        ? items.filter((i) => i.id !== lastExcluded)
        : items
  const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length))
  return pool[idx] ?? null
}

const pendingHardDeletes = new Map<string, ReturnType<typeof setTimeout>>()
const PENDING_DELETES_KEY = 'olc:pending-note-deletes'

export interface PendingNoteDelete {
  id: string
  photoPath: string | null
  purgeAt: number
}

function readPendingDeletes(): PendingNoteDelete[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(PENDING_DELETES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is PendingNoteDelete =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PendingNoteDelete).id === 'string' &&
        typeof (item as PendingNoteDelete).purgeAt === 'number',
    )
  } catch {
    return []
  }
}

function writePendingDeletes(entries: PendingNoteDelete[]): void {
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

function upsertPendingDelete(entry: PendingNoteDelete): void {
  const rest = readPendingDeletes().filter((e) => e.id !== entry.id)
  writePendingDeletes([...rest, entry])
}

function removePendingDelete(noteId: string): void {
  const current = readPendingDeletes()
  const next = current.filter((e) => e.id !== noteId)
  if (next.length !== current.length) writePendingDeletes(next)
}

/** Schedules permanent DB/storage removal after the 10-second Undo window closes (persisted to localStorage so reloads don't lose it). */
export function scheduleNoteHardDelete(
  noteId: string,
  executor: () => Promise<void>,
  delayMs = 10_500,
  photoPath: string | null = null,
): void {
  const existing = pendingHardDeletes.get(noteId)
  if (existing) clearTimeout(existing)
  upsertPendingDelete({ id: noteId, photoPath, purgeAt: Date.now() + delayMs })
  const timer = setTimeout(() => {
    pendingHardDeletes.delete(noteId)
    removePendingDelete(noteId)
    void executor().catch(() => undefined)
  }, delayMs)
  pendingHardDeletes.set(noteId, timer)
}

/** True when a note is currently inside the active client-side Undo window. */
export function isPendingNoteDelete(noteId: string): boolean {
  if (pendingHardDeletes.has(noteId)) return true
  return readPendingDeletes().some((e) => e.id === noteId && e.purgeAt > Date.now())
}

/** Cancels a scheduled permanent note deletion (called immediately when Undo is tapped). */
export function cancelNoteHardDelete(noteId: string): boolean {
  const existing = pendingHardDeletes.get(noteId)
  removePendingDelete(noteId)
  if (!existing) return false
  clearTimeout(existing)
  pendingHardDeletes.delete(noteId)
  return true
}

/** Flushes any persisted pending note hard-deletes whose Undo window has expired, and re-arms timers for active ones. */
export async function flushPendingNoteHardDeletes(
  deleteFn: (id: string, photoPath: string | null) => Promise<void>,
): Promise<void> {
  const entries = readPendingDeletes()
  if (entries.length === 0) return
  const now = Date.now()
  const due: PendingNoteDelete[] = []
  const upcoming: PendingNoteDelete[] = []
  for (const entry of entries) {
    if (entry.purgeAt <= now) due.push(entry)
    else upcoming.push(entry)
  }
  writePendingDeletes(upcoming)
  for (const entry of upcoming) {
    if (!pendingHardDeletes.has(entry.id)) {
      const remaining = Math.max(50, entry.purgeAt - now)
      scheduleNoteHardDelete(entry.id, () => deleteFn(entry.id, entry.photoPath), remaining, entry.photoPath)
    }
  }
  for (const entry of due) {
    const existing = pendingHardDeletes.get(entry.id)
    if (existing) {
      clearTimeout(existing)
      pendingHardDeletes.delete(entry.id)
    }
    try {
      await deleteFn(entry.id, entry.photoPath)
    } catch {
      // Ignore transient network errors; server cleanup or next sweep will retry.
    }
  }
}

/** Clears all pending hard-delete timers and persisted queue (used by tests for clean teardown). */
export function clearAllPendingNoteHardDeletes(): void {
  for (const timer of pendingHardDeletes.values()) {
    clearTimeout(timer)
  }
  pendingHardDeletes.clear()
  writePendingDeletes([])
}
