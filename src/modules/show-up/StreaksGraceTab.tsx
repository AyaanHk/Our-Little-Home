import { useCallback, useMemo } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { LoadError } from '../../components/LoadError'
import { computeStreak, shiftDay, type SelfieRow } from '../../lib/showUp'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

type StreakRow = Pick<SelfieRow, 'id' | 'author_id' | 'day' | 'status'>

export function StreaksGraceTab() {
  const { profile, other } = useAuth()

  const fetcher = useCallback(async () => {
    const { data, error } = await supabase
      .from('selfies')
      .select('id, author_id, day, status')
      .eq('status', 'confirmed')
      .order('day', { ascending: false })
      .limit(365)
    if (error) throw error
    return (data ?? []) as StreakRow[]
  }, [])

  const { data: rows, loading, failed, reload } = useLoad(fetcher, `streaks:${profile?.id ?? ''}`, 30_000)

  const summary = useMemo(() => {
    if (!profile) return null
    return computeStreak(rows ?? [], profile.id, other?.id ?? null, profile.timezone, other?.timezone ?? null)
  }, [other?.id, other?.timezone, profile, rows])

  const ribbon = useMemo(() => {
    if (!summary || !profile) return []
    const mine = new Set<string>()
    const theirs = new Set<string>()
    for (const r of rows ?? []) {
      if (r.status !== 'confirmed') continue
      if (r.author_id === profile.id) mine.add(r.day)
      else if (other && r.author_id === other.id) theirs.add(r.day)
    }
    const graceSet = new Set(summary.graceDays)
    const days: { day: string; kind: 'both' | 'grace' | 'open' }[] = []
    for (let i = 13; i >= 0; i--) {
      const day = shiftDay(summary.activeCutoff, -i)
      const both = mine.has(day) && theirs.has(day)
      days.push({ day, kind: both ? 'both' : graceSet.has(day) ? 'grace' : 'open' })
    }
    return days
  }, [other, profile, rows, summary])

  if (!profile) return null
  if (failed && !rows) return <LoadError onRetry={() => void reload()} />

  if (loading && !rows) {
    return <div className="card h-64 animate-pulse bg-card2" />
  }

  if (!summary) return null

  return (
    <div className="flex flex-col gap-4">
      {failed && rows && <LoadError compact onRetry={() => void reload()} />}

      <section aria-label="Show Up streak" className="card flex flex-col items-center gap-2 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Shared Show Up streak</p>
        <p className="font-heading text-5xl font-semibold text-ink">
          {summary.current} {summary.current === 1 ? 'day' : 'days'}
        </p>
        <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
          {summary.current === 0
            ? "We'll pick it back up 🌱"
            : 'Both of you showing up together — cozy and steady ✨'}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="card flex flex-col items-center gap-1 text-center">
          <p className="text-xs font-semibold text-ink-soft">Best streak</p>
          <p className="font-heading text-2xl font-semibold text-ink">
            {summary.best} {summary.best === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="card flex flex-col items-center gap-1 text-center">
          <p className="text-xs font-semibold text-ink-soft">Total days together</p>
          <p className="font-heading text-2xl font-semibold text-ink">{summary.totalBothDays}</p>
        </div>
      </div>

      <section role="status" aria-label="Weekly grace day" className="card flex items-start gap-3">
        <span className="text-2xl" aria-hidden="true">
          {summary.graceUsedThisWeek ? '✨' : '☁️'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-heading text-base font-semibold text-ink">
            {summary.graceUsedThisWeek
              ? 'Grace day used this week — streak still glowing ✨'
              : '1 cozy grace day available this week'}
          </p>
          <p className="mt-0.5 text-sm text-ink-soft">
            One automatic grace day every week keeps your streak warm if life gets busy.
          </p>
        </div>
      </section>

      <section aria-label="Last 14 days" className="card flex flex-col gap-3">
        <h2 className="text-base font-semibold">Last 14 days</h2>
        <div className="grid grid-cols-7 gap-2">
          {ribbon.map((item) => {
            const label =
              item.kind === 'both'
                ? `${formatShortDate(item.day)}: both confirmed`
                : item.kind === 'grace'
                  ? `${formatShortDate(item.day)}: weekly grace day`
                  : `${formatShortDate(item.day)}: open`
            const cls =
              item.kind === 'both'
                ? 'cal-done text-ink'
                : item.kind === 'grace'
                  ? 'cal-partial text-ink'
                  : 'bg-bg text-ink-soft'
            const icon = item.kind === 'both' ? '✓' : item.kind === 'grace' ? '☁️' : '·'
            return (
              <div
                key={item.day}
                aria-label={label}
                title={label}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-2xl p-1 text-xs ${cls}`}
              >
                <span className="font-heading text-xs font-semibold">{item.day.slice(8)}</span>
                <span aria-hidden="true" className="text-sm leading-none">
                  {icon}
                </span>
              </div>
            )
          })}
        </div>
        <p className="text-xs text-ink-soft">✓ Both confirmed · ☁️ Grace day · · Open</p>
      </section>
    </div>
  )
}
