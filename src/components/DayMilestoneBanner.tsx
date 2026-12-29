import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { daysOfUs } from '../lib/time'

export const DAY_MILESTONES = [50, 100, 200, 365] as const

function copyForMilestone(days: number, petName: string): { title: string; subtitle: string } {
  if (days === 50) return { title: 'Day 50 of us! ✨', subtitle: 'Fifty cozy days in this little corner together.' }
  if (days === 100) return { title: 'Day 100 of us! 🎉', subtitle: 'A hundred tiny hellos, notes, and warm moments.' }
  if (days === 200) return { title: 'Day 200 of us! 🌸', subtitle: 'Two hundred days of showing up for each other.' }
  if (days === 365) {
    return {
      title: 'One whole year of us! 🎂✨',
      subtitle: `365 days in our little home — ${petName} is doing zoomies.`,
    }
  }
  const years = Math.round(days / 365)
  return {
    title: `Happy ${years}-year anniversary of us! 🎂💗`,
    subtitle: `${days.toLocaleString()} glowing days together in our little home.`,
  }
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

/** One-time sparkle banner shown on milestone days (50, 100, 200, 365, and yearly anniversaries). */
export function DayMilestoneBanner() {
  const { settings, profile } = useAuth()
  const { data: corner } = useCornerData()
  const days = settings?.start_date && profile ? daysOfUs(settings.start_date, profile.timezone) : null
  const isMilestone =
    Boolean(days) &&
    ((DAY_MILESTONES as readonly number[]).includes(days!) || (days! > 365 && days! % 365 === 0))
  const milestone = isMilestone ? days : null
  const [dismissed, setDismissed] = useState<number | null>(null)

  const alreadySeen = milestone !== null && (dismissed === milestone || isDismissed(milestone))
  if (!milestone || alreadySeen) return null

  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const copy = copyForMilestone(milestone, petName)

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
      className="card pop-in presence-glow milestone-sparkles flex flex-wrap items-center justify-between gap-3 bg-card2"
    >
      <span aria-hidden="true" className="milestone-sparkle-dot right-3 top-2">💗</span>
      <span aria-hidden="true" className="milestone-sparkle-dot bottom-2 right-24" style={{ animationDelay: '0.8s' }}>✨</span>
      <div className="relative z-10 min-w-0 flex-1">
        <p className="font-hand text-2xl text-ink">{copy.title}</p>
        <p className="text-sm text-ink-soft">{copy.subtitle}</p>
      </div>
      <button type="button" onClick={handleDismiss} className="btn-soft relative z-10 shrink-0 text-xs">
        Keep glowing ✨
      </button>
    </section>
  )
}
