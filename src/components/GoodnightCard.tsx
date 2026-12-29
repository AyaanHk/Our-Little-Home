import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { preferredName } from '../lib/names'
import { parseNotificationPrefs } from '../lib/notifications'
import {
  formatTuckTime,
  goodnightNightDayFor,
  isGoodnightHours,
  isMorningTuckHours,
  previousNightDay,
} from '../lib/romantic'
import { playSoftSound } from '../lib/sound'
import { supabase } from '../lib/supabase'
import { todayIn } from '../lib/time'
import { softHaptic } from '../lib/world'

function dismissKey(kind: 'night' | 'morning', userId: string, day: string): string {
  return `olc-tuck-dismissed|${kind}|${userId}|${day}`
}

function readDismissed(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/** R2: Gentle night-time "Tuck in" offer (11 PM–6 AM) and quiet morning recap (6 AM–1 PM). Zero push notifications. */
export function GoodnightCard() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()
  const [busy, setBusy] = useState(false)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  if (!profile || !other) return null
  const tz = profile.timezone ?? 'UTC'
  const now = new Date()
  const todayStr = data?.day ?? todayIn(tz, now)
  const otherName = preferredName(other, 'your love')
  const tucks = data?.goodnightTucks ?? []
  const goodnightHours = parseNotificationPrefs(profile.notification_prefs).goodnightHours

  if (isGoodnightHours(tz, now, goodnightHours)) {
    const nightDay = goodnightNightDayFor(tz, now, goodnightHours)
    const key = dismissKey('night', profile.id, nightDay)
    if (dismissedKey === key || readDismissed(key)) return null

    const iTucked = tucks.some((t) => t.night_day === nightDay && t.from_id === profile.id)
    const partnerTucked = tucks.some((t) => t.night_day === nightDay && t.from_id === other.id)

    async function handleTuck() {
      if (busy || iTucked) return
      setBusy(true)
      const { error } = await supabase.rpc('tuck_partner_in', { p_night_day: nightDay })
      setBusy(false)
      if (error) {
        show({ message: SAVE_PROBLEM })
        return
      }
      softHaptic()
      playSoftSound('chime')
      show({ message: `You tucked ${otherName} in for the night 🌙` })
      await refresh()
    }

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
        aria-label="Goodnight mode"
        data-testid="goodnight-card"
        className="goodnight-card card flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <div className="w-full sm:min-w-0 sm:flex-1">
          <p className="font-hand text-2xl leading-snug text-ink">
            {iTucked && partnerTucked
              ? `Both tucked in under two cozy blankets 🌙💗`
              : iTucked
                ? `You tucked ${otherName} in for the night 🌙`
                : partnerTucked
                  ? `${otherName} tucked you in already — ready to tuck them in too? 🌙`
                  : `Sweet dreams time`}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            {iTucked
              ? `No ping sent — they'll see your quiet note in the morning.`
              : `No loud ping — just a quiet little note waiting when ${otherName} wakes up.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
          {!iTucked && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTuck()}
              className="btn-primary !min-h-[44px] !px-5 text-sm"
            >
              {busy ? 'Tucking…' : `Tuck ${otherName} in 🌙`}
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="btn-quiet !min-h-[44px] !px-4 text-sm"
            aria-label="Hide goodnight card"
          >
            Hide
          </button>
        </div>
      </section>
    )
  }

  if (isMorningTuckHours(tz, now, goodnightHours)) {
    const lastNight = previousNightDay(todayStr)
    const partnerTuck = tucks.find((t) => t.night_day === lastNight && t.from_id === other.id)
    if (!partnerTuck) return null
    const key = dismissKey('morning', profile.id, lastNight)
    if (dismissedKey === key || readDismissed(key)) return null
    const timeLabel = formatTuckTime(partnerTuck.created_at, tz)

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
        aria-label="Morning tuck-in note"
        data-testid="morning-tuck-card"
        className="card flex flex-row flex-wrap items-center justify-between gap-2 bg-card2 !py-3.5"
      >
        <p className="min-w-0 flex-1 font-hand text-[22px] leading-snug text-ink">
          🌙 {otherName} tucked you in{timeLabel ? ` at ${timeLabel}` : ' last night'}
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="btn-quiet shrink-0 !min-h-[44px] !px-4 text-sm"
          aria-label="Sweet — dismiss morning tuck-in note"
        >
          Sweet <span aria-hidden="true">💗</span>
        </button>
      </section>
    )
  }

  return null
}
