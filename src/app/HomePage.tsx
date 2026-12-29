import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useCornerData } from './CornerData'
import { MODULES } from './modules'
import { buildBadges } from '../lib/badges'
import { parseNotificationPrefs } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { isGoodnightHours } from '../lib/romantic'
import { supabase } from '../lib/supabase'
import { DayMilestoneBanner } from '../components/DayMilestoneBanner'
import { EveningNudgeCard } from '../components/EveningNudgeCard'
import { FirstMonthRecapCard } from '../components/FirstMonthRecapCard'
import { GoodnightCard } from '../components/GoodnightCard'
import { HoldHandsPill } from '../components/HoldHandsPill'
import { PetOnboardingCard } from '../components/PetOnboardingCard'
import { RightNow } from '../components/RightNow'
import { TodayRibbon } from '../components/TodayRibbon'
import { WhileYouWereAwayCard } from '../components/WhileYouWereAwayCard'
import { SkyHeader } from '../components/town/SkyHeader'
import { TownHero } from '../components/town/TownHero'

const BADGE = ['bg-blush', 'bg-lavender', 'bg-butter', 'bg-peach', 'bg-mint', 'bg-sky']

export function HomePage() {
  const { profile } = useAuth()
  const { data, otherOnline, partnerHoldingHands, selfHoldingHands } = useCornerData()
  const badges = profile ? buildBadges(data, profile.id) : {}

  const hasOnThisDay = (data?.onThisDayCount ?? 0) > 0
  const [otdPreview, setOtdPreview] = useState<string | null>(null)
  const otdDay = data?.day ?? ''
  const otdTz = profile?.timezone ?? 'UTC'
  const goodnightHours = parseNotificationPrefs(profile?.notification_prefs).goodnightHours
  const goodnightActive = isGoodnightHours(otdTz, new Date(), goodnightHours)
  const holdingTogether = otherOnline && selfHoldingHands && partnerHoldingHands
  const places = MODULES.filter((m) => m.id !== 'settings')

  useEffect(() => {
    if (!hasOnThisDay || !otdDay) {
      setOtdPreview(null)
      return
    }
    let alive = true
    void (async () => {
      try {
        const res = await supabase.rpc('on_this_day_memories', { p_day: otdDay, p_tz: otdTz })
        if (!alive || res.error || !res.data || typeof res.data !== 'object') return
        const raw = res.data as { notes?: Array<{ body?: string }>; timeline?: Array<{ title?: string; description?: string }> }
        const firstNote = raw.notes?.find((n) => typeof n.body === 'string' && n.body.trim())?.body?.trim()
        const firstTl = raw.timeline?.find((t) => typeof t.title === 'string' && t.title.trim())
        const snippet = firstNote || firstTl?.description?.trim() || firstTl?.title?.trim() || null
        setOtdPreview(snippet ? snippet.split('\n')[0].slice(0, 120) : null)
      } catch {
        // Silent fallback: card still shows count cleanly.
      }
    })()
    return () => {
      alive = false
    }
  }, [hasOnThisDay, otdDay, otdTz])

  return (
    <div className={`flex flex-col gap-4 sm:gap-5 ${goodnightActive ? 'goodnight-dim' : ''}`}>
      {holdingTogether && <div className="hold-hands-aura" aria-hidden="true" />}
      <h1 className="sr-only">Home</h1>
      <SkyHeader />
      <TownHero />
      <HoldHandsPill />
      <div className="home-moment">
        <PetOnboardingCard />
        <DayMilestoneBanner />
        <GoodnightCard />
        <EveningNudgeCard />
        <FirstMonthRecapCard dismissible />
      </div>
      <TodayRibbon />
      <WhileYouWereAwayCard />

      <div className={hasOnThisDay ? 'grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch' : 'flex flex-col gap-4'}>
        {hasOnThisDay && (
          <Link
            to={PATHS.onThisDay}
            data-testid="on-this-day-home-card"
            className="on-this-day-card card flex min-h-[68px] flex-col justify-between gap-3 transition-transform active:scale-[0.99]"
          >
            {otdPreview && (
              <div className="rounded-2xl bg-bg px-3.5 py-2.5">
                <p className="line-clamp-2 font-hand text-2xl leading-snug text-ink">
                  “{otdPreview}”
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-peach text-xl"
                >
                  🌅
                </span>
                <div className="min-w-0">
                  <p className="font-heading text-base font-semibold leading-tight text-ink">On This Day</p>
                  <p className="text-sm text-ink-soft">
                    {(data?.onThisDayCount ?? 0) === 1
                      ? '1 memory from earlier'
                      : `${data?.onThisDayCount} memories from earlier`}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-bg px-3 py-1.5 text-sm font-semibold text-primary">
                Look back →
              </span>
            </div>
          </Link>
        )}

        {/* Phones & touch tablets (<1024px): labelled 3x3 grid. Desktop uses the illustrated town buildings above. */}
        <section aria-label="Places in our corner" className="mt-2 flex flex-col gap-2.5 lg:hidden">
          <h2 className="font-heading text-lg font-semibold text-ink">our places</h2>
          <div className="home-places-grid grid grid-cols-3 gap-2.5">
            {places.map((m, i) => {
              const count = badges[m.id] ?? 0
              return (
                <Link
                  key={m.id}
                  to={m.path}
                  aria-label={`${m.shortName ?? m.name}: ${m.blurb}${count ? ` (${count} new)` : ''}`}
                  className="today-chip-open relative flex min-h-[100px] flex-col items-center justify-center gap-2 rounded-2xl bg-card p-3 text-center transition-transform active:scale-95"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl ${BADGE[i % BADGE.length]}`}
                  >
                    {m.emoji}
                  </span>
                  <span className="font-heading text-sm font-semibold leading-tight text-ink">
                    {m.shortName ?? m.name}
                  </span>
                  {count > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary"
                    >
                      {count}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>
        </section>

        <RightNow limit={3} />
      </div>
    </div>
  )
}
