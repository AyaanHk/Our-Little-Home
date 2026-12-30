import { useRef, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { preferredName } from '../../lib/names'
import { formatPushTitle, sendPushNotice } from '../../lib/notifications'
import { enqueueOfflineAction, isLikelyOfflineError } from '../../lib/offlineQueue'
import { PATHS } from '../../lib/paths'
import {
  BIG_HUG_EMOJI,
  FEELING_TILES,
  FLOWER_OPTIONS,
  HUG_OPTIONS,
  KISS_OPTIONS,
  biscuitEmptyCopy,
  feelingMetaFor,
  flowerOptionFor,
  isBigHug,
  type FeelingButtonMeta,
  type FeelingPickerKind,
  type FeelingRow,
  type FlowerOption,
} from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { BECAUSE_CHIPS } from '../../lib/contentPack'
import { usePetName } from '../../lib/usePetName'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 25
const HOLD_HUG_MS = 650

export function SendFeelingTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const petName = usePetName()
  const { show } = useToast()
  const [busy, setBusy] = useState(false)
  const [holdingHug, setHoldingHug] = useState(false)
  const [activePicker, setActivePicker] = useState<FeelingPickerKind | null>(null)
  const [becauseNote, setBecauseNote] = useState('')
  const [olderRows, setOlderRows] = useState<FeelingRow[]>([])
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const holdTimerRef = useRef<number | null>(null)
  const holdFiredRef = useRef(false)

  const meId = profile?.id ?? ''
  const loaded = useLoad<{ rows: FeelingRow[]; hasMore: boolean }>(
    async () => {
      if (!meId) return { rows: [], hasMore: false }
      const { data, error } = await supabase
        .from('feelings')
        .select('id, created_at, from_id, to_id, type, item, note, seen_at')
        .neq('type', 'care-package')
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (error) throw error
      const list = (data ?? []) as FeelingRow[]
      return {
        rows: list.slice(0, PAGE_SIZE),
        hasMore: list.length > PAGE_SIZE,
      }
    },
    `feelings|${meId}`,
  )

  useRealtimeTables(['feelings'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'your love')
  const myName = preferredName(profile, 'You')
  const latestRows = loaded.data?.rows ?? []
  const seenIds = new Set(latestRows.map((r) => r.id))
  const history = [...latestRows, ...olderRows.filter((r) => !seenIds.has(r.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)

  const flowerMeta = feelingMetaFor('flower')

  async function sendFeeling(item: FeelingButtonMeta, opts?: { bigHug?: boolean; flower?: FlowerOption }) {
    if (!profile || !other || busy) return
    const bigHug = Boolean(opts?.bigHug)
    const flower = opts?.flower ?? null
    const cleanNote = becauseNote.trim().slice(0, 280) || null
    const clientId = makeUuid()
    const writtenAt = new Date().toISOString()
    const queueFeeling = () => {
      enqueueOfflineAction(
        profile.id,
        {
          kind: 'feeling',
          to_id: other.id,
          feelingType: item.type,
          item: flower ? flower.id : bigHug ? 'big-hug' : null,
          note: cleanNote,
        },
        { clientId, createdAt: writtenAt },
      )
      setBecauseNote('')
      softHaptic()
      playSoftSound('send')
      show({ message: `Saved offline — will send to ${otherName} when you're back 💗` })
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueFeeling()
      return
    }
    setBusy(true)
    const { error } = await supabase.from('feelings').insert({
      id: clientId,
      to_id: other.id,
      type: item.type,
      ...(flower ? { item: flower.id } : bigHug ? { item: 'big-hug' } : {}),
      ...(cleanNote ? { note: cleanNote } : {}),
    })
    setBusy(false)
    if (error) {
      if (isLikelyOfflineError(error)) {
        queueFeeling()
        return
      }
      show({ message: SAVE_PROBLEM })
      return
    }
    setBecauseNote('')
    if (bigHug && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([18, 40, 28])
    } else {
      softHaptic()
    }
    playSoftSound('send')
    show({
      message: flower
        ? `${flower.label} sent to ${otherName} ${flower.emoji}`
        : bigHug
          ? `Big warm hug sent to ${otherName} 🤗💗`
          : `${item.label} sent to ${otherName} ${item.emoji}`,
    })
    void sendPushNotice({
      type: 'feelings',
      title: flower
        ? formatPushTitle('flower', myName, flower.emoji)
        : formatPushTitle(bigHug ? 'big-hug' : 'feeling', myName),
      body: 'Open Reach Out to feel the warmth.',
      url: PATHS.sendFeeling,
    })
    await Promise.all([loaded.reload(), refresh()])
  }

  function startHugHold(hugItem: FeelingButtonMeta) {
    if (!other || busy) return
    holdFiredRef.current = false
    setHoldingHug(true)
    softHaptic()
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null
      holdFiredRef.current = true
      setHoldingHug(false)
      void sendFeeling(hugItem, { bigHug: true })
    }, HOLD_HUG_MS)
  }

  function cancelHugHold() {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    setHoldingHug(false)
  }

  async function markSeen(id: string) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('feelings')
      .update({ seen_at: new Date().toISOString() })
      .eq('id', id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('pop')
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const offset = history.length
    const { data, error } = await supabase
      .from('feelings')
      .select('id, created_at, from_id, to_id, type, item, note, seen_at')
      .neq('type', 'care-package')
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE)
    setLoadingMore(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as FeelingRow[]
    setOlderRows((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setHasMoreOlder(batch.length > PAGE_SIZE)
  }

  return (
    <div className="flex flex-col gap-5">
      <ReachOutHeader showJar />

      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Send a little warmth</h2>
          <p className="text-sm text-ink-soft">
            {other
              ? `One tap sends a floating animation straight to ${otherName}'s screen. Tiles with a little note underneath have more choices!`
              : 'Once both of you have signed in, you can send feelings here.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {FEELING_TILES.map((tile) => {
            const isHug = tile.id === 'hug'
            const itemMeta = feelingMetaFor(tile.type)
            return (
              <button
                key={tile.id}
                type="button"
                disabled={busy || !other || !itemMeta}
                onPointerDown={isHug && itemMeta ? () => startHugHold(itemMeta) : undefined}
                onPointerUp={isHug ? cancelHugHold : undefined}
                onPointerLeave={isHug ? cancelHugHold : undefined}
                onPointerCancel={isHug ? cancelHugHold : undefined}
                onClick={() => {
                  if (isHug && holdFiredRef.current) {
                    holdFiredRef.current = false
                    return
                  }
                  if (tile.picker) {
                    setActivePicker(tile.picker)
                    return
                  }
                  if (itemMeta) void sendFeeling(itemMeta)
                }}
                className={`feeling-sticker relative flex min-h-[90px] flex-col items-center justify-center gap-1 px-3 py-3 text-center font-heading text-sm font-semibold text-ink disabled:opacity-60 ${
                  isHug && holdingHug ? 'big-hug-ring' : ''
                }`}
              >
                <span aria-hidden="true" className="inline-flex h-10 items-center justify-center text-[32px] leading-none">
                  {isHug && holdingHug ? BIG_HUG_EMOJI : tile.emoji}
                </span>
                <span className="line-clamp-1 leading-tight">
                  {isHug && holdingHug ? 'Holding…' : tile.label}
                </span>
                {tile.subtitle && !(isHug && holdingHug) && (
                  <span className="text-[11px] font-medium leading-tight text-ink-soft">
                    {tile.subtitle}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-2">
          <div className="scroll-fade-strip scroll-fade-strip-sm-none flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap" role="group" aria-label="Quick reasons">
            {BECAUSE_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={!other}
                aria-pressed={becauseNote === chip}
                onClick={() => setBecauseNote(chip)}
                className={`suggestion-chip shrink-0 ${becauseNote === chip ? 'suggestion-chip-active' : ''}`}
              >
                {chip}
              </button>
            ))}
          </div>
          <label className="field-cap flex flex-col gap-1 text-sm font-semibold text-ink-soft">
            <span>because… (optional)</span>
            <input
              type="text"
              className="field min-h-[44px] text-sm font-normal text-ink"
              maxLength={280}
              disabled={!other}
              placeholder="because you made me smile today"
              value={becauseNote}
              onChange={(e) => setBecauseNote(e.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Recent feelings</h2>
        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : history.length === 0 ? (
          <EmptyState bare title="No feelings sent yet">
            {biscuitEmptyCopy('feelings', Number((corner?.day ?? '0').slice(-2)) || 0, petName)}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {history.map((row) => {
                const meta = feelingMetaFor(row.type)
                if (!meta) return null
                const isMine = row.from_id === profile.id
                const big = isBigHug(row)
                const flower = row.type === 'flower' ? flowerOptionFor(row.item) : null
                return (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span aria-hidden="true" className="text-2xl leading-none">
                        {flower ? flower.emoji : big ? BIG_HUG_EMOJI : meta.emoji}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">
                          {flower
                            ? isMine
                              ? `You sent ${flower.articleLabel}`
                              : `${otherName} picked ${flower.articleLabel} for you`
                            : big
                              ? isMine
                                ? 'You sent a big hug 💗'
                                : `${otherName} wrapped you in a big hug 💗`
                              : isMine
                                ? `You sent ${meta.sentPhrase}`
                                : `${otherName} ${meta.receivedPhrase}`}
                        </p>
                        <p className="text-xs text-ink-soft">
                          {whenLabel(row.created_at, profile.timezone)}
                          {row.seen_at && (
                            <span className="ml-2 inline-flex rounded-full bg-done px-2 py-0.5 text-[11px] font-semibold text-ink">
                              Felt it 💗
                            </span>
                          )}
                          {!row.seen_at && isMine && (
                            <span className="ml-2 inline-flex rounded-full bg-card2 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
                              On its way to their heart
                            </span>
                          )}
                        </p>
                        {row.note && row.note.trim() && (
                          <p className="mt-1 break-words [overflow-wrap:anywhere] font-hand text-xl leading-snug text-ink">
                            “because {row.note.trim()}”
                          </p>
                        )}
                      </div>
                    </div>
                    {!row.seen_at && !isMine && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const k = feelingMetaFor('kiss')
                            if (k) void sendFeeling(k)
                          }}
                          className="btn-kiss !min-h-[40px] rounded-full !px-3.5 text-xs font-semibold"
                        >
                          Kiss back 😘
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const h = feelingMetaFor('hug')
                            if (h) void sendFeeling(h)
                          }}
                          className="btn-soft !min-h-[40px] rounded-full !px-3.5 text-xs font-semibold"
                        >
                          Hug back 🤗
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void markSeen(row.id)}
                          className="btn-primary !min-h-[40px] rounded-full !px-4 text-xs font-semibold"
                        >
                          Got it 💗
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>

            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="btn-soft self-center text-sm"
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
      </section>

      <Sheet
        open={activePicker === 'hug'}
        onClose={() => setActivePicker(null)}
        title="Pick a hug 🤗"
        autoFocusField={false}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            Choose what kind of cozy hold to send to {otherName} (or press &amp; hold the Hug tile for a quick big squeeze).
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {HUG_OPTIONS.map((opt) => {
              const meta = feelingMetaFor(opt.type)
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy || !other || !meta}
                  onClick={() => {
                    setActivePicker(null)
                    if (meta) void sendFeeling(meta, opt.bigHug ? { bigHug: true } : undefined)
                  }}
                  className="flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl bg-card2 px-3 py-3 text-center font-heading text-sm font-semibold text-ink shadow-soft transition-transform active:scale-95 disabled:opacity-60"
                >
                  <span aria-hidden="true" className="text-3xl leading-none">
                    {opt.emoji}
                  </span>
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={() => setActivePicker(null)}
            className="btn-soft self-start text-sm"
          >
            Cancel
          </button>
        </div>
      </Sheet>

      <Sheet
        open={activePicker === 'kiss'}
        onClose={() => setActivePicker(null)}
        title="Pick a kiss 😘"
        autoFocusField={false}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            Pick a kiss to send floating right onto {otherName}&apos;s screen.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {KISS_OPTIONS.map((opt) => {
              const meta = feelingMetaFor(opt.type)
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy || !other || !meta}
                  onClick={() => {
                    setActivePicker(null)
                    if (meta) void sendFeeling(meta)
                  }}
                  className="flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl bg-card2 px-3 py-3 text-center font-heading text-sm font-semibold text-ink shadow-soft transition-transform active:scale-95 disabled:opacity-60"
                >
                  <span aria-hidden="true" className="text-3xl leading-none">
                    {opt.emoji}
                  </span>
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={() => setActivePicker(null)}
            className="btn-soft self-start text-sm"
          >
            Cancel
          </button>
        </div>
      </Sheet>

      <Sheet
        open={activePicker === 'flower'}
        onClose={() => setActivePicker(null)}
        title="Pick a flower 💐"
        autoFocusField={false}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            Choose a bloom to send to {otherName} — it&apos;ll float right onto their screen.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {FLOWER_OPTIONS.map((flower) => (
              <button
                key={flower.id}
                type="button"
                disabled={busy || !other || !flowerMeta}
                onClick={() => {
                  setActivePicker(null)
                  if (flowerMeta) void sendFeeling(flowerMeta, { flower })
                }}
                className="flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl bg-card2 px-3 py-3 text-center font-heading text-sm font-semibold text-ink shadow-soft transition-transform active:scale-95 disabled:opacity-60"
              >
                <span aria-hidden="true" className="text-3xl leading-none">
                  {flower.emoji}
                </span>
                <span>{flower.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setActivePicker(null)}
            className="btn-soft self-start text-sm"
          >
            Cancel
          </button>
        </div>
      </Sheet>
    </div>
  )
}
