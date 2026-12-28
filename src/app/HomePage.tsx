import { Link } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useCornerData } from './CornerData'
import { MODULES } from './modules'
import { buildBadges } from '../lib/badges'
import { PATHS } from '../lib/paths'
import { DayMilestoneBanner } from '../components/DayMilestoneBanner'
import { RightNow } from '../components/RightNow'
import { TodayRibbon } from '../components/TodayRibbon'
import { SkyHeader } from '../components/town/SkyHeader'
import { TownHero } from '../components/town/TownHero'

const BADGE = ['bg-blush', 'bg-lavender', 'bg-butter', 'bg-peach', 'bg-mint', 'bg-sky']

export function HomePage() {
  const { profile } = useAuth()
  const { data } = useCornerData()
  const badges = profile ? buildBadges(data, profile.id) : {}

  const hasOnThisDay = (data?.onThisDayCount ?? 0) > 0

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Home</h1>
      <SkyHeader />
      <TownHero />
      <DayMilestoneBanner />
      <TodayRibbon />

      {/* Phones: bubble cards. Bigger screens open places by tapping the buildings above. */}
      <section aria-label="Places in our corner" className="home-places-grid grid grid-cols-2 gap-3 md:hidden">
        {MODULES.filter((m) => m.id !== 'settings').map((m, i) => (
          <Link key={m.id} to={m.path} className="card relative flex min-h-[120px] flex-col gap-2 transition-transform active:scale-95">
            <span aria-hidden="true" className={`flex h-12 w-12 items-center justify-center rounded-full text-2xl ${BADGE[i % BADGE.length]}`}>{m.emoji}</span>
            <span className="font-heading text-lg font-semibold leading-tight">{m.name}</span>
            <span className="text-sm text-ink-soft">{m.blurb}</span>
            {badges[m.id] ? (
              <span className="absolute right-3 top-3 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary" aria-label={`${badges[m.id]} new`}>
                {badges[m.id]}
              </span>
            ) : null}
          </Link>
        ))}
      </section>

      <div className={hasOnThisDay ? 'grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch' : 'flex flex-col gap-4'}>
        {hasOnThisDay && (
          <Link
            to={PATHS.onThisDay}
            data-testid="on-this-day-home-card"
            className="on-this-day-card card flex min-h-[68px] items-center justify-between gap-3 transition-transform active:scale-[0.99]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-peach text-2xl"
              >
                🌅
              </span>
              <div className="min-w-0">
                <p className="font-heading text-lg font-semibold leading-tight text-ink">On This Day</p>
                <p className="text-sm text-ink-soft">
                  {(data?.onThisDayCount ?? 0) === 1
                    ? '1 memory from an earlier month or year'
                    : `${data?.onThisDayCount} memories from earlier months or years`}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-bg px-3 py-1.5 text-sm font-semibold text-primary">
              Look back →
            </span>
          </Link>
        )}
        <RightNow />
      </div>
    </div>
  )
}
