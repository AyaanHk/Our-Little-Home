import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { ChevronDownIcon } from '../../components/CuteIcons'
import { Sheet } from '../../components/Sheet'
import { markModuleSeen } from '../../lib/cornerData'
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import {
  NO_FILTERS,
  NOTES_PAGE_SIZE,
  STATUS_LABEL,
  TAG_LABEL,
  activeFilterCount,
  filterNotes,
  mergePaginatedById,
  notePreview,
  sortNotes,
  type Note,
  type NoteFilters,
  type SortDir,
  type SortKey,
} from '../../lib/notes'
import { preferredName } from '../../lib/names'
import { sweepExpiredSoftDeletedNotes } from '../../lib/noteCleanup'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { NoteCard } from './NoteCard'
import { NoteComposer } from './NoteComposer'

interface NotesPage {
  items: Note[]
  hasMore: boolean
}

const TABLE_COLUMNS: [SortKey, string, string][] = [
  ['date', 'Date', 'md:w-[5.25rem]'],
  ['author', 'Who', 'md:w-[5rem]'],
  ['kind', 'Type', 'md:w-[5.75rem]'],
  ['tag', 'Tag', 'md:w-[5.75rem]'],
  ['status', 'Status', 'md:w-[6.75rem]'],
]

export function NotesTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const [composing, setComposing] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const composerWrapRef = useRef<HTMLDivElement>(null)
  const fetchSeqRef = useRef(0)
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const [filters, setFilters] = useState<NoteFilters>(NO_FILTERS)
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [olderNotes, setOlderNotes] = useState<Note[]>([])
  const latestNotesRef = useRef<NotesPage>({ items: [], hasMore: false })
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null)
  const [activeImage, setActiveImage] = useState<{ path: string; width: number; height: number } | null>(null)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [reactionsTick, setReactionsTick] = useState(0)

  const meId = profile?.id ?? ''
  const olderIdsRef = useRef<string[]>([])
  olderIdsRef.current = olderNotes.map((n) => n.id)
  const loadingAllForFilterRef = useRef(false)
  const filterCountForEffect = activeFilterCount(filters)

  useEffect(() => {
    if (!meId) return
    void markModuleSeen(meId, 'daily_notes').then(() => refresh())
  }, [meId, refresh])

  useEffect(() => {
    setOlderNotes([])
    setHasMoreOlder(null)
    setActiveNoteId(null)
  }, [meId])

  // Background polling only refreshes the latest page so large histories are never re-downloaded every 30s.
  const loaded = useLoad<NotesPage>(
    async () => {
      const seq = ++fetchSeqRef.current
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(NOTES_PAGE_SIZE + 1)
      if (error) throw error
      if (seq !== fetchSeqRef.current) {
        return latestNotesRef.current
      }
      const rows = (data ?? []) as Note[]
      const page: NotesPage = {
        items: rows.slice(0, NOTES_PAGE_SIZE),
        hasMore: rows.length > NOTES_PAGE_SIZE,
      }
      latestNotesRef.current = page
      return page
    },
    `notes|${meId}`,
    30_000,
  )

  useEffect(() => {
    if (!meId) return
    void sweepExpiredSoftDeletedNotes(meId)
    const onSweep = () => {
      if (document.visibilityState === 'visible') {
        void sweepExpiredSoftDeletedNotes(meId)
      }
    }
    document.addEventListener('visibilitychange', onSweep)
    window.addEventListener('focus', onSweep)
    return () => {
      document.removeEventListener('visibilitychange', onSweep)
      window.removeEventListener('focus', onSweep)
    }
  }, [meId])

  useRealtimeTables(['notes', 'reactions'], () => {
    void loaded.reload()
    setReactionsTick((t) => t + 1)
    if (olderIdsRef.current.length > 0) {
      void (async () => {
        const { data, error } = await supabase
          .from('notes')
          .select('*')
          .in('id', olderIdsRef.current)
          .is('deleted_at', null)
        if (!error && data) {
          setOlderNotes(data as Note[])
        }
      })()
    }
  })

  const allNotes = mergePaginatedById(loaded.data?.items ?? [], olderNotes)
  const nonDraftIdsKey = allNotes
    .filter((n) => !n.is_draft)
    .map((n) => n.id)
    .join(',')

  useEffect(() => {
    const ids = nonDraftIdsKey ? nonDraftIdsKey.split(',') : []
    if (ids.length === 0 || !meId) return
    let alive = true
    void fetchReactionsForTargets('notes', ids).then((map) => {
      if (alive) setReactionsMap(map)
    })
    return () => {
      alive = false
    }
  }, [nonDraftIdsKey, meId, reactionsTick])

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
  }
  const activeNote = activeNoteId ? (allNotes.find((n) => n.id === activeNoteId) ?? null) : null
  const activePhotoPath = activeNote?.photo_path ?? null
  const activeImageDims =
    activePhotoPath && activeImage?.path === activePhotoPath
      ? { width: activeImage.width, height: activeImage.height }
      : null

  useEffect(() => {
    if (!composing) return
    return scrollPanelIntoView(composerWrapRef.current)
  }, [composing])

  useEffect(() => {
    if (activeNoteId && loaded.data && !activeNote) {
      setActiveNoteId(null)
    }
  }, [activeNoteId, loaded.data, activeNote])

  const hasMoreForEffect = hasMoreOlder ?? loaded.data?.hasMore ?? false
  // S4: When searching/filtering, automatically fetch remaining pages so filters span the entire history.
  useEffect(() => {
    if (filterCountForEffect === 0 || !hasMoreForEffect || loadingAllForFilterRef.current || !loaded.data) return
    loadingAllForFilterRef.current = true
    let alive = true
    void (async () => {
      try {
        let offset = (loaded.data?.items.length ?? 0) + olderNotes.length
        const fetched: Note[] = []
        const batchSize = 100
        while (alive) {
          const { data, error } = await supabase
            .from('notes')
            .select('*')
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + batchSize)
          if (error || !alive) break
          const rows = (data ?? []) as Note[]
          fetched.push(...rows.slice(0, batchSize))
          if (rows.length <= batchSize) {
            if (alive) setHasMoreOlder(false)
            break
          }
          offset += batchSize
        }
        if (alive && fetched.length > 0) {
          setOlderNotes((cur) => mergePaginatedById(cur, fetched))
        }
      } finally {
        loadingAllForFilterRef.current = false
      }
    })()
    return () => {
      alive = false
    }
  }, [filterCountForEffect, hasMoreForEffect, loaded.data, olderNotes.length])

  if (!profile) return null

  const names: Record<string, string> = {
    [profile.id]: 'You',
    ...(other ? { [other.id]: preferredName(other) } : {}),
  }

  const hasMore = hasMoreOlder ?? loaded.data?.hasMore ?? false
  const filteredByFacet = filterNotes(allNotes, filters, profile.id, profile.timezone)
  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filtered = normalizedQuery
    ? filteredByFacet.filter((n) => n.body.toLowerCase().includes(normalizedQuery))
    : filteredByFacet
  const shown = sortNotes(filtered, sortKey, sortDir, names)
  const filterCount = activeFilterCount(filters)

  function handleChanged(restoredId?: string) {
    void loaded.reload()
    void refresh()
    const ids = new Set(olderIdsRef.current)
    if (restoredId) ids.add(restoredId)
    if (ids.size > 0) {
      void (async () => {
        const { data, error } = await supabase.from('notes').select('*').in('id', [...ids]).is('deleted_at', null)
        if (!error && data) {
          setOlderNotes(data as Note[])
        }
      })()
    }
  }

  async function loadMore() {
    if (loadingMore || allNotes.length === 0) return
    const oldest = allNotes[allNotes.length - 1]?.created_at
    if (!oldest) return
    setLoadingMore(true)
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .is('deleted_at', null)
      .lt('created_at', oldest)
      .order('created_at', { ascending: false })
      .limit(NOTES_PAGE_SIZE + 1)
    setLoadingMore(false)
    if (error) {
      show({ message: "We couldn't load older notes just now. Please try again." })
      return
    }
    const rows = (data ?? []) as Note[]
    const page = rows.slice(0, NOTES_PAGE_SIZE)
    setOlderNotes((cur) => mergePaginatedById(cur, page))
    setHasMoreOlder(rows.length > NOTES_PAGE_SIZE)
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'date' ? 'desc' : 'asc')
    }
  }

  function sortAttr(key: SortKey): 'ascending' | 'descending' | 'none' {
    if (sortKey !== key) return 'none'
    return sortDir === 'asc' ? 'ascending' : 'descending'
  }

  function renderSortArrow(key: SortKey) {
    if (sortKey !== key) return null
    return (
      <ChevronDownIcon
        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${sortDir === 'asc' ? 'rotate-180' : ''}`}
      />
    )
  }

  function handleRowClick(e: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
    setActiveNoteId(id)
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, id: string) {
    if (e.target !== e.currentTarget && (e.target as HTMLElement).closest('button, a, input, select, textarea')) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setActiveNoteId(id)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <button
          type="button"
          className="btn-note-add w-full sm:w-auto"
          aria-expanded={composing}
          onClick={() => setComposing((v) => !v)}
        >
          {composing ? 'Close composer' : '+ Add note or wish ✍️'}
        </button>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notes…"
            aria-label="Search notes"
            className="field min-h-[44px] min-w-0 flex-1 sm:w-44 text-sm"
          />
          <div
            className="notes-view-toggle grid shrink-0 grid-cols-2 items-center gap-1 rounded-full p-1 sm:inline-flex sm:flex-none"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              aria-pressed={view === 'cards'}
              onClick={() => setView('cards')}
              className={`notes-view-btn min-h-[44px] rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all sm:min-w-[84px] ${
                view === 'cards' ? 'notes-view-btn-active' : ''
              }`}
            >
              Cards
            </button>
            <button
              type="button"
              aria-pressed={view === 'table'}
              onClick={() => setView('table')}
              className={`notes-view-btn min-h-[44px] rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all sm:min-w-[84px] ${
                view === 'table' ? 'notes-view-btn-active' : ''
              }`}
            >
              Table
            </button>
          </div>
          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
            className={`filter-chip shrink-0 ${filtersOpen || filterCount > 0 ? 'filter-chip-active' : ''}`}
          >
            Filters{filterCount > 0 ? ` (${filterCount})` : ''}
          </button>
        </div>
      </div>

      {composing && (
        <div ref={composerWrapRef} className="scroll-panel">
          <NoteComposer
            onDone={() => {
              setComposing(false)
              handleChanged()
            }}
            onCancel={() => setComposing(false)}
          />
        </div>
      )}

      {filtersOpen && (
      <div className="card scroll-panel">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Who
            <select
              className="field select-cozy"
              value={filters.author}
              onChange={(e) => setFilters((f) => ({ ...f, author: e.target.value as NoteFilters['author'] }))}
            >
              <option value="all">Both of us</option>
              <option value="me">You</option>
              {other && <option value="them">{preferredName(other)}</option>}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Type
            <select
              className="field select-cozy"
              value={filters.kind}
              onChange={(e) => setFilters((f) => ({ ...f, kind: e.target.value as NoteFilters['kind'] }))}
            >
              <option value="all">All types</option>
              <option value="sweet">Sweet things</option>
              <option value="wish">Little wishes</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Tag
            <select
              className="field select-cozy"
              value={filters.tag}
              onChange={(e) => setFilters((f) => ({ ...f, tag: e.target.value as NoteFilters['tag'] }))}
            >
              <option value="all">Any size</option>
              <option value="tiny">{TAG_LABEL.tiny}</option>
              <option value="medium">{TAG_LABEL.medium}</option>
              <option value="lets_talk">{TAG_LABEL.lets_talk}</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Status
            <select
              className="field select-cozy"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as NoteFilters['status'] }))}
            >
              <option value="all">Any status</option>
              <option value="open">{STATUS_LABEL.open}</option>
              <option value="talked_about">{STATUS_LABEL.talked_about}</option>
              <option value="resolved">{STATUS_LABEL.resolved}</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            From
            <input
              type="date"
              className="field cozy-date-field"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            To
            <input
              type="date"
              className="field cozy-date-field"
              value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            />
          </label>
        </div>

        {filterCount > 0 && (
          <button type="button" className="btn-soft mt-3 text-sm" onClick={() => setFilters(NO_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>
      )}

      {loaded.failed && !loaded.data ? (
        <LoadError onRetry={() => void loaded.reload()} />
      ) : loaded.loading && !loaded.data ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          <div className="h-32 animate-pulse rounded-card bg-card" />
          <div className="h-32 animate-pulse rounded-card bg-card" />
        </div>
      ) : (
        <>
          {loaded.failed && <LoadError compact onRetry={() => void loaded.reload()} />}
          {allNotes.length === 0 ? (
            <EmptyState title="No notes yet">Share something sweet you noticed or a gentle little wish.</EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState title="No notes match those filters">Try loosening or clearing your filters.</EmptyState>
          ) : view === 'cards' ? (
            <div className="flex flex-col gap-4">
              {shown.map((n) => (
                <NoteCard
                  key={n.id}
                  note={n}
                  onChanged={handleChanged}
                  onOpenFull={() => setActiveNoteId(n.id)}
                  reactions={reactionsMap.get(n.id) ?? []}
                  onReactionChange={handleReactionChange}
                />
              ))}
            </div>
          ) : (
            <div className="card overflow-hidden">
              {/* Mobile sort controls: visible below 768px where stacked table hides thead */}
              <div className="mb-3 flex items-end gap-2 md:hidden">
                <label className="flex flex-1 flex-col gap-1 text-sm font-semibold">
                  Sort by
                  <select
                    className="field select-cozy"
                    value={sortKey}
                    onChange={(e) => {
                      const nextKey = e.target.value as SortKey
                      setSortKey(nextKey)
                      setSortDir(nextKey === 'date' ? 'desc' : 'asc')
                    }}
                  >
                    <option value="date">Date</option>
                    <option value="author">Who</option>
                    <option value="kind">Type</option>
                    <option value="tag">Tag</option>
                    <option value="status">Status</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="btn-soft min-h-[48px] shrink-0 text-sm"
                  aria-label={`Sort direction: ${sortDir === 'asc' ? 'ascending' : 'descending'}. Tap to flip.`}
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                >
                  <ChevronDownIcon
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${sortDir === 'asc' ? 'rotate-180' : ''}`}
                  />
                  <span>
                    {sortKey === 'date'
                      ? sortDir === 'desc'
                        ? 'Newest'
                        : 'Oldest'
                      : sortDir === 'asc'
                        ? 'Asc'
                        : 'Desc'}
                  </span>
                </button>
              </div>
              <table className="stack-table w-full border-collapse text-left text-sm md:table-fixed">
                <thead>
                  <tr className="border-b-2 border-line">
                    {TABLE_COLUMNS.map(([key, label, widthClass]) => (
                      <th
                        key={key}
                        scope="col"
                        aria-sort={sortAttr(key)}
                        className={`pb-2 pr-3 font-heading font-semibold ${widthClass}`}
                      >
                        <button
                          type="button"
                          className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap hover:underline"
                          onClick={() => toggleSort(key)}
                        >
                          {label}
                          {renderSortArrow(key)}
                        </button>
                      </th>
                    ))}
                    <th scope="col" className="pb-2 font-heading font-semibold md:w-auto">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((n) => {
                    const authorLabel = names[n.author_id] ?? 'Someone'
                    const dateLabel = whenLabel(n.created_at, profile.timezone)
                    const statusText =
                      n.kind === 'wish'
                        ? n.is_draft
                          ? '(draft)'
                          : n.status
                            ? STATUS_LABEL[n.status]
                            : '–'
                        : '–'
                    return (
                      <tr
                        key={n.id}
                        tabIndex={0}
                        role="button"
                        aria-label={`Open ${n.kind === 'sweet' ? 'sweet note' : 'little wish'} from ${authorLabel}, ${dateLabel}`}
                        onClick={(e) => handleRowClick(e, n.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, n.id)}
                        className="cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-card2 focus-visible:bg-card2"
                      >
                        <td data-label="Date" className="py-3 pr-3 align-middle whitespace-nowrap">
                          {dateLabel}
                        </td>
                        <td data-label="Who" className="truncate py-3 pr-3 align-middle whitespace-nowrap">
                          {authorLabel}
                        </td>
                        <td data-label="Type" className="py-3 pr-3 align-middle whitespace-nowrap">
                          {n.kind === 'sweet' ? '💗 sweet' : '🌱 wish'}
                        </td>
                        <td data-label="Tag" className="py-3 pr-3 align-middle whitespace-nowrap">
                          {n.tag ? TAG_LABEL[n.tag] : '–'}
                        </td>
                        <td data-label="Status" className="py-3 pr-3 align-middle whitespace-nowrap">
                          {statusText}
                        </td>
                        <td data-label="Note" className="note-preview-cell py-3 align-middle">
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="block min-w-0 flex-1 truncate">{notePreview(n.body)}</span>
                            {n.photo_path && (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-bg px-2 py-0.5 text-xs font-semibold text-ink-soft"
                                aria-label="Has photo attachment"
                                title="Photo attached"
                              >
                                <span aria-hidden="true">📎</span>
                                <span>Photo</span>
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {hasMore && (
            <button
              type="button"
              className="btn-soft self-center text-sm"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? 'Loading older notes…' : 'Load more'}
            </button>
          )}
        </>
      )}

      <Sheet
        open={Boolean(activeNote)}
        onClose={() => setActiveNoteId(null)}
        title={activeNote?.kind === 'wish' ? 'Little wish' : 'Sweet thing'}
        size={activePhotoPath ? 'media' : 'default'}
        placement="center"
        mediaDimensions={activeImageDims}
      >
        {activeNote && (
          <NoteCard
            note={activeNote}
            onChanged={handleChanged}
            onDeleted={() => setActiveNoteId(null)}
            imageFit={activePhotoPath ? 'natural' : undefined}
            onImageLoad={
              activePhotoPath
                ? (dims) => setActiveImage({ path: activePhotoPath, width: dims.width, height: dims.height })
                : undefined
            }
            reactions={reactionsMap.get(activeNote.id) ?? []}
            onReactionChange={handleReactionChange}
          />
        )}
      </Sheet>
    </div>
  )
}
