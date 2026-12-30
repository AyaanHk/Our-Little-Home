import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { CozyTimePicker } from '../../components/CozyTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoveBurst } from '../../components/LoveBurst'
import { SAVE_PROBLEM } from '../../lib/errors'
import { buildDatePlanIcs, downloadIcsFile } from '../../lib/ics'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface DatePlanRow {
  id: string
  created_at: string
  created_by: string | null
  title: string
  day: string
  at_time: string | null
  where_text: string | null
  notes: string | null
  idea_id: string | null
  bucket_id: string | null
  status: 'asked' | 'yes' | 'done' | 'cancelled'
  answered_at: string | null
  timeline_event_id: string | null
}

const CALL_IDEAS = [
  'Candle dinner on video call',
  'Movie night with matching snacks',
  'Swap playlists & slow dance together',
  'Cook the same recipe on call',
  'Stargaze at the same minute',
]

export function DatePlannerTab() {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const [params, setParams] = useSearchParams()
  const meId = profile?.id ?? ''
  const tz = profile?.timezone ?? 'UTC'
  const today = todayIn(tz)
  const otherName = preferredName(other, 'your love')
  const myName = preferredName(profile, 'You')

  const [title, setTitle] = useState(params.get('title') ?? '')
  const [day, setDay] = useState(params.get('day') ?? today)
  const [atTime, setAtTime] = useState('')
  const [whereText, setWhereText] = useState(params.get('where') ?? '')
  const [notes, setNotes] = useState('')
  const [burstActive, setBurstActive] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const t = params.get('title')
    const w = params.get('where')
    if (t) setTitle(t)
    if (w) setWhereText(w)
  }, [params])

  const loaded = useLoad<DatePlanRow[]>(async () => {
    if (!meId) return []
    const { data, error } = await supabase
      .from('date_plans')
      .select('id, created_at, created_by, title, day, at_time, where_text, notes, idea_id, bucket_id, status, answered_at, timeline_event_id')
      .order('day', { ascending: true })
    if (error) throw error
    return (data ?? []) as DatePlanRow[]
  }, `date-plans|${meId}`)

  useRealtimeTables(['date_plans'], () => {
    void loaded.reload()
  })

  async function createInvite(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy || !title.trim() || !day) return
    setBusy(true)
    const { error } = await supabase.from('date_plans').insert({
      title: title.trim().slice(0, 100),
      day,
      at_time: atTime || null,
      where_text: whereText.trim() || null,
      notes: notes.trim() || null,
      idea_id: params.get('ideaId') || null,
      bucket_id: params.get('bucketId') || null,
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setTitle('')
    setAtTime('')
    setWhereText('')
    setNotes('')
    if (params.toString()) setParams({}, { replace: true })
    show({ message: `Date invitation sent to ${otherName} 💌` })
    void sendPushNotice({
      type: 'dates',
      title: `${myName} asked you on a date 💞`,
      body: title.trim(),
      url: PATHS.datePlanner,
    })
    await loaded.reload()
  }

  async function answerInvite(plan: DatePlanRow, nextStatus: 'yes' | 'cancelled') {
    setBusy(true)
    const { error } = await supabase.from('date_plans').update({ status: nextStatus }).eq('id', plan.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    if (nextStatus === 'yes') {
      setBurstActive(true)
      show({ message: 'It is a date! 💞' })
      void sendPushNotice({
        type: 'dates',
        title: `${myName} said YES to your date! 💞`,
        body: plan.title,
        url: PATHS.datePlanner,
      })
    } else {
      show({ message: 'Let your love know a better time 💗' })
    }
    await loaded.reload()
  }

  async function saveToTimeline(plan: DatePlanRow) {
    setBusy(true)
    const { data: tl, error: tlErr } = await supabase
      .from('timeline_events')
      .insert({
        title: plan.title,
        event_date: plan.day,
        emoji: '🕯️',
        description: plan.notes || (plan.where_text ? `Our date at ${plan.where_text}` : 'A sweet date together.'),
      })
      .select('id')
      .single()
    if (tlErr) {
      setBusy(false)
      show({ message: SAVE_PROBLEM })
      return
    }
    await supabase
      .from('date_plans')
      .update({ status: 'done', timeline_event_id: (tl as { id?: string } | null)?.id ?? null })
      .eq('id', plan.id)
    setBusy(false)
    setBurstActive(true)
    show({ message: 'Saved our date straight to the Timeline ✨' })
    await loaded.reload()
  }

  const plans = loaded.data ?? []
  const upcoming = plans.filter((p) => p.status !== 'done' && p.status !== 'cancelled')
  const past = plans.filter((p) => p.status === 'done')

  return (
    <div className="flex flex-col gap-5">
      <LoveBurst kind="hearts" active={burstActive} onDone={() => setBurstActive(false)} />

      <form onSubmit={createInvite} className="card flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">Will you go on a date with me? 💌</h2>
          <p className="text-sm text-ink-soft">
            Plan something cozy in person or on a call — add it to your calendar in one tap.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-ink-soft">Quick ideas</span>
          <div className="scroll-fade-strip scroll-fade-strip-sm-none flex gap-2 overflow-x-auto pb-1 sm:flex-wrap" role="group" aria-label="Quick call date ideas">
            {CALL_IDEAS.map((idea) => (
              <button
                key={idea}
                type="button"
                onClick={() => {
                  setTitle(idea)
                  setWhereText('Video call')
                }}
                className="suggestion-chip shrink-0"
              >
                📞 {idea}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Date idea
          <input
            className="field"
            maxLength={100}
            required
            placeholder="e.g. Rooftop tea & fairy lights"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold">Day</span>
            <CozyDatePicker value={day} minDate={today} onChange={setDay} />
          </div>
          <div className="flex flex-col gap-1">
            {atTime ? (
              <div className="flex items-end gap-2">
                <CozyTimePicker label="Time (optional)" value={atTime} onChange={setAtTime} />
                <button
                  type="button"
                  onClick={() => setAtTime('')}
                  className="btn-soft !min-h-[44px] !px-3 text-xs"
                >
                  Clear
                </button>
              </div>
            ) : (
              <>
                <span className="text-sm font-semibold">Time (optional)</span>
                <button
                  type="button"
                  onClick={() => setAtTime('19:00')}
                  className="btn-soft self-start !min-h-[48px] !px-4 text-sm"
                >
                  🕖 Set a time (optional)
                </button>
              </>
            )}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Where (optional)
          <input
            className="field"
            maxLength={120}
            placeholder="e.g. At home on a call, or our favorite cafe"
            value={whereText}
            onChange={(e) => setWhereText(e.target.value)}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Little note (optional)
          <textarea
            className="field min-h-[72px] py-2"
            maxLength={1000}
            placeholder="Dress cozy, bring snacks…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <button type="submit" disabled={busy || !other} className="btn-primary self-start">
          Send date invite 💞
        </button>
      </form>

      <section className="card flex flex-col gap-3">
        <h2 className="font-heading text-xl font-semibold">Upcoming dates</h2>
        {upcoming.length === 0 ? (
          <EmptyState bare title="No dates planned yet">
            Send an invitation above or spin the Adventure Wheel to pick one!
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {upcoming.map((p) => {
              const isTonight = p.day === today
              const isMine = p.created_by === meId
              return (
                <li key={p.id} className="paper-card flex flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      {isTonight && (
                        <span className="mb-1 inline-flex rounded-full bg-paper-tint px-2 py-0.5 text-[11px] font-semibold text-primary">
                          Tonight is our date ✨
                        </span>
                      )}
                      <h3 className="font-heading text-lg font-semibold text-ink">{p.title}</h3>
                      <p className="text-xs text-ink-soft">
                        {formatShortDate(p.day)}
                        {p.at_time ? ` · ${p.at_time.slice(0, 5)}` : ''}
                        {p.where_text ? ` · ${p.where_text}` : ''}
                      </p>
                    </div>
                    <span className="pill text-xs font-semibold">
                      {p.status === 'yes' ? 'Yes! 💞' : 'Invited'}
                    </span>
                  </div>
                  {p.notes && <p className="text-sm text-ink-soft">{p.notes}</p>}

                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    {p.status === 'asked' && !isMine && (
                      <>
                        <button type="button" disabled={busy} onClick={() => void answerInvite(p, 'yes')} className="btn-primary !min-h-[38px] !px-3 text-xs">
                          Yes! 💞
                        </button>
                        <button type="button" disabled={busy} onClick={() => void answerInvite(p, 'cancelled')} className="btn-soft !min-h-[38px] !px-3 text-xs">
                          Can we change…
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        downloadIcsFile(
                          `our-date-${p.day}`,
                          buildDatePlanIcs({
                            id: p.id,
                            title: p.title,
                            day: p.day,
                            atTime: p.at_time,
                            whereText: p.where_text,
                            notes: p.notes,
                          }),
                        )
                      }
                      className="btn-soft !min-h-[38px] !px-3 text-xs"
                    >
                      Add to my calendar
                    </button>
                    {p.status === 'yes' && p.day <= today && (
                      <button type="button" disabled={busy} onClick={() => void saveToTimeline(p)} className="btn-primary !min-h-[38px] !px-3 text-xs">
                        Add memory to Timeline ✨
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="card flex flex-col gap-2">
          <h2 className="font-heading text-lg font-semibold">Dates we kept</h2>
          <ul className="flex flex-col gap-2">
            {past.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-2.5 text-sm">
                <span className="font-semibold text-ink">{p.title}</span>
                <span className="text-xs text-ink-soft">{formatShortDate(p.day)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
