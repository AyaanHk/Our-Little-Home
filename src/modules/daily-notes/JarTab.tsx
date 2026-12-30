import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { ReactionBar } from '../../components/ReactionBar'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import {
  JAR_PAGE_SIZE,
  jarItems,
  jarLevel,
  mergePaginatedById,
  pickMemory,
  type GratitudeKind,
  type GratitudeRow,
  type JarItem,
  type Note,
} from '../../lib/notes'
import { enqueueOfflineAction, isLikelyOfflineError } from '../../lib/offlineQueue'
import { rand } from '../../lib/rand'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

const JAR_COLORS = ['#FFF1B8', '#FFD6E0', '#FFD9C0', '#D4F1E4', '#CFE8FF', '#E4D9FF']

const JAR_BADGE: Record<JarItem['kind'], string> = {
  sweet: '💗 sweet thing',
  thanks: '✨ thank you',
  love: '💞 love note',
}

const FORM_COPY: Record<
  GratitudeKind,
  { heading: string; label: string; placeholder: string; button: string; toast: string }
> = {
  gratitude: {
    heading: 'Tuck in a tiny thank-you',
    label: 'Thank you for/cuz…',
    placeholder: 'Listening to me ramble today…',
    button: 'Drop into the jar ✨',
    toast: 'Dropped into the jar ✨',
  },
  love: {
    heading: 'Tuck in a tiny love note',
    label: 'I love you cuz/for…',
    placeholder: 'Being my safe space today…',
    button: 'Drop into the jar 💗',
    toast: 'Dropped into the jar 💗',
  },
}

interface JarPage {
  items: JarItem[]
  totalCount: number
  notesCount: number
  thanksCount: number
  notesLoaded: number
  thanksLoaded: number
  hasMoreNotes: boolean
  hasMoreThanks: boolean
  hasMore: boolean
}

function hashId(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

export function isLongJarNote(body: string): boolean {
  return body.trim().length > 120 || body.split('\n').length > 3
}

function JarEntryForm({
  kind,
  meId,
  senderName,
  onAdded,
}: {
  kind: GratitudeKind
  meId: string
  senderName: string
  onAdded: () => Promise<void>
}) {
  const { show } = useToast()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const copy = FORM_COPY[kind]

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = body.trim()
    if (!trimmed || busy) return
    const clientId = makeUuid()
    const writtenAt = new Date().toISOString()
    const queueJar = () => {
      enqueueOfflineAction(
        meId,
        { kind: 'gratitude', body: trimmed, gratitudeKind: kind },
        { clientId, createdAt: writtenAt },
      )
      setBody('')
      show({ message: "Saved offline — will drop into the jar when you're back ✨" })
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueJar()
      return
    }
    setBusy(true)
    const { error } = await supabase.from('gratitude_items').insert({ id: clientId, body: trimmed, kind })
    setBusy(false)
    if (error) {
      if (isLikelyOfflineError(error)) {
        queueJar()
        return
      }
      show({ message: SAVE_PROBLEM })
      return
    }
    setBody('')
    show({ message: copy.toast })
    void sendPushNotice({
      type: 'gratitude',
      title: `${senderName} dropped a note into the Gratitude Jar ✨`,
      body: 'Open Daily Notes to shake the jar.',
      url: '/daily-notes/gratitude-jar',
    })
    await onAdded()
  }

  return (
    <form onSubmit={onSubmit} className="card flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{copy.heading}</h2>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        {copy.label}
        <input
          type="text"
          className="field"
          maxLength={280}
          placeholder={copy.placeholder}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <button type="submit" className="btn-primary self-start" disabled={!body.trim() || busy}>
        {copy.button}
      </button>
    </form>
  )
}

export function JarTab() {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const [picked, setPicked] = useState<JarItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [textOverflowing, setTextOverflowing] = useState(false)
  const [olderItems, setOlderItems] = useState<JarItem[]>([])
  const [notesOffset, setNotesOffset] = useState<number | null>(null)
  const [thanksOffset, setThanksOffset] = useState<number | null>(null)
  const [hasMoreNotesOlder, setHasMoreNotesOlder] = useState<boolean | null>(null)
  const [hasMoreThanksOlder, setHasMoreThanksOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const slipTextRef = useRef<HTMLParagraphElement>(null)
  const slipWrapRef = useRef<HTMLDivElement>(null)
  const seenIdsRef = useRef<string[]>([])

  useEffect(() => {
    if (!picked) return
    return scrollPanelIntoView(slipWrapRef.current)
  }, [picked])

  const meId = profile?.id ?? ''

  useEffect(() => {
    setOlderItems([])
    setNotesOffset(null)
    setThanksOffset(null)
    setHasMoreNotesOlder(null)
    setHasMoreThanksOlder(null)
    setDetailOpen(false)
    seenIdsRef.current = []
  }, [meId])

  useEffect(() => {
    const el = slipTextRef.current
    if (!picked || !el) {
      setTextOverflowing(false)
      return
    }
    setTextOverflowing(el.scrollHeight > el.clientHeight + 1)
  }, [picked])

  // Background polling only refreshes the latest page while exact counts keep the jar level accurate.
  const loaded = useLoad<JarPage>(
    async () => {
      const [notesRes, thanksRes] = await Promise.all([
        supabase
          .from('notes')
          .select('id, created_at, author_id, body, kind, deleted_at', { count: 'exact' })
          .eq('kind', 'sweet')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, JAR_PAGE_SIZE),
        supabase
          .from('gratitude_items')
          .select('id, created_at, author_id, body, kind, source_note_id', { count: 'exact' })
          .is('source_note_id', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, JAR_PAGE_SIZE),
      ])
      if (notesRes.error) throw notesRes.error
      if (thanksRes.error) throw thanksRes.error

      const notesRaw = (notesRes.data ?? []) as Note[]
      const thanksRaw = (thanksRes.data ?? []) as GratitudeRow[]
      const notesPage = notesRaw.slice(0, JAR_PAGE_SIZE)
      const thanksPage = thanksRaw.slice(0, JAR_PAGE_SIZE)
      const combined = jarItems(notesPage, thanksPage)
      const notesCount = notesRes.count ?? notesPage.length
      const thanksCount = thanksRes.count ?? thanksPage.length
      const totalCount = notesCount + thanksCount
      const hasMoreNotes = notesRaw.length > JAR_PAGE_SIZE
      const hasMoreThanks = thanksRaw.length > JAR_PAGE_SIZE

      return {
        items: combined,
        totalCount,
        notesCount,
        thanksCount,
        notesLoaded: notesPage.length,
        thanksLoaded: thanksPage.length,
        hasMoreNotes,
        hasMoreThanks,
        hasMore: hasMoreNotes || hasMoreThanks,
      }
    },
    `jar|${meId}`,
    30_000,
  )

  useRealtimeTables(['gratitude_items', 'notes'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return <div aria-hidden="true" className="h-72 animate-pulse rounded-card bg-card" />
  }

  const items = mergePaginatedById(loaded.data?.items ?? [], olderItems)
  const totalCount = Math.max(loaded.data?.totalCount ?? 0, items.length)
  const hasMoreNotes = hasMoreNotesOlder ?? Boolean(loaded.data?.hasMoreNotes)
  const hasMoreThanks = hasMoreThanksOlder ?? Boolean(loaded.data?.hasMoreThanks)
  const hasMore = hasMoreNotes || hasMoreThanks || items.length < totalCount
  const level = jarLevel(totalCount)
  const visible = items.slice(0, 60)

  function pullMemory() {
    const validIds = new Set(items.map((i) => i.id))
    const seen = seenIdsRef.current.filter((id) => validIds.has(id))
    const exclude = seen.length >= items.length && picked ? [picked.id] : seen
    const next = pickMemory(items, new Date(), Math.random, exclude)
    if (next) {
      seenIdsRef.current = seen.length >= items.length ? [next.id] : [...seen, next.id]
    }
    setDetailOpen(false)
    setPicked(next)
  }

  async function loadMore() {
    if (loadingMore || !loaded.data) return
    const curNotesOffset = notesOffset ?? loaded.data.notesLoaded
    const curThanksOffset = thanksOffset ?? loaded.data.thanksLoaded
    const needNotes = hasMoreNotesOlder ?? loaded.data.hasMoreNotes
    const needThanks = hasMoreThanksOlder ?? loaded.data.hasMoreThanks
    if (!needNotes && !needThanks) return
    setLoadingMore(true)
    const [notesRes, thanksRes] = await Promise.all([
      needNotes
        ? supabase
            .from('notes')
            .select('id, created_at, author_id, body, kind, deleted_at')
            .eq('kind', 'sweet')
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(curNotesOffset, curNotesOffset + JAR_PAGE_SIZE)
        : Promise.resolve({ data: [] as Note[], error: null }),
      needThanks
        ? supabase
            .from('gratitude_items')
            .select('id, created_at, author_id, body, kind, source_note_id')
            .is('source_note_id', null)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(curThanksOffset, curThanksOffset + JAR_PAGE_SIZE)
        : Promise.resolve({ data: [] as GratitudeRow[], error: null }),
    ])
    setLoadingMore(false)
    if (notesRes.error || thanksRes.error) {
      show({ message: "We couldn't load older treasures just now. Please try again." })
      return
    }
    const notesRaw = (notesRes.data ?? []) as Note[]
    const thanksRaw = (thanksRes.data ?? []) as GratitudeRow[]
    const notesPage = notesRaw.slice(0, JAR_PAGE_SIZE)
    const thanksPage = thanksRaw.slice(0, JAR_PAGE_SIZE)
    const nextBatch = jarItems(notesPage, thanksPage)
    setOlderItems((cur) => mergePaginatedById(cur, nextBatch))
    setNotesOffset(curNotesOffset + notesPage.length)
    setThanksOffset(curThanksOffset + thanksPage.length)
    setHasMoreNotesOlder(needNotes && notesRaw.length > JAR_PAGE_SIZE)
    setHasMoreThanksOlder(needThanks && thanksRaw.length > JAR_PAGE_SIZE)
  }

  // Interior fill bounds in viewBox 0 0 220 260: interior y runs 72..236 (height 164)
  const fillH = Math.max(totalCount > 0 ? 34 : 0, Math.round(level * 158))
  const fillTop = 236 - fillH

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.05fr_1fr] lg:items-start">
      {loaded.failed && <div className="lg:col-span-2"><LoadError compact onRetry={() => void loaded.reload()} /></div>}

      <section aria-label="Gratitude jar" className="card flex flex-col items-center gap-4 text-center">
        <button
          type="button"
          disabled={items.length === 0}
          onClick={pullMemory}
          aria-label={items.length === 0 ? 'Gratitude jar is empty' : 'Tap the jar to pull out a memory'}
          className="rounded-3xl p-2 transition-transform active:scale-95 disabled:opacity-80"
        >
          <svg width="200" height="236" viewBox="0 0 220 260" aria-hidden="true">
            {/* Lid */}
            <rect x="64" y="14" width="92" height="22" rx="9" fill="var(--wood)" stroke="var(--line)" strokeWidth="3" />
            <rect x="74" y="34" width="72" height="14" rx="5" fill="var(--card2)" stroke="var(--line)" strokeWidth="3" />
            {/* Jar body */}
            <path
              d="M68 48 H152 C176 58 188 78 188 104 V214 C188 234 174 246 154 246 H66 C46 246 32 234 32 214 V104 C32 78 44 58 68 48 Z"
              fill="var(--bg)"
              stroke="var(--line)"
              strokeWidth="4"
            />
            {/* Soft fill glow */}
            {fillH > 0 && (
              <rect
                x="40"
                y={fillTop}
                width="140"
                height={fillH}
                rx="18"
                fill="var(--butter)"
                opacity="0.22"
              />
            )}
            {/* Glowing ribbons (sweet notes), hearts (love notes), and 4-point stars (thank-yous) */}
            {visible.map((item, idx) => {
              const h = hashId(item.id)
              const x = 52 + rand(h, 1) * 116
              const minY = Math.max(72, fillTop + 8)
              const y = minY + rand(h, 2) * Math.max(10, 228 - minY)
              const col = JAR_COLORS[h % JAR_COLORS.length]
              const delay = `${((idx % 7) * 0.45).toFixed(2)}s`
              return (
                <g key={item.id} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
                  <g className="jar-item" style={{ animationDelay: delay }}>
                    {item.kind === 'sweet' ? (
                      <text
                        x="0"
                        y="1"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="15"
                        data-jar-shape="ribbon"
                      >
                        🎀
                      </text>
                    ) : item.kind === 'love' ? (
                      <path
                        data-jar-shape="heart"
                        d="M0 7 C-8 1 -9 -5 -4.5 -7 C-2 -8 0 -6 0 -4 C0 -6 2 -8 4.5 -7 C9 -5 8 1 0 7 Z"
                        fill={col}
                        stroke="#5B4466"
                        strokeOpacity="0.25"
                        strokeWidth="1"
                      />
                    ) : (
                      <polygon
                        data-jar-shape="star4"
                        points="0,-9 2.6,-2.6 9,0 2.6,2.6 0,9 -2.6,2.6 -9,0 -2.6,-2.6"
                        fill={col}
                        stroke="#5B4466"
                        strokeOpacity="0.25"
                        strokeWidth="1"
                      />
                    )}
                  </g>
                </g>
              )
            })}
            {/* Glass highlight */}
            <path d="M52 84 V194" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" opacity="0.45" />
          </svg>
        </button>

        <p className="text-sm font-semibold text-ink-soft">
          {totalCount} little {totalCount === 1 ? 'treasure' : 'treasures'} so far
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="btn-primary" disabled={items.length === 0} onClick={pullMemory}>
            Pull out a memory ✨
          </button>
          {hasMore && (
            <button
              type="button"
              className="btn-soft text-sm"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? 'Loading…' : `Load more (${items.length} of ${totalCount})`}
            </button>
          )}
        </div>

        <div ref={slipWrapRef} aria-live="polite" className="scroll-panel w-full max-w-md min-w-0">
          {picked && (() => {
            const canExpand = isLongJarNote(picked.body) || textOverflowing
            const pickedAuthor = picked.author_id === profile.id ? 'You' : preferredName(other, 'Someone')
            const handleSlipClick = (e: MouseEvent<HTMLDivElement>) => {
              if (!canExpand) return
              if ((e.target as HTMLElement).closest('button, a')) return
              setDetailOpen(true)
            }
            return (
              <div
                key={picked.id}
                onClick={handleSlipClick}
                className={`pop-in flex w-full min-w-0 flex-col items-center gap-2 overflow-hidden rounded-2xl bg-bg p-5 text-center shadow-soft ${
                  canExpand ? 'cursor-pointer transition-colors hover:bg-card2' : ''
                }`}
              >
                <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                  {JAR_BADGE[picked.kind]}
                </span>
                <p
                  ref={slipTextRef}
                  className="line-clamp-4 w-full min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl leading-snug text-ink"
                >
                  “<LinkedText text={picked.body} />”
                </p>
                <p className="text-xs text-ink-soft">
                  {pickedAuthor} · {whenLabel(picked.created_at, profile.timezone)}
                </p>
                {picked.kind !== 'sweet' && (
                  <div className="pt-1">
                    <ReactionBar targetTable="gratitude_items" targetId={picked.id} />
                  </div>
                )}
                {(canExpand || items.length > 1) && (
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    {canExpand && (
                      <button
                        type="button"
                        className="btn-soft !min-h-[44px] text-sm"
                        onClick={() => setDetailOpen(true)}
                      >
                        Read full note
                      </button>
                    )}
                    {items.length > 1 && (
                      <button type="button" className="btn-soft text-sm" onClick={pullMemory}>
                        Another one
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })()}
        </div>
      </section>

      <div className="flex flex-col gap-5">
        {totalCount === 0 && (
          <EmptyState title="The jar is waiting">Drop a little thank-you or a sweet love note in the jar 💮</EmptyState>
        )}
        <JarEntryForm kind="gratitude" meId={meId} senderName={preferredName(profile, 'Someone')} onAdded={loaded.reload} />
        <JarEntryForm kind="love" meId={meId} senderName={preferredName(profile, 'Someone')} onAdded={loaded.reload} />
      </div>

      <Sheet
        open={detailOpen && Boolean(picked)}
        onClose={() => setDetailOpen(false)}
        title={picked?.kind === 'sweet' ? 'Sweet thing' : picked?.kind === 'love' ? 'Love note' : 'Thank you'}
      >
        {picked && (
          <article className="card flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                {JAR_BADGE[picked.kind]}
              </span>
              <span className="text-xs text-ink-soft">
                {picked.author_id === profile.id ? 'You' : preferredName(other, 'Someone')} ·{' '}
                {whenLabel(picked.created_at, profile.timezone)}
              </span>
            </div>
            <p className="w-full min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl leading-relaxed text-ink">
              “<LinkedText text={picked.body} />”
            </p>
            {picked.kind !== 'sweet' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                <ReactionBar targetTable="gratitude_items" targetId={picked.id} />
                {picked.author_id === profile.id && (
                  <button
                    type="button"
                    className="btn-soft !min-h-[38px] !px-3 text-xs"
                    onClick={() => {
                      const target = picked
                      void (async () => {
                        const { error } = await supabase.from('gratitude_items').delete().eq('id', target.id)
                        if (error) {
                          show({ message: SAVE_PROBLEM })
                          return
                        }
                        setDetailOpen(false)
                        setPicked(null)
                        await loaded.reload()
                        show({
                          message: 'Removed from the jar.',
                          actionLabel: 'Undo',
                          durationMs: 10_000,
                          onAction: () => {
                            void (async () => {
                              const { error: restoreErr } = await supabase.from('gratitude_items').insert({
                                id: target.id,
                                body: target.body,
                                kind: target.kind === 'love' ? 'love' : 'gratitude',
                              })
                              if (restoreErr) show({ message: SAVE_PROBLEM })
                              else await loaded.reload()
                            })()
                          },
                        })
                      })()
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            )}
          </article>
        )}
      </Sheet>
    </div>
  )
}
