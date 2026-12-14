import { useMemo } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { LoadError } from '../../components/LoadError'
import { SundayRecap } from '../../components/SundayRecap'
import { STREAK_MILESTONES, shiftDay, type ServerStreakDay } from '../../lib/showUp'
import { formatShortDate, todayIn } from '../../lib/time'

export function StreaksGraceTab() {
  const { profile } = useAuth()
  const { data: corner, loading, failed, refresh } = useCornerData()

  const summary = corner?.streakSummary ?? null

  const fallbackCutoff = corner?.day ?? (profile ? todayIn(profile.timezone) : todayIn('UTC'))
  const ribbon: ServerStreakDay[] = useMemo(() => {
    if (summary?.recentDays && summary.recentDays.length > 0) return summary.recentDays
    const days: ServerStreakDay[] = []
    for (let i = 13; i >= 0; i--) {
      days.push({ day: shiftDay(fallbackCutoff, -i), kind: 'open' })
    }
    return days
  }, [fallbackCutoff, summary?.recentDays])

  if (!profile) return null
  if (failed && !corner) return <LoadError onRetry={() => void refresh()} />

  if (loading && !corner) {
    return <div className="card h-64 animate-pulse bg-card2" />
  }

  const current = summary?.current ?? 0
  const best = summary?.best ?? 0
  const totalBothDays = summary?.totalBothDays ?? 0
  const graceUsedThisWeek = summary?.graceUsedThisWeek ?? false
  const highestReached = Math.max(current, best)
  const activeMilestone = [...STREAK_MILESTONES].reverse().find((m) => current >= m.days) ?? null

  return (
    <div className="flex flex-col gap-4">
      {failed && corner && <LoadError compact onRetry={() => void refresh()} />}

      <SundayRecap />

      <section aria-label="Show Up streak" className="card flex flex-col items-center gap-2 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Shared Show Up streak</p>
        <p className="font-heading text-5xl font-semibold text-ink">
          {current} {current === 1 ? 'day' : 'days'}
        </p>
        <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">
          {current === 0
            ? "We'll pick it back up 🌱"
            : 'Both of you showing up together — cozy and steady ✨'}
        </p>
        {activeMilestone && (
          <div role="status" className="mt-1 rounded-full bg-done px-4 py-1.5 text-xs font-semibold text-ink">
            {activeMilestone.emoji} {activeMilestone.title} milestone — {activeMilestone.note}
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="card flex flex-col items-center gap-1 text-center">
          <p className="text-xs font-semibold text-ink-soft">Best streak</p>
          <p className="font-heading text-2xl font-semibold text-ink">
            {best} {best === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="card flex flex-col items-center gap-1 text-center">
          <p className="text-xs font-semibold text-ink-soft">Days we showed up</p>
          <p className="font-heading text-2xl font-semibold text-ink">{totalBothDays}</p>
        </div>
      </div>

      {/* Streak milestone cards (3, 7, 14, 30 days) */}
      <section aria-label="Streak milestones" className="card flex flex-col gap-3">
        <h2 className="text-base font-semibold">Streak milestones</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STREAK_MILESTONES.map((m) => {
            const reached = highestReached >= m.days
            return (
              <div
                key={m.days}
                data-milestone={m.days}
                data-reached={reached ? 'true' : 'false'}
                className={`flex flex-col items-center gap-1 rounded-2xl p-3 text-center ${
                  reached ? 'cal-done text-ink' : 'bg-bg text-ink-soft'
                }`}
              >
                <span className="text-2xl" aria-hidden="true">
                  {m.emoji}
                </span>
                <p className="font-heading text-sm font-semibold text-ink">
                  {m.title} {reached ? '✓' : ''}
                </p>
                <p className="text-xs text-ink-soft [overflow-wrap:anywhere]">{m.note}</p>
              </div>
            )
          })}
        </div>
      </section>

      <section role="status" aria-label="Weekly grace day" className="card flex items-start gap-3">
        <span className="text-2xl" aria-hidden="true">
          {graceUsedThisWeek ? '✨' : '☁️'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-heading text-base font-semibold text-ink">
            {graceUsedThisWeek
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
