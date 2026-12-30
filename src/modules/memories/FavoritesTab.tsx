import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightIcon } from '../../components/CuteIcons'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import {
  FAVORITE_TARGET_LABELS,
  reactionEmoji,
  upsertReaction,
  type ReactionRow,
  type ReactionTargetTable,
} from '../../lib/reactions'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'

interface ResolvedFavorite {
  reaction: ReactionRow
  title: string
  body: string
  link: string
}

function linkForTable(table: ReactionTargetTable): string {
  switch (table) {
    case 'notes':
      return PATHS.addNote
    case 'gratitude_items':
      return '/daily-notes/gratitude-jar'
    case 'question_answers':
      return PATHS.question
    case 'voice_notes':
      return PATHS.voiceNotes
    case 'timeline_events':
      return PATHS.timeline
    case 'corkboard_items':
      return PATHS.corkboard
    case 'letters':
      return PATHS.mailbox
    case 'capsules':
      return PATHS.capsules
    case 'playlist_items':
      return PATHS.playlist
    case 'quiz_answers':
      return PATHS.quiz
  }
}

export function FavoritesTab() {
  const { profile } = useAuth()
  const { show } = useToast()
  const meId = profile?.id ?? ''
  const [items, setItems] = useState<ResolvedFavorite[]>([])
  const [filter, setFilter] = useState<ReactionTargetTable | 'all'>('all')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!meId) {
      setItems([])
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('reactions')
      .select('id, created_at, updated_at, user_id, target_table, target_id, kind, reply, keep')
      .eq('user_id', meId)
      .eq('keep', true)
      .order('updated_at', { ascending: false })
      .limit(200)

    if (error || !Array.isArray(data) || data.length === 0) {
      setItems([])
      setLoading(false)
      return
    }

    const reactions = data as ReactionRow[]
    const byTable = new Map<ReactionTargetTable, string[]>()
    for (const r of reactions) {
      const list = byTable.get(r.target_table) ?? []
      list.push(r.target_id)
      byTable.set(r.target_table, list)
    }

    const textMap = new Map<string, { title: string; body: string }>()
    const fetchOne = async (
      table: ReactionTargetTable,
      cols: string,
      format: (row: Record<string, unknown>) => { title: string; body: string },
    ) => {
      const ids = byTable.get(table)
      if (!ids || ids.length === 0) return
      const res = await supabase.from(table).select(`id, ${cols}`).in('id', ids)
      if (!res.error && Array.isArray(res.data)) {
        for (const raw of res.data as unknown as Record<string, unknown>[]) {
          const id = String(raw.id ?? '')
          if (id) textMap.set(`${table}:${id}`, format(raw))
        }
      }
    }

    await Promise.all([
      fetchOne('notes', 'body, kind', (r) => ({
        title: r.kind === 'wish' ? 'Little wish' : 'Sweet note',
        body: String(r.body ?? ''),
      })),
      fetchOne('gratitude_items', 'body', (r) => ({
        title: 'Gratitude jar',
        body: String(r.body ?? ''),
      })),
      fetchOne('question_answers', 'body', (r) => ({
        title: 'Our Q&A answer',
        body: String(r.body ?? ''),
      })),
      fetchOne('voice_notes', 'caption, duration_s', (r) => ({
        title: `Voice note (${Number(r.duration_s ?? 0)}s)`,
        body: String(r.caption ?? 'Saved voice note'),
      })),
      fetchOne('timeline_events', 'title, description, emoji', (r) => ({
        title: `${r.emoji ? `${String(r.emoji)} ` : ''}${String(r.title ?? 'Milestone')}`,
        body: String(r.description ?? ''),
      })),
      fetchOne('corkboard_items', 'caption', (r) => ({
        title: 'Corkboard photo',
        body: String(r.caption ?? 'A pinned memory'),
      })),
      fetchOne('letters', 'body, open_when_label', (r) => ({
        title: r.open_when_label ? `Open when: ${String(r.open_when_label)}` : 'Love letter',
        body: String(r.body ?? '').slice(0, 180),
      })),
      fetchOne('capsules', 'title, body', (r) => ({
        title: String(r.title ?? 'Time capsule'),
        body: String(r.body ?? '').slice(0, 180),
      })),
      fetchOne('playlist_items', 'title, artist', (r) => ({
        title: String(r.title ?? 'Song'),
        body: r.artist ? `by ${String(r.artist)}` : 'Saved from our playlist',
      })),
      fetchOne('quiz_answers', 'answer, guess', (r) => ({
        title: 'Know-me quiz',
        body: String(r.answer ?? r.guess ?? 'Saved quiz answer'),
      })),
    ])

    const resolved: ResolvedFavorite[] = reactions.map((reaction) => {
      const info = FAVORITE_TARGET_LABELS[reaction.target_table]
      const matched = textMap.get(`${reaction.target_table}:${reaction.target_id}`)
      return {
        reaction,
        title: matched?.title ?? info.label,
        body: matched?.body ?? '',
        link: linkForTable(reaction.target_table),
      }
    })
    setItems(resolved)
    setLoading(false)
  }, [meId])

  useEffect(() => {
    void load()
  }, [load])

  const removeKeep = async (reaction: ReactionRow) => {
    const { error } = await upsertReaction({
      targetTable: reaction.target_table,
      targetId: reaction.target_id,
      keep: false,
    })
    if (error) {
      show({ message: error })
      return
    }
    setItems((prev) => prev.filter((item) => item.reaction.id !== reaction.id))
    show({ message: 'Removed from your favorites shelf' })
  }

  const visible = filter === 'all' ? items : items.filter((item) => item.reaction.target_table === filter)

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold">My favorites shelf</h2>
            <p className="text-xs text-ink-soft">
              Private just to you — tuck away the notes, letters, voice notes, and moments you want to re-read anytime.
            </p>
          </div>
          <span className="pill text-xs font-semibold">{items.length} kept</span>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`pill !min-h-[38px] !px-3.5 text-xs font-semibold ${filter === 'all' ? 'pill-active' : ''}`}
          >
            All ({items.length})
          </button>
          {(Object.keys(FAVORITE_TARGET_LABELS) as ReactionTargetTable[])
            .filter((t) => items.some((i) => i.reaction.target_table === t))
            .map((t) => {
              const meta = FAVORITE_TARGET_LABELS[t]
              const count = items.filter((i) => i.reaction.target_table === t).length
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={filter === t}
                  onClick={() => setFilter(t)}
                  className={`pill !min-h-[38px] !px-3.5 text-xs font-semibold ${filter === t ? 'pill-active' : ''}`}
                >
                  {meta.emoji} {meta.label} ({count})
                </button>
              )
            })}
        </div>
      </section>

      {loading ? (
        <div className="card flex items-center justify-center py-10 text-sm text-ink-soft">
          Opening your shelf…
        </div>
      ) : visible.length === 0 ? (
        <EmptyState title="Your shelf is waiting">
          Tap Keep on any sweet note, opened letter, voice note, song, or milestone to save it right here. 🔖
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {visible.map(({ reaction, title, body, link }) => {
            const meta = FAVORITE_TARGET_LABELS[reaction.target_table]
            return (
              <article key={reaction.id} className="paper-card flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-lg" aria-hidden="true">{meta.emoji}</span>
                    <div>
                      <h3 className="text-sm font-semibold text-ink">{title}</h3>
                      <p className="text-[11px] text-ink-soft">{formatShortDate(reaction.updated_at)}</p>
                    </div>
                  </div>
                  {reaction.kind && (
                    <span className="text-base" aria-label={`Reacted ${reaction.kind}`}>
                      {reactionEmoji(reaction.kind)}
                    </span>
                  )}
                </div>
                {body && <p className="line-clamp-3 text-sm leading-relaxed text-ink">{body}</p>}
                {reaction.reply && (
                  <p className="font-hand text-base text-primary">“{reaction.reply}”</p>
                )}
                <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                  <Link to={link} className="group inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    <span>Go to memory</span>
                    <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => void removeKeep(reaction)}
                    className="btn-soft min-h-[34px] px-2.5 py-1 text-xs"
                  >
                    Remove
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
