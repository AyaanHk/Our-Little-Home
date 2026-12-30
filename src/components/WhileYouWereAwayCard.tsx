import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightIcon } from './CuteIcons'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { PATHS } from '../lib/paths'
import { buildAwaySummary } from '../lib/romantic'

const AWAY_ORDER: readonly string[] = [
  'letters',
  'voice',
  'feelings',
  'carePackages',
  'promises',
  'notes',
  'tucks',
  'quiz',
  'mood',
  'capsules',
  'wishlist',
]

const TWO_HOURS_MS = 2 * 60 * 60 * 1000

function dismissedAtKey(userId: string): string {
  return `olc-away-dismissed-at|${userId}`
}

function lastVisitKey(userId: string): string {
  return `olc-last-visit|${userId}`
}

function readIsoMs(key: string): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return 0
    const ms = Date.parse(raw)
    return Number.isFinite(ms) ? ms : 0
  } catch {
    return 0
  }
}

/**
 * R3 / C-07: Summary card on Home shown after >= 2 hours away (or when newer items arrive
 * after the last "Got it" timestamp). Uses friendly mood & weather labels, never raw IDs.
 */
export function WhileYouWereAwayCard() {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const [dismissedMs, setDismissedMs] = useState<number>(0)
  const [expanded, setExpanded] = useState(false)
  const meId = profile?.id ?? ''

  // Record last visit timestamp when page is hidden/closed.
  useEffect(() => {
    if (!meId) return
    const saveVisit = () => {
      try {
        localStorage.setItem(lastVisitKey(meId), new Date().toISOString())
      } catch {
        // ignore
      }
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') saveVisit()
    }
    window.addEventListener('pagehide', saveVisit)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pagehide', saveVisit)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [meId])

  const otherName = preferredName(other, 'your love')
  const sortedItems = useMemo(() => {
    if (!profile || !data) return []
    const raw = buildAwaySummary(data, profile.id, other?.id ?? null, otherName, {
      feelings: PATHS.sendFeeling,
      notes: PATHS.addNote,
      mood: PATHS.mood,
      letters: PATHS.mailbox,
      capsules: PATHS.capsules,
      wishlist: PATHS.wishlist,
      voice: PATHS.voiceNotes,
      promises: PATHS.promises,
      comfort: PATHS.comfort,
      quiz: PATHS.quiz,
    })
    return [...raw].sort((a, b) => {
      const ia = AWAY_ORDER.indexOf(a.id)
      const ib = AWAY_ORDER.indexOf(b.id)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }, [data, profile, other?.id, otherName])

  if (!profile || !data || sortedItems.length === 0) return null

  const storedDismissMs = Math.max(dismissedMs, readIsoMs(dismissedAtKey(profile.id)))
  const lastVisitMs = readIsoMs(lastVisitKey(profile.id))
  const awayLongEnough = lastVisitMs === 0 || Date.now() - lastVisitMs >= TWO_HOURS_MS

  // Check if any item arrived after the last "Got it" timestamp.
  const latestItemMs = (() => {
    let latest = 0
    const consider = (iso?: string | null) => {
      if (!iso) return
      const ms = Date.parse(iso)
      if (Number.isFinite(ms) && ms > latest) latest = ms
    }
    for (const f of data.recentFeelings) if (!f.seen_at) consider(f.created_at)
    for (const l of data.deliveredLettersWaiting ?? []) consider(l.deliver_at)
    for (const v of data.recentVoiceNotes ?? []) if (v.from_id !== profile.id && !v.listened_at) consider(v.created_at)
    for (const p of data.activePromisesForMe ?? []) consider(p.created_at)
    for (const t of data.goodnightTucks ?? []) if (t.to_id === profile.id) consider(t.created_at)
    consider(data.latestPartnerNoteAt)
    return latest
  })()

  if (!awayLongEnough && storedDismissMs > 0) return null
  if (storedDismissMs > 0 && latestItemMs <= storedDismissMs) return null

  const hiddenCount = Math.max(0, sortedItems.length - 3)
  const visibleItems = expanded ? sortedItems : sortedItems.slice(0, 3)

  function dismiss() {
    const nowIso = new Date().toISOString()
    try {
      localStorage.setItem(dismissedAtKey(profile!.id), nowIso)
    } catch {
      // ignore storage errors
    }
    setDismissedMs(Date.parse(nowIso))
  }

  return (
    <section
      aria-label="While you were away"
      data-testid="while-you-were-away-card"
      className="card flex flex-col gap-2 bg-card2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold text-ink">
          While you were away, {otherName} left you…
        </h2>
        <button
          type="button"
          onClick={dismiss}
          className="btn-quiet !min-h-[44px] !px-4 text-sm"
          aria-label="Got it — dismiss while you were away summary"
        >
          Got it
        </button>
      </div>
      <ul className="divide-y divide-line">
        {visibleItems.map((item) => (
          <li key={item.id}>
            <Link
              to={item.to}
              className="group flex min-h-[44px] w-full items-center justify-between gap-3 rounded-2xl px-1 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-bg active:opacity-80"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span aria-hidden="true" className="shrink-0 text-base leading-none">{item.emoji}</span>
                <span className="line-clamp-2 leading-snug">{item.text}</span>
              </span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 text-ink-soft opacity-70 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="btn-quiet self-start !min-h-[44px] !px-4 text-sm"
        >
          {expanded ? 'Show less' : `Show ${hiddenCount} more`}
        </button>
      )}
    </section>
  )
}
