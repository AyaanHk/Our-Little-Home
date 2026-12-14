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
export const NOTE_PURGE_DELAY_MS = 24 * 60 * 60 * 1000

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

const DAY_MS = 86_400_000

/** Picks a memory from the jar: prefers items older than 24 h (else any), avoids repeating `excludeId` when possible. */
export function pickMemory(
  items: JarItem[],
  now: Date = new Date(),
  rng: () => number = Math.random,
  excludeId?: string,
): JarItem | null {
  if (items.length === 0) return null
  const cutoff = now.getTime() - DAY_MS
  const older = items.filter((i) => Date.parse(i.created_at) < cutoff)
  const pool = older.length > 0 ? older : items
  const candidates = excludeId && pool.length > 1 ? pool.filter((i) => i.id !== excludeId) : pool
  const idx = Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))
  return candidates[idx] ?? null
}
