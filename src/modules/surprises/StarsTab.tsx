import { useCallback, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import {
  STAR_LADDER,
  computeNextMilestone,
  groupStarReasons,
  labelForStarReason,
  parseStarBreakdown,
  type StarBreakdown,
} from '../../lib/surprises'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { XP_PER_LEVEL, xpProgress } from '../../lib/world'

async function fetchStarBreakdown(): Promise<StarBreakdown> {
  const { data, error } = await supabase.rpc('get_star_breakdown')
  if (error) throw error
  const parsed = parseStarBreakdown(data)
  if (!parsed) throw new Error('Could not read star breakdown')
  return parsed
}

export function StarsTab() {
  const { profile, other } = useAuth()
  const { data: corner } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
  const meName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'Your love')
  const petName = corner?.pet?.name?.trim() || 'Biscuit'
  const [showAllRecent, setShowAllRecent] = useState(false)

  const load = useLoad(
    useCallback(() => fetchStarBreakdown(), []),
    `stars|${profile?.id ?? ''}`,
  )
  useRealtimeTables(['star_ledger'], load.reload)

  if (load.loading && !load.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading stars">
        <div className="skeleton-pulse h-40 rounded-card bg-card" />
        <div className="skeleton-pulse h-32 rounded-card bg-card" />
      </div>
    )
  }

  if (load.failed && !load.data) {
    return <LoadError onRetry={() => void load.reload()} />
  }

  const bd = load.data
  if (!bd) return null

  const xp = xpProgress(corner?.pet?.xp ?? bd.total)
  const milestone = computeNextMilestone(bd.total)
  const groups = groupStarReasons(bd.byReason)
  const maxGroupStars = Math.max(1, ...groups.map((g) => g.total))

  const visibleRecent = showAllRecent ? bd.recent : bd.recent.slice(0, 10)

  return (
    <div className="flex flex-col gap-4">
      <section className="card surprise-star-hero grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_1fr] lg:items-center">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Our shared star jar</p>
              <h2 className="mt-1 flex items-baseline gap-2 font-heading text-4xl font-bold text-ink">
                <span aria-hidden="true">⭐</span>
                <span>{bd.total.toLocaleString()}</span>
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                +{bd.todayEarned} earned today together · stars only grow {petName} and unlock sweet keepsakes automatically.
              </p>
            </div>
            <span className="pet-star-pill rounded-full px-3 py-1.5 font-heading text-xs font-semibold">
              Pet Level {xp.level}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{petName}&apos;s XP progress</span>
              <span>
                {xp.currentInLevel} / {XP_PER_LEVEL} XP to Level {xp.level + 1}
              </span>
            </div>
            <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full" role="progressbar" aria-valuenow={xp.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Pet XP progress">
              <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${xp.pct}%` }} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-bg p-3.5">
            <p className="text-xs font-semibold text-ink-soft">{meName}</p>
            <p className="mt-0.5 font-heading text-xl font-semibold text-ink">{bd.myTotal.toLocaleString()} ⭐</p>
          </div>
          <div className="rounded-2xl bg-bg p-3.5">
            <p className="text-xs font-semibold text-ink-soft">{otherName}</p>
            <p className="mt-0.5 font-heading text-xl font-semibold text-ink">{bd.otherTotal.toLocaleString()} ⭐</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        <section className="card flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-lg font-semibold">Star Milestone Ladder</h3>
            {milestone.next ? (
              <span className="text-xs font-semibold text-ink-soft">{milestone.remaining} ⭐ left</span>
            ) : (
              <span className="text-xs font-semibold text-primary">All reached! ✨</span>
            )}
          </div>
          <ul className="flex flex-col gap-2.5">
            {STAR_LADDER.map((step) => {
              const reached = bd.total >= step.stars
              const stepPct = Math.max(0, Math.min(100, Math.round((bd.total / step.stars) * 100)))
              return (
                <li
                  key={step.stars}
                  className={`flex flex-col gap-1.5 rounded-2xl p-3 ${reached ? 'bg-done' : 'bg-card2'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-heading text-sm font-semibold text-ink">
                      <span aria-hidden="true">{step.emoji}</span>
                      <span>{step.label}</span>
                    </span>
                    <span className="text-xs font-bold text-ink">
                      {reached ? 'Unlocked ✓' : `${step.stars.toLocaleString()} ⭐`}
                    </span>
                  </div>
                  <p className="text-xs text-ink-soft">{step.rewardHint}</p>
                  {!reached && (
                    <div className="pet-meter-track h-1.5 w-full overflow-hidden rounded-full">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${stepPct}%` }} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        <div className="flex flex-col gap-4">
          <section className="card flex flex-col gap-3">
            <h3 className="font-heading text-lg font-semibold">Where our stars came from</h3>
            {groups.length === 0 ? (
              <EmptyState title="Ready to twinkle" bare>
                Check in with a mood orb, daily selfie, sweet note, or Daily Surprise Box to collect your very first stars.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {groups.map((g) => (
                  <li key={g.group} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-ink">{g.group}</span>
                      <span className="text-xs font-semibold text-ink-soft">
                        {g.total.toLocaleString()} ⭐ · {g.count}×
                      </span>
                    </div>
                    <div className="pet-meter-track h-2 w-full overflow-hidden rounded-full">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(6, Math.round((g.total / maxGroupStars) * 100))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-heading text-lg font-semibold">Recent star moments</h3>
              {bd.recent.length > 10 && (
                <button
                  type="button"
                  className="btn-soft !min-h-[44px] !px-3 text-xs"
                  onClick={() => setShowAllRecent((v) => !v)}
                >
                  {showAllRecent ? 'Show fewer' : `Show all ${bd.recent.length}`}
                </button>
              )}
            </div>
            {bd.recent.length === 0 ? (
              <p className="text-sm text-ink-soft">Your latest star sparkles will show up right here.</p>
            ) : (
              <ul className="divide-y divide-line">
                {visibleRecent.map((row) => {
                  const meta = labelForStarReason(row.reason)
                  const who = row.user_id === profile?.id ? meName : otherName
                  return (
                    <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span aria-hidden="true" className="text-lg">{meta.emoji}</span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{meta.label}</p>
                          <p className="text-xs text-ink-soft">
                            {who} · {formatShortDate(row.created_at, tz)}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-heading text-sm font-bold text-primary">+{row.amount} ⭐</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
