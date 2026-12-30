import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { BatteryMeter } from '../../components/BatteryMeter'
import { BATTERY_DEFAULT, BATTERY_STEP, LOVE_TANK_OPTIONS, batteryInfo, type LoveTankId } from '../../lib/moods'
import { SAVE_PROBLEM } from '../../lib/errors'
import { saveMood } from '../../lib/moodApi'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { CHECKIN_PUSH_COOLDOWN_MS, shouldSendThrottledPush } from '../../lib/pushThrottle'
import { todayIn } from '../../lib/time'

export function BatteryTab() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()

  const [draftVal, setDraftVal] = useState<number | undefined>(undefined)
  const [draftNote, setDraftNote] = useState<string | undefined>(undefined)
  const [loveTank, setLoveTank] = useState<LoveTankId | ''>('')
  const [busy, setBusy] = useState(false)

  if (!profile) return null

  const mySaved = data?.moods.find((m) => m.author_id === profile.id)
  const otherSaved = other ? data?.moods.find((m) => m.author_id === other.id) : undefined
    const otherName = preferredName(other, 'your love')

  const value = draftVal ?? mySaved?.battery ?? BATTERY_DEFAULT
  const note = draftNote ?? mySaved?.battery_note ?? ''
  const info = batteryInfo(value)
  const otherLow =
    Boolean(other) &&
    otherSaved?.battery !== null &&
    otherSaved?.battery !== undefined &&
    batteryInfo(otherSaved.battery).level === 'low'

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!profile || !data) return
    setBusy(true)
    const patch: Record<string, unknown> = {
      battery: value,
      battery_note: note.trim() || null,
    }
    if (loveTank) patch.love_tank = loveTank
    const ok = await saveMood(profile.id, data.day, patch as Parameters<typeof saveMood>[2])
    if (!ok) {
      setBusy(false)
      show({ message: SAVE_PROBLEM })
      return
    }
    await refresh()
    setDraftVal(undefined)
    setDraftNote(undefined)
    setBusy(false)
    show({ message: 'Your battery is updated 🔋' })
    if (shouldSendThrottledPush(`checkin|${profile.id}`, CHECKIN_PUSH_COOLDOWN_MS)) {
      void sendPushNotice({
        type: 'battery',
        title: `${preferredName(profile, 'Your love')} checked in 🔋`,
        body: info.level === 'low' ? 'Running a little low today — maybe send some extra warmth.' : info.label,
        url: '/mood-weather/battery-meter',
        tag: `mood-${todayIn(profile.timezone ?? 'UTC')}`,
      })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Today's battery levels" className="card grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="flex flex-col items-center gap-2 text-center">
          <p className="font-heading text-lg font-semibold">You</p>
          <BatteryMeter value={mySaved?.battery ?? null} label="Your battery" />
          {mySaved?.battery_note && <p className="font-hand text-2xl text-ink">“{mySaved.battery_note}”</p>}
        </div>

        {other && (
          <div className="flex flex-col items-center gap-2 text-center">
            <p className="font-heading text-lg font-semibold">{otherName}</p>
            <BatteryMeter value={otherSaved?.battery ?? null} label={`${otherName}'s battery`} />
            {otherSaved?.battery_note && <p className="font-hand text-2xl text-ink">“{otherSaved.battery_note}”</p>}
          </div>
        )}
      </section>

      {other && otherLow && (
        <div role="status" className="card flex flex-wrap items-center justify-between gap-3 bg-card2">
          <p className="text-sm font-semibold text-ink">
            {otherName}&apos;s battery is running low today. Maybe a tiny comfort would feel nice?
          </p>
          <Link to="/mood-weather/comfort-menu" className="btn-primary text-sm">
            Send a care package
          </Link>
        </div>
      )}

      <form onSubmit={onSubmit} className="card flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="battery-range" className="flex items-center justify-between gap-2 font-heading text-base font-semibold">
            <span>How charged do you feel?</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
              <span>{value}%</span>
              <span className="text-ink-soft">· {info.label}</span>
            </span>
          </label>
          <input
            id="battery-range"
            type="range"
            min={0}
            max={100}
            step={BATTERY_STEP}
            value={value}
            aria-valuetext={`${value} percent, ${info.label}`}
            onChange={(e) => setDraftVal(Number(e.target.value))}
            style={{ ['--range-fill' as string]: `${value}%` }}
            className="cozy-range h-11 w-full cursor-pointer"
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">What fills you up today? (Love Tank)</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Love Tank">
            {LOVE_TANK_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={loveTank === opt.id}
                onClick={() => setLoveTank(loveTank === opt.id ? '' : opt.id)}
                className={`filter-chip !min-h-[44px] justify-start !rounded-2xl !px-3 text-left text-xs ${loveTank === opt.id ? 'filter-chip-active' : ''}`}
              >
                <span aria-hidden="true">{opt.emoji}</span>
                <span className="truncate">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          What would help? (optional)
          <input
            type="text"
            className="field"
            maxLength={140}
            placeholder="A quiet night, a funny video, extra hugs…"
            value={note}
            onChange={(e) => setDraftNote(e.target.value)}
          />
        </label>

        <button type="submit" className="btn-primary self-start" disabled={!data || busy}>
          Save my battery
        </button>
      </form>
    </div>
  )
}
