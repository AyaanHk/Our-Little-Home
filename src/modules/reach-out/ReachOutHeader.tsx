import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { seasonFor } from '../../lib/season'

const SEASON_GLYPH: Record<ReturnType<typeof seasonFor>, string> = {
  spring: '🌸',
  summer: '✨',
  autumn: '🍂',
  winter: '❄️',
}

/**
 * Cozy header strip shared across Reach Out tabs:
 * - #3 Warmth Jar counter (total feelings exchanged)
 * - #5 "You're both here ☁️" Realtime Presence glow
 * - #13 Seasonal drifting garnish (petals/leaves in day, fireflies in night; respects reduced motion)
 */
export function ReachOutHeader({ showJar = false }: { showJar?: boolean }) {
  const { profile } = useAuth()
  const { data, otherOnline } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
  const season = seasonFor(new Date(), tz)
  const glyph = SEASON_GLYPH[season]
  const totalHearts = data?.totalFeelingsCount ?? 0

  if (!showJar && !otherOnline) return null

  return (
    <div
      className={`seasonal-garnish-wrap relative overflow-hidden rounded-card bg-card2 px-4 py-3 ${
        otherOnline ? 'presence-glow' : ''
      }`}
    >
      <div className="seasonal-garnish pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="garnish-item garnish-day" style={{ left: '8%', animationDelay: '0s' }}>{glyph}</span>
        <span className="garnish-item garnish-day" style={{ left: '48%', animationDelay: '2.2s' }}>{glyph}</span>
        <span className="garnish-item garnish-day" style={{ left: '84%', animationDelay: '4.1s' }}>{glyph}</span>
        <span className="garnish-firefly" style={{ left: '18%', top: '30%', animationDelay: '0s' }} />
        <span className="garnish-firefly" style={{ left: '62%', top: '55%', animationDelay: '1.6s' }} />
        <span className="garnish-firefly" style={{ left: '86%', top: '28%', animationDelay: '3.1s' }} />
      </div>

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        {showJar ? (
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <span aria-hidden="true" className="text-lg">🫙</span>
            <span>
              Warmth jar: <strong>{totalHearts}</strong> {totalHearts === 1 ? 'little heart' : 'little hearts'}
            </span>
          </div>
        ) : (
          <span className="text-sm font-semibold text-ink">Connected right now</span>
        )}

        {otherOnline ? (
          <span
            role="status"
            data-presence="both-here"
            className="inline-flex items-center gap-1.5 rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink"
          >
            <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            you&apos;re both here ☁️
          </span>
        ) : (
          <span className="text-xs text-ink-soft">Always ready whenever you reach out</span>
        )}
      </div>
    </div>
  )
}
