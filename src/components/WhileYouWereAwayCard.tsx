import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { PATHS } from '../lib/paths'
import { buildAwaySummary } from '../lib/romantic'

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

  if (!profile || !data) return null
  const today = data.day
  if (dismissedDay === today || readDismissedDay(profile.id) === today) return null

  const otherName = preferredName(other, 'your love')
  const items = buildAwaySummary(data, profile.id, other?.id ?? null, otherName, {
    feelings: PATHS.sendFeeling,
    notes: PATHS.addNote,
    mood: PATHS.mood,
    letters: PATHS.mailbox,
    capsules: PATHS.capsules,
    wishlist: PATHS.wishlist,
  })
  if (items.length === 0) return null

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
      className="card flex flex-col gap-2.5 !p-4 sm:!p-6 bg-card2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-base font-semibold text-ink">While you were away ☁️</h2>
        <button
          type="button"
          onClick={dismiss}
          className="btn-soft !min-h-[44px] !px-3 text-xs"
          aria-label="Dismiss while you were away summary"
        >
          Got it
        </button>
      </div>
      <ul className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:gap-2">
        {items.map((item) => (
          <li key={item.id} className="w-full sm:w-auto">
            <Link
              to={item.to}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-full bg-bg px-3.5 py-2 text-xs font-semibold text-ink shadow-soft transition-transform active:scale-95 sm:inline-flex sm:w-auto sm:justify-start"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className="shrink-0">{item.emoji}</span>
                <span className="truncate">{item.text}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-ink-soft sm:hidden">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
