import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import {
  BADGES,
  groupBadges,
  type BadgeDef,
  type BadgeEarnedRow,
} from '../../lib/surprises'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

type FilterId = 'all' | 'earned' | 'locked'

async function fetchBadges(runSync: boolean): Promise<BadgeEarnedRow[]> {
  if (runSync) {
    try {
      const sync = await supabase.rpc('sync_rewards')
      if (!sync.error && sync.data && typeof sync.data === 'object') {
        const raw = (sync.data as { badges?: unknown }).badges
        if (Array.isArray(raw)) return raw as BadgeEarnedRow[]
      }
    } catch {
      // Fall back to direct SELECT on badges_earned if sync_rewards is not deployed yet.
    }
  }
  const { data, error } = await supabase
    .from('badges_earned')
    .select('id, badge_key, earned_at')
    .order('earned_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as BadgeEarnedRow[]
}

export function BadgesTab() {
  const { profile } = useAuth()
  const { refresh: refreshCorner } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
  const [filter, setFilter] = useState<FilterId>('all')
  const [selected, setSelected] = useState<(BadgeDef & { earnedAt?: string }) | null>(null)
  const syncedOnceRef = useRef(false)
  const prevEarnedCountRef = useRef<number | null>(null)

  const load = useLoad(
    useCallback(() => {
      const shouldSync = !syncedOnceRef.current
      syncedOnceRef.current = true
      return fetchBadges(shouldSync)
    }, []),
    `badges|${profile?.id ?? ''}`,
  )
  useRealtimeTables(['badges_earned'], load.reload)

  const earnedCount = load.data ? groupBadges(load.data).earned.length : null
  useEffect(() => {
    if (earnedCount === null) return
    if (prevEarnedCountRef.current !== null && earnedCount > prevEarnedCountRef.current) {
      void refreshCorner()
    }
    prevEarnedCountRef.current = earnedCount
  }, [earnedCount, refreshCorner])

  if (load.loading && !load.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading badges">
        <div className="skeleton-pulse h-24 rounded-card bg-card" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          <div className="skeleton-pulse h-32 rounded-card bg-card" />
          <div className="skeleton-pulse h-32 rounded-card bg-card" />
        </div>
      </div>
    )
  }

  if (load.failed && !load.data) {
    return <LoadError onRetry={() => void load.reload()} />
  }

  const grouped = groupBadges(load.data ?? [])
  const pct = Math.round((grouped.earned.length / Math.max(1, BADGES.length)) * 100)
  const visible: (BadgeDef & { earnedAt?: string })[] =
    filter === 'earned'
      ? grouped.earned
      : filter === 'locked'
        ? grouped.locked
        : [...grouped.earned, ...grouped.locked]

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold">Our Badge Shelf</h2>
            <p className="text-sm text-ink-soft">Sweet keepsake medallions earned together across every corner.</p>
          </div>
          <span className="rounded-full bg-card2 px-3 py-1 font-heading text-sm font-bold text-ink">
            {grouped.earned.length} / {BADGES.length} badges earned
          </span>
        </div>
        <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Badges earned progress">
          <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:gap-2" role="group" aria-label="Filter badges">
          {(
            [
              { id: 'all', label: `All (${BADGES.length})` },
              { id: 'earned', label: `Earned (${grouped.earned.length})` },
              { id: 'locked', label: `Still to find (${grouped.locked.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`pill-tab shrink-0 !min-h-[44px] !px-3 sm:!px-4 ${
                filter === item.id ? 'bg-primary text-on-primary shadow-soft' : 'bg-card2'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {visible.length === 0 ? (
        <div className="card text-center text-sm text-ink-soft">
          {filter === 'earned'
            ? 'Your first badge is just around the corner — keep checking in together! 💗'
            : 'Every single badge is unlocked — you two are unstoppable! ✨'}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {visible.map((badge) => {
            const isEarned = Boolean(badge.earnedAt)
            return (
              <li key={badge.key} className="flex">
                <button
                  type="button"
                  onClick={() => {
                    playSoftSound('pop')
                    setSelected(badge)
                  }}
                  className={`badge-medallion h-full w-full justify-between ${
                    isEarned ? 'badge-medallion-earned' : 'badge-medallion-locked'
                  }`}
                >
                  <span aria-hidden="true" className="text-3xl">{isEarned ? badge.emoji : '🔒'}</span>
                  <span className="font-heading text-sm font-semibold leading-tight text-ink">{badge.title}</span>
                  <span className="text-[11px] font-semibold text-ink-soft">
                    {isEarned && badge.earnedAt ? `Earned ${formatShortDate(badge.earnedAt, tz)}` : 'Still ours to find ✨'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.title : ''}
        placement="center"
        autoFocusField={false}
      >
        {selected && (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className={selected.earnedAt ? 'badge-earned-halo' : 'inline-flex h-16 w-16 items-center justify-center rounded-full bg-card2'}>
              <span aria-hidden="true" className="text-4xl">{selected.earnedAt ? selected.emoji : '🔒'}</span>
            </div>
            <p className="text-sm leading-relaxed text-ink">{selected.description}</p>
            <div className={`w-full rounded-2xl p-3 text-sm ${selected.earnedAt ? 'bg-done' : 'bg-card2'}`}>
              {selected.earnedAt ? (
                <p className="font-hand text-2xl text-ink">
                  Earned together on {formatShortDate(selected.earnedAt, tz)} ✨
                </p>
              ) : (
                <p className="text-ink-soft">
                  <strong className="text-ink">How to unlock:</strong> {selected.howToEarn}
                </p>
              )}
            </div>
            <button type="button" onClick={() => setSelected(null)} className="btn-primary self-end">
              Close
            </button>
          </div>
        )}
      </Sheet>
    </div>
  )
}
