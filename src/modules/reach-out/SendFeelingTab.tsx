import { useRef, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { formatPushTitle, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  FEELING_BUTTONS,
  biscuitEmptyCopy,
  feelingMetaFor,
  isBigHug,
  type FeelingButtonMeta,
  type FeelingRow,
} from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { whenLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 25
const HOLD_HUG_MS = 650

export function SendFeelingTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const { show } = useToast()
  const [busy, setBusy] = useState(false)
  const [holdingHug, setHoldingHug] = useState(false)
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
        .select('id, created_at, from_id, to_id, type, item, seen_at')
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

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const latestRows = loaded.data?.rows ?? []
  const seenIds = new Set(latestRows.map((r) => r.id))
  const history = [...latestRows, ...olderRows.filter((r) => !seenIds.has(r.id))]
  const hasMore = hasMoreOlder ?? Boolean(loaded.data?.hasMore)

  async function sendFeeling(item: FeelingButtonMeta, bigHug = false) {
    if (!other || busy) return
    setBusy(true)
    const { error } = await supabase.from('feelings').insert({
      to_id: other.id,
      type: item.type,
      ...(bigHug ? { item: 'big-hug' } : {}),
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    if (bigHug && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([18, 40, 28])
    } else {
      softHaptic()
    }
    playSoftSound('send')
    show({
      message: bigHug
        ? `Big warm hug sent to ${otherName} 🤗💗`
        : `${item.label} sent to ${otherName} ${item.emoji}`,
    })
    void sendPushNotice({
      type: 'feelings',
      title: formatPushTitle(bigHug ? 'big-hug' : 'feeling', myName),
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
      void sendFeeling(hugItem, true)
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
      .select('id, created_at, from_id, to_id, type, item, seen_at')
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
      <ReachOutHeader />

      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Send a little warmth</h2>
          <p className="text-sm text-ink-soft">
            {other
              ? `One tap sends a floating animation straight to ${otherName}'s screen. Press & hold Hug for a big hug!`
              : 'Once both of you have signed in, you can send feelings here.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {FEELING_BUTTONS.map((item) => {
            const isHug = item.type === 'hug'
            return (
              <button
                key={item.type}
                type="button"
                disabled={busy || !other}
                onPointerDown={isHug ? () => startHugHold(item) : undefined}
                onPointerUp={isHug ? cancelHugHold : undefined}
                onPointerLeave={isHug ? cancelHugHold : undefined}
                onPointerCancel={isHug ? cancelHugHold : undefined}
                onClick={() => {
                  if (isHug && holdFiredRef.current) {
                    holdFiredRef.current = false
                    return
                  }
                  void sendFeeling(item)
                }}
                className={`relative flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl bg-card2 px-3 py-3 text-center font-heading text-sm font-semibold text-ink shadow-soft transition-transform active:scale-95 disabled:opacity-60 ${
                  isHug && holdingHug ? 'big-hug-ring' : ''
                }`}
              >
                <span aria-hidden="true" className="text-2xl leading-none">
                  {isHug && holdingHug ? '🤗💗' : item.emoji}
                </span>
                <span>{isHug && holdingHug ? 'Holding…' : item.label}</span>
                {isHug && !holdingHug && (
                  <span className="text-[10px] font-normal text-ink-soft">hold for big hug</span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Recent feelings</h2>
        {loaded.loading && !loaded.data ? (
          <div className="h-24 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : history.length === 0 ? (
          <EmptyState title="No feelings sent yet">
            {biscuitEmptyCopy('feelings', Number((corner?.day ?? '0').slice(-2)) || 0)}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {history.map((row) => {
                const meta = feelingMetaFor(row.type)
                if (!meta) return null
                const isMine = row.from_id === profile.id
                const big = isBigHug(row)
                return (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span aria-hidden="true" className="text-2xl leading-none">
                        {big ? '🤗' : meta.emoji}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">
                          {big
                            ? isMine
                              ? 'You sent a big hug 💗'
                              : `${otherName} wrapped you in a big hug 💗`
                            : isMine
                              ? `You sent ${meta.sentPhrase}`
                              : `${otherName} ${meta.receivedPhrase}`}
                        </p>
                        <p className="text-xs text-ink-soft">
                          {whenLabel(row.created_at, profile.timezone)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {row.seen_at ? (
                        <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
                          ✓ Seen
                        </span>
                      ) : isMine ? (
                        <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                          Waiting…
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void markSeen(row.id)}
                          className="btn-primary !min-h-[44px] !px-4 text-sm"
                        >
                          Got it 💗
                        </button>
                      )}
                    </div>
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
    </div>
  )
}
