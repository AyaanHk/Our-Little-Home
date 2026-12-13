import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import {
  NO_FILTERS,
  STATUS_LABEL,
  TAG_LABEL,
  activeFilterCount,
  filterNotes,
  sortNotes,
  type Note,
  type NoteFilters,
  type SortDir,
  type SortKey,
} from '../../lib/notes'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { NoteCard, whenLabel } from './NoteCard'
import { NoteComposer } from './NoteComposer'

export function NotesTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()

  const [composing, setComposing] = useState(false)
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const [filters, setFilters] = useState<NoteFilters>(NO_FILTERS)
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const loaded = useLoad<Note[]>(
    async () => {
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(300)
      if (error) throw error
      return (data ?? []) as Note[]
    },
    `notes|${profile?.id ?? ''}`,
    30_000,
  )

  if (!profile) return null

  const names: Record<string, string> = {
    [profile.id]: 'You',
    ...(other ? { [other.id]: other.display_name } : {}),
  }

  const allNotes = loaded.data ?? []
  const filtered = filterNotes(allNotes, filters, profile.id, profile.timezone)
  const shown = sortNotes(filtered, sortKey, sortDir, names)
  const filterCount = activeFilterCount(filters)

  function handleChanged() {
    void loaded.reload()
    void refresh()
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

  function sortArrow(key: SortKey): string {
    if (sortKey !== key) return ''
    return sortDir === 'asc' ? ' ▲' : ' ▼'
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className="btn-primary"
          aria-expanded={composing}
          onClick={() => setComposing((v) => !v)}
        >
          {composing ? 'Close composer' : 'Something sweet I noticed, or a tiny wish 🎀'}
        </button>

        <div className="flex gap-2" role="group" aria-label="View mode">
          <button
            type="button"
            aria-pressed={view === 'cards'}
            onClick={() => setView('cards')}
            className={`min-h-[44px] rounded-full border-2 px-4 py-2 text-sm font-semibold ${
              view === 'cards' ? 'border-primary bg-primary text-on-primary shadow-soft' : 'border-line bg-bg text-ink'
            }`}
          >
            Cards
          </button>
          <button
            type="button"
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
            className={`min-h-[44px] rounded-full border-2 px-4 py-2 text-sm font-semibold ${
              view === 'table' ? 'border-primary bg-primary text-on-primary shadow-soft' : 'border-line bg-bg text-ink'
            }`}
          >
            Table
          </button>
        </div>
      </div>

      {composing && (
        <NoteComposer
          onDone={() => {
            setComposing(false)
            handleChanged()
          }}
          onCancel={() => setComposing(false)}
        />
      )}

      <details className="card">
        <summary className="flex min-h-[44px] cursor-pointer items-center justify-between font-heading text-base font-semibold">
          <span>Filters {filterCount > 0 ? `(${filterCount})` : ''}</span>
          <span className="text-xs text-ink-soft">Tap to filter</span>
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Who
            <select
              className="field"
              value={filters.author}
              onChange={(e) => setFilters((f) => ({ ...f, author: e.target.value as NoteFilters['author'] }))}
            >
              <option value="all">Both of us</option>
              <option value="me">You</option>
              {other && <option value="them">{other.display_name}</option>}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Type
            <select
              className="field"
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
              className="field"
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
              className="field"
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
              className="field"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            To
            <input
              type="date"
              className="field"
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
      </details>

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
                <NoteCard key={n.id} note={n} onChanged={handleChanged} />
              ))}
            </div>
          ) : (
            <div className="card overflow-x-auto">
              {/* Mobile sort controls: visible below 768px where stacked table hides thead */}
              <div className="mb-3 flex items-end gap-2 md:hidden">
                <label className="flex flex-1 flex-col gap-1 text-sm font-semibold">
                  Sort by
                  <select
                    className="field"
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
                  {sortKey === 'date'
                    ? sortDir === 'desc'
                      ? '↓ Newest'
                      : '↑ Oldest'
                    : sortDir === 'asc'
                      ? '↑ Asc'
                      : '↓ Desc'}
                </button>
              </div>
              <table className="stack-table w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-line">
                    {(
                      [
                        ['date', 'Date'],
                        ['author', 'Who'],
                        ['kind', 'Type'],
                        ['tag', 'Tag'],
                        ['status', 'Status'],
                      ] as [SortKey, string][]
                    ).map(([key, label]) => (
                      <th key={key} scope="col" aria-sort={sortAttr(key)} className="pb-2 pr-3 font-heading font-semibold">
                        <button
                          type="button"
                          className="inline-flex min-h-[44px] items-center gap-1 hover:underline"
                          onClick={() => toggleSort(key)}
                        >
                          {label}
                          {sortArrow(key)}
                        </button>
                      </th>
                    ))}
                    <th scope="col" className="pb-2 font-heading font-semibold">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((n) => {
                    const statusText =
                      n.kind === 'wish'
                        ? n.is_draft
                          ? '(draft)'
                          : n.status
                            ? STATUS_LABEL[n.status]
                            : '–'
                        : '–'
                    return (
                      <tr key={n.id} className="border-b border-line last:border-b-0">
                        <td data-label="Date" className="py-3 pr-3 align-top whitespace-nowrap">
                          {whenLabel(n.created_at, profile.timezone)}
                        </td>
                        <td data-label="Who" className="py-3 pr-3 align-top whitespace-nowrap">
                          {names[n.author_id] ?? 'Someone'}
                        </td>
                        <td data-label="Type" className="py-3 pr-3 align-top whitespace-nowrap">
                          {n.kind === 'sweet' ? '💗 sweet' : '🌱 wish'}
                        </td>
                        <td data-label="Tag" className="py-3 pr-3 align-top whitespace-nowrap">
                          {n.tag ? TAG_LABEL[n.tag] : '–'}
                        </td>
                        <td data-label="Status" className="py-3 pr-3 align-top whitespace-nowrap">
                          {statusText}
                        </td>
                        <td data-label="Note" className="py-3 align-top break-words">
                          {n.body}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
