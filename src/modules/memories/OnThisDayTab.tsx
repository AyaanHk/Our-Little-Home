import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SignedImage } from '../../components/SignedImage'
import { groupOnThisDay, matchOnThisDay, type OnThisDayItem } from '../../lib/memories'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface NoteHistRow {
  id: string
  author_id: string
  created_at: string
  kind: string
  body: string
  photo_path: string | null
}

interface TimelineHistRow {
  id: string
  created_by: string | null
  title: string
  event_date: string
  emoji: string | null
  description: string | null
  photo_path: string | null
}

function ordinalDay(isoDay: string): string {
  const day = Number(isoDay.slice(8, 10))
  if (!Number.isInteger(day) || day < 1) return isoDay
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  if (day % 10 === 1) return `${day}st`
  if (day % 10 === 2) return `${day}nd`
  if (day % 10 === 3) return `${day}rd`
  return `${day}th`
}

function kindMeta(item: OnThisDayItem): { label: string; cardClass: string } {
  if (item.kind === 'timeline') {
    return { label: 'Milestone', cardClass: 'on-this-day-timeline' }
  }
  if (item.noteKind === 'wish') {
    return { label: 'Little wish', cardClass: 'on-this-day-wish' }
  }
  return { label: 'Sweet note', cardClass: 'on-this-day-sweet' }
}

export function OnThisDayTab() {
  const { profile, other } = useAuth()
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(timeZone)

  const loaded = useLoad<OnThisDayItem[]>(
    async () => {
      if (!meId) return []
      const [notesRes, timelineRes] = await Promise.all([
        supabase
          .from('notes')
          .select('id, author_id, created_at, kind, body, photo_path')
          .eq('is_draft', false)
          .is('deleted_at', null)
          .limit(400),
        supabase
          .from('timeline_events')
          .select('id, created_by, title, event_date, emoji, description, photo_path')
          .is('deleted_at', null)
          .limit(400),
      ])

      if (notesRes.error) throw notesRes.error
      if (timelineRes.error) throw timelineRes.error

      const matched: OnThisDayItem[] = []

      for (const n of (notesRes.data ?? []) as NoteHistRow[]) {
        if (!n?.created_at) continue
        const day = todayIn(timeZone, new Date(n.created_at))
        const match = matchOnThisDay(todayStr, day)
        if (!match) continue
        const noteKind: 'sweet' | 'wish' = n.kind === 'wish' ? 'wish' : 'sweet'
        matched.push({
          id: `note-${n.id}`,
          kind: 'note',
          noteKind,
          date: day,
          match,
          authorId: n.author_id,
          title: noteKind === 'wish' ? 'Little wish' : 'Sweet note',
          body: n.body,
          photoPath: n.photo_path,
          bucket: 'memories',
        })
      }

      for (const te of (timelineRes.data ?? []) as TimelineHistRow[]) {
        const match = te?.event_date ? matchOnThisDay(todayStr, te.event_date) : null
        if (!match) continue
        matched.push({
          id: `timeline-${te.id}`,
          kind: 'timeline',
          date: te.event_date,
          match,
          authorId: te.created_by,
          emoji: te.emoji || null,
          title: te.title,
          body: te.description,
          photoPath: te.photo_path,
          bucket: 'memories',
        })
      }

      return matched
    },
    `on-this-day|${meId}|${todayStr}`,
  )

  useRealtimeTables(['notes', 'timeline_events'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'Someone')
  const whoLabel = (authorId?: string | null) => {
    if (!authorId) return null
    return authorId === meId ? 'You' : otherName
  }

  const groups = groupOnThisDay(loaded.data ?? [])
  const ordinal = ordinalDay(todayStr)

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-col gap-1">
        <h2 className="font-heading text-xl font-semibold text-ink">On This Day</h2>
        <p className="text-sm text-ink-soft">
          Sweet little echoes from every {ordinal} across months and years gone by.
        </p>
      </div>

      {groups.length === 0 && !loaded.loading && (
        <EmptyState title="Quiet skies for today's date">
          Biscuit checked every past {ordinal}, and nothing is tucked away for this day of the month yet. Every note and milestone you add today will bloom back here later.
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.label} aria-label={group.label} className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <h3 className="on-this-day-group-pill shrink-0 rounded-full px-3.5 py-1 font-heading text-sm font-semibold text-primary">
              ✦ {group.label}
            </h3>
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
          </div>

          <div className="grid items-start gap-4 sm:grid-cols-2">
            {group.items.map((item) => {
              const who = whoLabel(item.authorId)
              const meta = kindMeta(item)
              const bodyText = item.body ?? ''
              const hasLongBody = bodyText.length > 200 || bodyText.split('\n').length > 4
              const needsExpand = Boolean(hasLongBody || item.photoPath)
              const expanded = Boolean(expandedIds[item.id])
              const isCollapsed = needsExpand && !expanded
              const handleBodyClick = () => {
                if (!isCollapsed) return
                if (typeof window !== 'undefined' && window.getSelection()?.toString()) return
                toggleExpanded(item.id)
              }
              return (
                <article
                  key={item.id}
                  className={`on-this-day-memory-card ${meta.cardClass} card flex flex-col gap-3`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-bg px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                      <span aria-hidden="true" className="text-primary">
                        ✦
                      </span>
                      {meta.label}
                    </span>
                    {item.kind === 'timeline' && item.emoji && (
                      <span aria-hidden="true" className="text-base leading-none opacity-80">
                        {item.emoji}
                      </span>
                    )}
                  </div>

                  {item.kind === 'timeline' ? (
                    <div className="flex flex-col gap-1.5">
                      <h4 className="font-heading text-lg font-semibold leading-snug text-ink">
                        {item.title || 'Milestone'}
                      </h4>
                      {item.body && (
                        <p
                          className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-soft${isCollapsed ? ' note-body-clamped cursor-pointer' : ''}`}
                          onClick={handleBodyClick}
                        >
                          {item.body}
                        </p>
                      )}
                    </div>
                  ) : (
                    item.body && (
                      <p
                        className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-xl leading-relaxed text-ink${isCollapsed ? ' note-body-clamped cursor-pointer' : ''}`}
                        onClick={handleBodyClick}
                      >
                        {item.body}
                      </p>
                    )
                  )}

                  {item.photoPath && item.bucket && !isCollapsed && (
                    <SignedImage
                      bucket={item.bucket}
                      path={item.photoPath}
                      alt={item.title || 'Memory photo'}
                      fit="contain"
                      expandable
                      downloadName={`memory-${item.date}.webp`}
                    />
                  )}

                  {needsExpand && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {isCollapsed && item.photoPath && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-bg px-2.5 py-0.5 text-xs font-semibold text-ink-soft"
                          aria-label="Photo attached"
                        >
                          <span aria-hidden="true">📎</span>
                          <span>Photo attached</span>
                        </span>
                      )}
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => toggleExpanded(item.id)}
                        className="ml-auto inline-flex min-h-[36px] items-center gap-1 rounded-full px-2 text-xs font-semibold text-ink-soft transition-colors hover:text-primary"
                      >
                        {expanded ? 'Show less ▴' : 'Tap to expand ▾'}
                      </button>
                    </div>
                  )}

                  <footer className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2.5 text-xs text-ink-soft">
                    <span>{who ?? 'Together'}</span>
                    <time dateTime={item.date}>
                      {formatShortDate(item.date)} {item.date.slice(0, 4)}
                    </time>
                  </footer>
                </article>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
