import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { parseNotificationPrefs } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { isEveningNudgeWindow } from '../lib/romantic'
import { todayIn } from '../lib/time'

function dismissKey(userId: string, day: string): string {
  return `olc-evening-nudge-dismissed|${userId}|${day}`
}

function isDismissed(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/**
 * Optional gentle evening "thinking of you" nudge (default OFF in Settings → Notifications).
 * Renders inside `.home-moment` only during the evening window before Goodnight mode starts.
 */
export function EveningNudgeCard() {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  if (!profile || !other) return null
  const prefs = parseNotificationPrefs(profile.notification_prefs)
  if (!prefs.eveningNudge.enabled) return null

  const tz = profile.timezone ?? 'UTC'
  const now = new Date()
  if (!isEveningNudgeWindow(tz, now, prefs.eveningNudge.time, prefs.goodnightHours)) return null

  const todayStr = data?.day ?? todayIn(tz, now)
  const key = dismissKey(profile.id, todayStr)
  if (dismissedKey === key || isDismissed(key)) return null

  const otherName = preferredName(other, 'your love')

  function dismiss() {
    try {
      localStorage.setItem(key, '1')
    } catch {
      // ignore storage errors
    }
    setDismissedKey(key)
  }

  return (
    <section
      aria-label="Gentle evening nudge"
      data-testid="evening-nudge-card"
      className="card flex flex-col gap-3 bg-card2 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 flex-1">
        <p className="font-hand text-2xl leading-snug text-ink">
          Thinking of {otherName}? <span aria-hidden="true">🌙</span>
        </p>
        <p className="text-sm text-ink-soft">
          A tiny evening note or hug can make the whole night glow warmer.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <Link to={PATHS.sendFeeling} className="btn-primary !min-h-[44px] !px-4 text-sm">
          Send a feeling <span aria-hidden="true">💗</span>
        </Link>
        <Link to={PATHS.addNote} className="btn-soft !min-h-[44px] !px-4 text-sm">
          Write a note <span aria-hidden="true">🌸</span>
        </Link>
        <button
          type="button"
          onClick={dismiss}
          className="btn-quiet !min-h-[44px] !px-4 text-sm"
          aria-label="Hide evening nudge"
        >
          Hide
        </button>
      </div>
    </section>
  )
}
