import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { moodFor } from '../lib/moods'
import { PATHS } from '../lib/paths'
import { isFirstMonthUnlocked, truncateAtWord } from '../lib/romantic'
import { MoodOrb } from './MoodOrb'
import { playSoftSound } from '../lib/sound'
import { supabase } from '../lib/supabase'
import { formatShortDate, todayIn } from '../lib/time'
import { softHaptic } from '../lib/world'

interface FirstMonthRecap {
  start_date: string
  recap_date: string
  hugs_count: number
  top_mood: string | null
  favorite_note: { id: string; author_id: string; body: string; created_at: string } | null
  best_streak: number
  days_showed_up?: number
  selfie_days?: number
  saved_timeline_id: string | null
}

function dismissKey(userId: string): string {
  return `olc-first-month-dismissed|${userId}`
}

function isDismissed(userId: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(dismissKey(userId)) === '1'
  } catch {
    return false
  }
}

/**
 * R8: "Our first month" recap card, unlocked 1 calendar month after start_date
 * (e.g. 2026-12-22 -> 2027-01-22). Dismissible on Home; always reachable in On This Day.
 */
export function FirstMonthRecapCard({ dismissible = true }: { dismissible?: boolean }) {
  const { profile, settings } = useAuth()
  const { data } = useCornerData()
  const { show } = useToast()
  const [recap, setRecap] = useState<FirstMonthRecap | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  const meId = profile?.id ?? ''
  const tz = profile?.timezone ?? 'UTC'
  const todayStr = data?.day ?? todayIn(tz)
  const unlocked = isFirstMonthUnlocked(settings?.start_date, todayStr)
  const hidden = dismissible && (dismissed || (meId ? isDismissed(meId) : false))

  useEffect(() => {
    if (!meId || !unlocked || hidden) return
    let alive = true
    setLoading(true)
    void (async () => {
      try {
        const { data: res, error } = await supabase.rpc('first_month_recap')
        if (!alive || error || !res || typeof res !== 'object') return
        setRecap(res as FirstMonthRecap)
      } catch {
        // Silent fallback if 0035 is not applied yet.
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [meId, unlocked, hidden])

  if (!unlocked || hidden || (!loading && !recap)) return null
  if (loading && !recap) return null
  if (!recap) return null

  const topMood = moodFor(recap.top_mood)
  const noteFirstLine = recap.favorite_note?.body?.trim()
    ? truncateAtWord(recap.favorite_note.body.trim().split('\n')[0], 140)
    : null

  async function saveToTimeline() {
    if (saving || recap?.saved_timeline_id) return
    setSaving(true)
    const { data: savedRow, error } = await supabase.rpc('save_first_month_to_timeline')
    setSaving(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const savedId = (savedRow as { id?: string } | null)?.id ?? 'saved'
    setRecap((prev) => (prev ? { ...prev, saved_timeline_id: savedId } : prev))
    softHaptic()
    playSoftSound('chime')
    show({ message: 'Saved Our First Month to the Timeline 💗' })
  }

  function handleDismiss() {
    if (meId) {
      try {
        localStorage.setItem(dismissKey(meId), '1')
      } catch {
        // ignore storage errors
      }
    }
    setDismissed(true)
  }

  return (
    <section
      aria-label="Our first month recap"
      data-testid="first-month-recap-card"
      className="card milestone-sparkles flex flex-col gap-3 bg-card2"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-hand text-2xl leading-tight text-ink">Our first month together 💗</p>
          <p className="text-xs text-ink-soft">
            {formatShortDate(recap.start_date, tz)} to {formatShortDate(recap.recap_date, tz)}
          </p>
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={handleDismiss}
            className="btn-quiet !min-h-[44px] !px-4 text-sm"
            aria-label="Hide our first month recap"
          >
            Hide
          </button>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-bg p-2.5">
          <dt className="text-xs font-semibold text-ink-soft">Warmth sent</dt>
          <dd className="font-heading text-xl font-semibold text-ink">{recap.hugs_count}</dd>
        </div>
        <div className="rounded-2xl bg-bg p-2.5">
          <dt className="text-xs font-semibold text-ink-soft">Best streak</dt>
          <dd className="font-heading text-xl font-semibold text-ink">{recap.best_streak}d</dd>
        </div>
        <div className="rounded-2xl bg-bg p-2.5">
          <dt className="text-xs font-semibold text-ink-soft">Top mood</dt>
          <dd className="mt-0.5 flex items-center justify-center gap-1.5 font-heading text-base font-semibold text-ink">
            {topMood ? (
              <>
                <MoodOrb color={topMood.color} size={22} label={topMood.label} />
                <span>{topMood.label}</span>
              </>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>

      {noteFirstLine && (
        <div className="rounded-2xl bg-bg px-3.5 py-2.5">
          <p className="text-xs font-semibold text-ink-soft">A sweet note from this month</p>
          <p className="font-hand text-[22px] leading-snug text-ink">“{noteFirstLine}”</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {recap.saved_timeline_id ? (
          <Link to={PATHS.timeline} className="btn-quiet !min-h-[44px] !px-4 text-sm">
            Saved to our Timeline ✓
          </Link>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveToTimeline()}
            className="btn-primary !min-h-[44px] !px-4 text-sm"
          >
            {saving ? 'Saving…' : 'Save to our Timeline 💗'}
          </button>
        )}
      </div>
    </section>
  )
}
