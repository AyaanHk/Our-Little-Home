import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { reviewWeek } from '../../lib/review'
import { supabase } from '../../lib/supabase'
import { todayIn, weekLabel } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface ReviewRow {
  id: string
  week_start: string
  author_id: string
  high: string | null
  low: string | null
  next_week: string | null
  submitted_at: string | null
}

function ReviewCard({ title, review, className = '' }: { title: string; review: ReviewRow; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 rounded-2xl p-4 ${className}`}>
      <p className="font-heading text-base font-semibold text-ink">{title}</p>
      {review.high && (
        <div>
          <p className="text-xs font-semibold text-ink-soft">High</p>
          <p className="whitespace-pre-wrap break-words text-sm text-ink">
            <LinkedText text={review.high} />
          </p>
        </div>
      )}
      {review.low && (
        <div>
          <p className="text-xs font-semibold text-ink-soft">Low</p>
          <p className="whitespace-pre-wrap break-words text-sm text-ink">
            <LinkedText text={review.low} />
          </p>
        </div>
      )}
      {review.next_week && (
        <div>
          <p className="text-xs font-semibold text-ink-soft">Next week</p>
          <p className="whitespace-pre-wrap break-words text-sm text-ink">
            <LinkedText text={review.next_week} />
          </p>
        </div>
      )}
    </div>
  )
}

export function ReviewTab() {
  const { profile, other } = useAuth()
  const { data: corner } = useCornerData()
  const { show } = useToast()

  const [high, setHigh] = useState('')
  const [low, setLow] = useState('')
  const [nextWeek, setNextWeek] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const loaded = useLoad<ReviewRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('weekly_reviews')
        .select('id, week_start, author_id, high, low, next_week, submitted_at')
        .order('week_start', { ascending: false })
        .limit(80)
      if (error) throw error
      return (data ?? []) as ReviewRow[]
    },
    `reviews|${profile?.id ?? ''}`,
    20_000,
  )

  useRealtimeTables(['weekly_reviews'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-card bg-card" />
  }

  const today = corner?.day ?? todayIn(profile.timezone)
  const win = reviewWeek(today)
  const otherName = preferredName(other, 'the other person')
  const rows = loaded.data ?? []

  const myCurrent = rows.find((r) => r.week_start === win.weekStart && r.author_id === profile.id) ?? null
  const otherCurrent = rows.find((r) => r.week_start === win.weekStart && r.author_id !== profile.id) ?? null
  const canSubmit = Boolean(high.trim() || low.trim() || nextWeek.trim())

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit || busy) return
    setConfirmOpen(true)
  }

  async function confirmSubmit() {
    if (!canSubmit || busy) return
    setBusy(true)
    const { error } = await supabase.from('weekly_reviews').insert({
      week_start: win.weekStart,
      high: high.trim() || null,
      low: low.trim() || null,
      next_week: nextWeek.trim() || null,
    })
    setBusy(false)
    setConfirmOpen(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setHigh('')
    setLow('')
    setNextWeek('')
    show({ message: 'Review saved 🌙' })
    void sendPushNotice({
      type: 'reviews',
      title: `${preferredName(profile, 'Someone')} finished this week's review 🌙`,
      body: 'Submit yours to reveal both reviews together.',
      url: '/daily-notes/weekly-review',
    })
    await loaded.reload()
  }

  // Group earlier weeks
  const earlierMap = new Map<string, { mine: ReviewRow | null; theirs: ReviewRow | null }>()
  for (const r of rows) {
    if (r.week_start === win.weekStart) continue
    const entry = earlierMap.get(r.week_start) ?? { mine: null, theirs: null }
    if (r.author_id === profile.id) entry.mine = r
    else entry.theirs = r
    earlierMap.set(r.week_start, entry)
  }
  const earlierWeeks = [...earlierMap.entries()].sort(([a], [b]) => b.localeCompare(a))

  return (
    <div className="flex flex-col gap-5">
      {loaded.failed && <LoadError compact onRetry={() => void loaded.reload()} />}
      <section aria-label="Current weekly review" className="card flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold text-ink-soft">Week of {weekLabel(win.weekStart)}</p>
          <h2 className="text-xl font-semibold">Weekly Review</h2>
          <p className="text-sm text-ink-soft">
            {win.isSunday
              ? "It's review day — take a quiet moment to look back on the week."
              : "Reviews open on Sundays. You can still add last Sunday's one until the next Sunday."}
          </p>
        </div>

        {!myCurrent ? (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              A high from this week
              <textarea
                className="field field-cap min-h-[88px] py-2"
                maxLength={600}
                placeholder="Something bright or sweet…"
                value={high}
                onChange={(e) => setHigh(e.target.value)}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              A low from this week
              <textarea
                className="field field-cap min-h-[88px] py-2"
                maxLength={600}
                placeholder="Something tough or tiring…"
                value={low}
                onChange={(e) => setLow(e.target.value)}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Something I&apos;d love next week
              <textarea
                className="field field-cap min-h-[88px] py-2"
                maxLength={600}
                placeholder="A little wish or hope for the week ahead…"
                value={nextWeek}
                onChange={(e) => setNextWeek(e.target.value)}
              />
            </label>

            <p className="text-xs text-ink-soft">
              Your review stays hidden until you have both finished, and cannot be changed once submitted.
            </p>

            <button type="submit" className="btn-primary self-start" disabled={!canSubmit || busy}>
              Submit review
            </button>
          </form>
        ) : !otherCurrent ? (
          <div role="status" aria-live="polite" className="flex flex-col gap-3">
            <ReviewCard title="You" review={myCurrent} className="bg-bg" />
            <div className="rounded-2xl border-2 border-dashed border-line bg-card2 p-4 text-center text-sm text-ink-soft">
              Saving your spot until {otherName} gets here… Both reviews will reveal together ☁️
            </div>
          </div>
        ) : (
          <div role="status" aria-live="polite" className="flex flex-col gap-3">
            <p className="font-heading text-base font-semibold text-ink">Both reviews are in ✨</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ReviewCard title="You" review={myCurrent} className="reveal bg-bg" />
              <ReviewCard title={otherName} review={otherCurrent} className="reveal-2 bg-card2" />
            </div>
          </div>
        )}
      </section>

      <section aria-label="Earlier weeks" className="card flex flex-col gap-4">
        <h2 className="text-xl font-semibold">Earlier weeks</h2>
        {earlierWeeks.length === 0 ? (
          <p className="text-ink-soft">Past weekly reviews will gather here over time.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {earlierWeeks.map(([ws, entry]) => (
              <li key={ws} className="flex flex-col gap-3 border-b border-line pb-4 last:border-b-0 last:pb-0">
                <h3 className="font-heading text-base font-semibold text-ink">{weekLabel(ws)}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {entry.mine ? (
                    <ReviewCard title="You" review={entry.mine} className="bg-bg" />
                  ) : (
                    <p className="rounded-2xl bg-bg p-4 text-sm text-ink-soft">You didn&apos;t write one this week.</p>
                  )}
                  {other &&
                    (entry.theirs ? (
                      <ReviewCard title={otherName} review={entry.theirs} className="bg-card2" />
                    ) : (
                      <p className="rounded-2xl bg-card2 p-4 text-sm text-ink-soft">
                        {otherName}&apos;s review is hidden or missing.
                      </p>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet
        open={confirmOpen}
        onClose={() => {
          if (!busy) setConfirmOpen(false)
        }}
        title="Submit this week's review?"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            Once you submit your weekly review for {weekLabel(win.weekStart)}, it can&apos;t be edited or deleted.{' '}
            {otherName} will only see it after they submit theirs too.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void confirmSubmit()}
            >
              {busy ? 'Submitting…' : 'Yes, submit review'}
            </button>
            <button
              type="button"
              className="btn-soft"
              disabled={busy}
              onClick={() => setConfirmOpen(false)}
            >
              Keep editing
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  )
}
