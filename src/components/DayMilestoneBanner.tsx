import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { daysOfUs } from '../lib/time'

export const DAY_MILESTONES = [50, 100, 200, 365] as const

const MILESTONE_COPY: Record<number, { title: string; subtitle: string }> = {
  50: { title: 'Day 50 of us! ✨', subtitle: 'Fifty cozy days in this little corner together.' },
  100: { title: 'Day 100 of us! 🎉', subtitle: 'A hundred tiny hellos, notes, and warm moments.' },
  200: { title: 'Day 200 of us! 🌸', subtitle: 'Two hundred days of showing up for each other.' },
  365: { title: 'One whole year of us! 🎂✨', subtitle: '365 days in our little home — Biscuit is doing zoomies.' },
}

function dismissKey(day: number): string {
  return `olc-milestone-seen-${day}`
}

function isDismissed(day: number): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(dismissKey(day)) === '1'
  } catch {
    return false
  }
}

/** One-time sparkle banner shown on milestone days (50, 100, 200, 365 of us). */
export function DayMilestoneBanner() {
  const { settings, profile } = useAuth()
  const days = settings?.start_date && profile ? daysOfUs(settings.start_date, profile.timezone) : null
  const milestone = days && (DAY_MILESTONES as readonly number[]).includes(days) ? days : null
  const [dismissed, setDismissed] = useState<number | null>(() => (milestone && isDismissed(milestone) ? milestone : null))

  if (!milestone || dismissed === milestone) return null
  const copy = MILESTONE_COPY[milestone]

  function handleDismiss() {
    if (!milestone) return
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(dismissKey(milestone), '1')
    } catch {
      // Ignore storage errors.
    }
    setDismissed(milestone)
  }

  return (
    <section
      aria-label={`Milestone celebration: ${copy.title}`}
      className="card pop-in presence-glow flex flex-wrap items-center justify-between gap-3 bg-card2"
    >
      <div className="min-w-0 flex-1">
        <p className="font-hand text-2xl text-ink">{copy.title}</p>
        <p className="text-sm text-ink-soft">{copy.subtitle}</p>
      </div>
      <button type="button" onClick={handleDismiss} className="btn-soft shrink-0 text-xs">
        Keep glowing ✨
      </button>
    </section>
  )
}
