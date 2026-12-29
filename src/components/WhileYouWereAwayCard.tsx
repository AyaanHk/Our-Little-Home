import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { PATHS } from '../lib/paths'
import { buildAwaySummary } from '../lib/romantic'

const AWAY_ORDER: readonly string[] = ['letters', 'capsules', 'feelings', 'notes', 'wishlist', 'mood']

function awayKey(userId: string): string {
  return `olc-away-dismissed|${userId}`
}

function readDismissedDay(userId: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(awayKey(userId)) : null
  } catch {
    return null
  }
}

/**
 * R3: Once-per-local-day summary card on Home showing only already-unlocked,
 * visible happenings from `CornerData`. Hidden completely when nothing new happened.
 */
export function WhileYouWereAwayCard() {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const [dismissedDay, setDismissedDay] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)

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
    })
    return [...raw].sort((a, b) => {
      const ia = AWAY_ORDER.indexOf(a.id)
      const ib = AWAY_ORDER.indexOf(b.id)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }, [data, profile, other?.id, otherName])

  if (!profile || !data) return null
  const today = data.day
  if (dismissedDay === today || readDismissedDay(profile.id) === today) return null
  if (sortedItems.length === 0) return null

  const hiddenCount = Math.max(0, sortedItems.length - 3)
  const visibleItems = expanded ? sortedItems : sortedItems.slice(0, 3)

  function dismiss() {
    try {
      localStorage.setItem(awayKey(profile!.id), today)
    } catch {
      // ignore storage errors
    }
    setDismissedDay(today)
  }

  return (
    <section
      aria-label="While you were away"
      data-testid="while-you-were-away-card"
      className="card flex flex-col gap-2 bg-card2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold text-ink">While you were away ☁️</h2>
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
              className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-2xl px-1 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-bg active:opacity-80"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span aria-hidden="true" className="shrink-0 text-base leading-none">{item.emoji}</span>
                <span className="line-clamp-2 leading-snug">{item.text}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-ink-soft">→</span>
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
