import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { BatteryMeter } from '../../components/BatteryMeter'
import { batteryInfo } from '../../lib/moods'
import { SAVE_PROBLEM, saveMood } from '../../lib/moodApi'

export function BatteryTab() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()

  const [draftVal, setDraftVal] = useState<number | undefined>(undefined)
  const [draftNote, setDraftNote] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  if (!profile) return null

  const mySaved = data?.moods.find((m) => m.author_id === profile.id)
  const otherSaved = other ? data?.moods.find((m) => m.author_id === other.id) : undefined

  const value = draftVal ?? mySaved?.battery ?? 70
  const note = draftNote ?? mySaved?.battery_note ?? ''
  const info = batteryInfo(value)
  const otherLow = other && otherSaved?.battery !== null && otherSaved?.battery !== undefined && otherSaved.battery <= 30

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!profile || !data) return
    setBusy(true)
    const ok = await saveMood(profile.id, data.day, {
      battery: value,
      battery_note: note.trim() || null,
    })
    setBusy(false)
    if (!ok) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setDraftVal(undefined)
    setDraftNote(undefined)
    show({ message: 'Your battery is updated 🔋' })
    await refresh()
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
            <p className="font-heading text-lg font-semibold">{other.display_name}</p>
            <BatteryMeter value={otherSaved?.battery ?? null} label={`${other.display_name}'s battery`} />
            {otherSaved?.battery_note && <p className="font-hand text-2xl text-ink">“{otherSaved.battery_note}”</p>}
          </div>
        )}
      </section>

      {otherLow && (
        <div role="status" className="card flex flex-wrap items-center justify-between gap-3 bg-card2">
          <p className="text-sm font-semibold text-ink">
            {other.display_name}&apos;s battery is running low today. Maybe a tiny comfort would feel nice?
          </p>
          <Link to="/mood-weather/comfort-menu" className="btn-primary text-sm">
            Send a care package
          </Link>
        </div>
      )}

      <form onSubmit={onSubmit} className="card flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="battery-range" className="flex items-center justify-between font-heading text-base font-semibold">
            <span>How charged do you feel?</span>
            <span>
              {value}% · {info.label}
            </span>
          </label>
          <input
            id="battery-range"
            type="range"
            min={0}
            max={100}
            step={5}
            value={value}
            aria-valuetext={`${value} percent, ${info.label}`}
            onChange={(e) => setDraftVal(Number(e.target.value))}
            className="h-11 w-full cursor-pointer accent-[var(--primary)]"
          />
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
