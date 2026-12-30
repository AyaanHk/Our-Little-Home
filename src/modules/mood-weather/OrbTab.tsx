import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LinkedText } from '../../components/LinkedText'
import { MoodOrb } from '../../components/MoodOrb'
import { MOODS, SHAPE_CHOICES, moodFor } from '../../lib/moods'
import { orbShape, type OrbShape } from '../../lib/orb'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { CHECKIN_PUSH_COOLDOWN_MS, shouldSendThrottledPush } from '../../lib/pushThrottle'
import { todayIn } from '../../lib/time'
import { enqueueOfflineAction, isLikelyOfflineError } from '../../lib/offlineQueue'
import { PATHS } from '../../lib/paths'
import { saveMoodResult } from '../../lib/moodApi'

export function OrbTab() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()

  const [draftColor, setDraftColor] = useState<string | undefined>(undefined)
  const [draftShape, setDraftShape] = useState<OrbShape | undefined>(undefined)
  const [draftNote, setDraftNote] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  if (!profile) return null

  const mySaved = data?.moods.find((m) => m.author_id === profile.id)
  const otherSaved = other ? data?.moods.find((m) => m.author_id === other.id) : undefined

  const color = draftColor ?? mySaved?.orb_color ?? null
  const shape = draftShape ?? orbShape(mySaved?.orb_shape)
  const note = draftNote ?? mySaved?.note ?? ''

  const myDef = moodFor(mySaved?.orb_color)
  const otherDef = moodFor(otherSaved?.orb_color)
  const otherName = other ? preferredName(other, '') : ''

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!profile || !data || !color) return
    const trimmedNote = note.trim() || null
    const queueOrb = () => {
      enqueueOfflineAction(profile.id, {
        kind: 'mood_orb',
        day: data.day,
        orb_color: color,
        orb_shape: shape,
        note: trimmedNote,
      })
      setDraftColor(undefined)
      setDraftShape(undefined)
      setDraftNote(undefined)
      show({ message: "Saved offline — your orb will sync when you're back ☁️💗" })
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueOrb()
      return
    }
    setBusy(true)
    const res = await saveMoodResult(profile.id, data.day, {
      orb_color: color,
      orb_shape: shape,
      note: trimmedNote,
    })
    if (!res.ok) {
      setBusy(false)
      if (isLikelyOfflineError(res.error)) {
        queueOrb()
        return
      }
      show({ message: SAVE_PROBLEM })
      return
    }
    await refresh()
    setDraftColor(undefined)
    setDraftShape(undefined)
    setDraftNote(undefined)
    setBusy(false)
    show({ message: 'Your orb is shining ☁️' })
    const savedDef = moodFor(color)
    if (shouldSendThrottledPush(`checkin|${profile.id}`, CHECKIN_PUSH_COOLDOWN_MS)) {
      void sendPushNotice({
        type: 'moodOrb',
        title: `${preferredName(profile, 'Your love')} checked in ☁️`,
        body: savedDef ? `Feeling ${savedDef.label} today.` : 'Open Mood & Weather to check in.',
        url: PATHS.mood,
        tag: `mood-${todayIn(profile.timezone ?? 'UTC')}`,
      })
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[0.95fr_1.15fr] lg:items-start">
      <section aria-label="Today's mood orbs" className="card grid grid-cols-2 gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <MoodOrb
            size={92}
            color={mySaved?.orb_color}
            shape={mySaved?.orb_shape}
            label={myDef ? `You feel ${myDef.label}` : "You haven't shared a mood yet today"}
          />
          <p className="font-heading text-lg font-semibold">You</p>
          <p className="text-sm text-ink-soft">{myDef ? myDef.label : 'not shared yet'}</p>
          {mySaved?.note && (
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl text-ink">
              “<LinkedText text={mySaved.note} />”
            </p>
          )}
        </div>

        {other && (
          <div className="flex flex-col items-center gap-2 text-center">
            <MoodOrb
              size={92}
              color={otherSaved?.orb_color}
              shape={otherSaved?.orb_shape}
              label={otherDef ? `${otherName} feels ${otherDef.label}` : `${otherName} hasn't shared a mood yet today`}
            />
            <p className="font-heading text-lg font-semibold">{otherName}</p>
            <p className="text-sm text-ink-soft">{otherDef ? otherDef.label : 'not shared yet'}</p>
            {otherSaved?.note && (
              <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl text-ink">
                “<LinkedText text={otherSaved.note} />”
              </p>
            )}
          </div>
        )}
      </section>

      <form onSubmit={onSubmit} className="card flex flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-heading text-lg font-semibold">How are you feeling today?</legend>
          <div className="grid grid-cols-4 gap-2">
            {MOODS.map((m) => {
              const selected = color === m.color
              return (
                <button
                  key={m.color}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setDraftColor(m.color)}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 py-2 text-xs font-semibold transition-transform active:scale-95 sm:text-sm ${
                    selected ? 'border-primary bg-card2 text-ink shadow-soft' : 'border-transparent bg-bg text-ink-soft'
                  }`}
                >
                  <span aria-hidden="true">
                    <MoodOrb color={m.color} shape={shape} size={40} label="" />
                  </span>
                  <span>{m.label}</span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-heading text-base font-semibold">Pick a shape</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {SHAPE_CHOICES.map((s) => {
              const selected = shape === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setDraftShape(s.id)}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border-2 px-2.5 py-2 text-xs font-semibold transition-transform active:scale-95 sm:text-sm ${
                    selected ? 'border-primary bg-card2 text-ink shadow-soft' : 'border-line bg-bg text-ink'
                  }`}
                >
                  <span aria-hidden="true" className="inline-flex shrink-0">
                    <MoodOrb color={color || 'rose'} shape={s.id} size={18} label="" />
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          A little note (optional)
          <input
            type="text"
            className="field"
            maxLength={140}
            placeholder="What's on your mind?"
            value={note}
            onChange={(e) => setDraftNote(e.target.value)}
          />
        </label>

        <button type="submit" className="btn-primary self-start" disabled={!data || !color || busy}>
          {mySaved?.orb_color ? 'Update my orb' : 'Share my orb'}
        </button>
      </form>
    </div>
  )
}
