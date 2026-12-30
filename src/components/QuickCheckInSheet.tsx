import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { saveMood } from '../lib/moodApi'
import {
  BATTERY_DEFAULT,
  BATTERY_STEP,
  LOVE_TANK_OPTIONS,
  MOODS,
  WEATHER,
  batteryInfo,
  type LoveTankId,
} from '../lib/moods'
import { preferredName } from '../lib/names'
import { sendPushNotice } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { CHECKIN_PUSH_COOLDOWN_MS, shouldSendThrottledPush } from '../lib/pushThrottle'
import { supabase } from '../lib/supabase'
import { todayIn } from '../lib/time'
import { MoodOrb } from './MoodOrb'
import { Sheet } from './Sheet'

/**
 * S-10: Unified "How are you, my love?" check-in sheet.
 * Combines orb, weather, battery + Love Tank, and optional note into one save & one throttled ping.
 */
export function QuickCheckInSheet({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { profile } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()

  const myMood = data?.moods.find((m) => m.author_id === profile?.id)
  const [orbColor, setOrbColor] = useState<string>(myMood?.orb_color ?? '')
  const [weather, setWeather] = useState<string>(myMood?.weather ?? '')
  const [battery, setBattery] = useState<number>(myMood?.battery ?? BATTERY_DEFAULT)
  const [loveTank, setLoveTank] = useState<LoveTankId | ''>('')
  const [note, setNote] = useState<string>(myMood?.note ?? '')
  const [hasOpenWhen, setHasOpenWhen] = useState(false)
  const [saving, setSaving] = useState(false)

  // N-05: Offer a gentle link if user picks blue/wobbly and has a sealed "Open when…" letter.
  useEffect(() => {
    if (!open || (orbColor !== 'blue' && orbColor !== 'wobbly')) {
      setHasOpenWhen(false)
      return
    }
    let alive = true
    void supabase.rpc('open_when_letters_meta').then(({ data, error }) => {
      if (!alive || error || !Array.isArray(data)) return
      setHasOpenWhen(data.length > 0)
    })
    return () => {
      alive = false
    }
  }, [open, orbColor])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!profile || !data || saving) return
    setSaving(true)
    const patch: Record<string, unknown> = {
      battery,
      note: note.trim() || null,
    }
    if (orbColor) patch.orb_color = orbColor
    if (weather) patch.weather = weather
    if (loveTank) patch.love_tank = loveTank
    const ok = await saveMood(profile.id, data.day, patch as Parameters<typeof saveMood>[2])
    setSaving(false)
    if (!ok) {
      show({ message: SAVE_PROBLEM })
      return
    }
    await refresh()
    show({ message: 'Checked in, my love 💗' })
    if (shouldSendThrottledPush(`checkin|${profile.id}`, CHECKIN_PUSH_COOLDOWN_MS)) {
      const mLabel = MOODS.find((m) => m.color === orbColor)?.label
      void sendPushNotice({
        type: 'moodOrb',
        title: `${preferredName(profile, 'Your love')} checked in ☁️`,
        body: mLabel ? `Feeling ${mLabel} today.` : 'Open Mood & Weather to see how they are.',
        url: '/mood-weather/check-in-orb',
        tag: `mood-${todayIn(profile.timezone ?? 'UTC')}`,
      })
    }
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="How are you, my love?">
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-5">
        {/* 1. Mood orb */}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink">1. Your mood (optional)</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {MOODS.map((m) => {
              const active = orbColor === m.color
              return (
                <button
                  key={m.color}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setOrbColor(active ? '' : m.color)}
                  className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-2xl border-2 p-1.5 text-xs font-semibold ${
                    active ? 'border-primary bg-paper-tint' : 'border-paper-line bg-paper'
                  }`}
                >
                  <MoodOrb color={m.color} size={28} label={m.label} />
                  <span className="leading-tight text-ink">{m.label}</span>
                </button>
              )
            })}
          </div>
          {hasOpenWhen && (orbColor === 'blue' || orbColor === 'wobbly') && (
            <Link
              to={PATHS.mailbox}
              onClick={onClose}
              className="mt-1 inline-flex items-center gap-1.5 rounded-2xl bg-paper-tint px-3 py-2 text-xs font-semibold text-primary underline"
            >
              There&apos;s an envelope for days like this 💌
            </Link>
          )}
        </fieldset>

        {/* 2. Weather */}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink">2. Your sky (optional)</legend>
          <div className="flex flex-wrap gap-2">
            {WEATHER.map((w) => {
              const active = weather === w.id
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setWeather(active ? '' : w.id)}
                  className={`filter-chip !min-h-[44px] ${active ? 'filter-chip-active' : ''}`}
                >
                  <span aria-hidden="true">{w.emoji}</span> {w.label}
                </button>
              )
            })}
          </div>
        </fieldset>

        {/* 3. Battery + Love Tank */}
        <div className="flex flex-col gap-2">
          <label htmlFor="quick-battery" className="flex items-center justify-between text-sm font-semibold text-ink">
            <span>3. Energy battery</span>
            <span>{battery}% · {batteryInfo(battery).label}</span>
          </label>
          <input
            id="quick-battery"
            type="range"
            min={0}
            max={100}
            step={BATTERY_STEP}
            value={battery}
            onChange={(e) => setBattery(Number(e.target.value))}
            style={{ ['--range-fill' as string]: `${battery}%` }}
            className="cozy-range h-11 w-full cursor-pointer"
          />
          <p className="text-xs font-semibold text-ink-soft">What fills you up today? (Love Tank)</p>
          <div className="flex flex-wrap gap-2">
            {LOVE_TANK_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={loveTank === opt.id}
                onClick={() => setLoveTank(loveTank === opt.id ? '' : opt.id)}
                className={`filter-chip !min-h-[44px] text-xs ${loveTank === opt.id ? 'filter-chip-active' : ''}`}
              >
                <span aria-hidden="true">{opt.emoji}</span> {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4. Optional note */}
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          4. One little line (optional)
          <input
            type="text"
            maxLength={140}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything on your heart today…"
            className="field"
          />
        </label>

        <button type="submit" disabled={saving} className="btn-primary self-end">
          {saving ? 'Saving…' : 'Save check-in 💗'}
        </button>
      </form>
    </Sheet>
  )
}
