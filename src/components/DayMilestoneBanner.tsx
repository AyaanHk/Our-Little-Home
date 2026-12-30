import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { anniversaryBannerForDay, type DayMilestoneInfo } from '../lib/memories'
import { preferredName } from '../lib/names'
import { supabase } from '../lib/supabase'
import { todayIn } from '../lib/time'

interface FirstNoteRow {
  author_id: string
  body: string
  created_at: string
}

export const DAY_MILESTONES = [7, 14, 30, 50, 100, 111, 200, 222, 333, 365, 500, 1000] as const

function copyForMilestone(info: DayMilestoneInfo, petName: string): { title: string; subtitle: string } {
  if (info.kind === 'anniversary') {
    const years = info.years ?? 1
    if (years === 1) {
      return {
        title: 'One whole year of us! 🎂✨',
        subtitle: `${info.days.toLocaleString()} days in our little home — ${petName} is doing zoomies.`,
      }
    }
    return {
      title: `Happy ${years}-year anniversary of us! 🎂💗`,
      subtitle: `${info.days.toLocaleString()} glowing days together in our little home.`,
    }
  }
  const days = info.days
  if (days === 50) return { title: 'Day 50 of us! ✨', subtitle: 'Fifty cozy days in this little corner together.' }
  if (days === 100) return { title: 'Day 100 of us! 🎉', subtitle: 'A hundred tiny hellos, notes, and warm moments.' }
  if (days === 200) return { title: 'Day 200 of us! 🌸', subtitle: 'Two hundred days of showing up for each other.' }
  return {
    title: `Day ${days.toLocaleString()} of us! ✨`,
    subtitle: `${days.toLocaleString()} glowing days of showing up for each other.`,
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

/** One-time sparkle banner shown on milestone days (50, 100, 200, 300+ hundreds) and real calendar anniversaries. */
export function DayMilestoneBanner() {
  const { settings, profile, other } = useAuth()
  const { data: corner } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
  const todayStr = corner?.day ?? todayIn(tz)
  const info = settings?.start_date && profile ? anniversaryBannerForDay(settings.start_date, todayStr) : null
  const milestone = info?.days ?? null
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [keepsakeOpen, setKeepsakeOpen] = useState(false)
  const [keepsakeLoading, setKeepsakeLoading] = useState(false)
  const [firstNotes, setFirstNotes] = useState<FirstNoteRow[] | null>(null)

  const alreadySeen = milestone !== null && (dismissed === milestone || isDismissed(milestone))
  if (!info || !milestone || alreadySeen) return null

  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const copy = copyForMilestone(info, petName)
  const isAnniversary = info.kind === 'anniversary'

  function handleDismiss() {
    if (!milestone) return
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(dismissKey(milestone), '1')
    } catch {
      // Ignore storage errors.
    }
    setDismissed(milestone)
  }

  async function openKeepsake() {
    setKeepsakeOpen(true)
    if (firstNotes !== null || keepsakeLoading) return
    setKeepsakeLoading(true)
    try {
      const { data } = await supabase.rpc('anniversary_first_notes')
      setFirstNotes(Array.isArray(data) ? (data as FirstNoteRow[]) : [])
    } catch {
      setFirstNotes([])
    } finally {
      setKeepsakeLoading(false)
    }
  }

  function authorLabel(authorId: string): string {
    if (profile && authorId === profile.id) return preferredName(profile, 'You')
    if (other && authorId === other.id) return preferredName(other, 'Your love')
    return 'Us'
  }

  return (
    <section
      aria-label={`Milestone celebration: ${copy.title}`}
      className="card pop-in presence-glow milestone-sparkles flex flex-col gap-3 bg-card2"
    >
      <span aria-hidden="true" className="milestone-sparkle-dot right-2 top-1.5">💗</span>
      <span aria-hidden="true" className="milestone-sparkle-dot bottom-1.5 left-2" style={{ animationDelay: '0.8s' }}>✨</span>
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 pr-4">
          <p className="font-hand text-2xl text-ink">{copy.title}</p>
          <p className="text-sm text-ink-soft">{copy.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAnniversary && !keepsakeOpen && (
            <button
              type="button"
              onClick={() => void openKeepsake()}
              className="btn-primary relative z-10 shrink-0 !min-h-[44px] !px-4 text-sm"
            >
              Open keepsake 💌
            </button>
          )}
          <button type="button" onClick={handleDismiss} className="btn-quiet relative z-10 shrink-0 !min-h-[44px] !px-4 text-sm">
            Keep glowing ✨
          </button>
        </div>
      </div>

      {isAnniversary && keepsakeOpen && (
        <div
          data-testid="anniversary-keepsake"
          className="reveal relative z-10 flex flex-col gap-2.5 rounded-2xl bg-bg p-4"
        >
          <p className="font-heading text-sm font-semibold text-ink">Where our first little words began</p>
          {keepsakeLoading ? (
            <p className="text-sm text-ink-soft">Opening our keepsake envelope…</p>
          ) : firstNotes && firstNotes.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {firstNotes.map((n) => (
                <li key={n.author_id} className="rounded-2xl bg-card2 p-3">
                  <p className="text-xs font-semibold text-ink-soft">{authorLabel(n.author_id)}</p>
                  <p className="mt-1 font-hand text-xl leading-snug text-ink">
                    “{n.body.trim().split('\n')[0].slice(0, 140)}”
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-soft">
              Every day we write here becomes a keepsake for next year&apos;s envelope 💗
            </p>
          )}
        </div>
      )}
    </section>
  )
}
