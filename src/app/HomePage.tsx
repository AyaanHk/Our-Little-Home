import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useCornerData } from './CornerData'
import { MODULES } from './modules'
import { buildBadges } from '../lib/badges'
import { parseNotificationPrefs } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { supabase } from '../lib/supabase'
import { DayMilestoneBanner } from '../components/DayMilestoneBanner'
import { FirstMonthRecapCard } from '../components/FirstMonthRecapCard'
import { GoodnightCard } from '../components/GoodnightCard'
import { HoldHandsPill } from '../components/HoldHandsPill'
import { RightNow } from '../components/RightNow'
import { TodayRibbon } from '../components/TodayRibbon'
import { WhileYouWereAwayCard } from '../components/WhileYouWereAwayCard'
import { SkyHeader } from '../components/town/SkyHeader'
import { TownHero } from '../components/town/TownHero'
import { isGoodnightHours } from '../lib/romantic'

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
    <div className={`flex flex-col gap-4 pb-28 sm:gap-5 sm:pb-12 lg:pb-0 ${goodnightActive ? 'goodnight-dim' : ''}`}>
      {holdingTogether && <div className="hold-hands-aura" aria-hidden="true" />}
      <h1 className="sr-only">Home</h1>
      <SkyHeader />
      <TownHero />
      <HoldHandsPill />
      <DayMilestoneBanner />
      <GoodnightCard />
      <WhileYouWereAwayCard />
      <FirstMonthRecapCard dismissible />
      <TodayRibbon />

      {/* Phones: bubble cards. Bigger screens open places by tapping the buildings above. */}
      <section aria-label="Places in our corner" className="home-places-grid grid grid-cols-2 gap-3 sm:gap-4 md:hidden">
        {places.map((m, i) => {
          const isOrphan = i === places.length - 1 && places.length % 2 === 1
          return (
            <Link
              key={m.id}
              to={m.path}
              className={`card relative flex !p-4 transition-transform active:scale-95 sm:!p-5 ${
                isOrphan
                  ? 'col-span-2 min-h-[76px] flex-row items-center gap-3.5 sm:col-span-1 sm:min-h-[120px] sm:flex-col sm:items-start sm:gap-2'
                  : 'min-h-[112px] flex-col gap-2 sm:min-h-[120px]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl sm:h-12 sm:w-12 sm:text-2xl ${BADGE[i % BADGE.length]}`}
              >
                {m.emoji}
              </span>
              <span className="min-w-0 flex flex-col gap-0.5 sm:gap-1">
                <span className="font-heading text-base font-semibold leading-snug sm:text-lg sm:leading-tight">
                  {m.name}
                </span>
                <span className="text-xs leading-snug text-ink-soft sm:text-sm sm:leading-normal">{m.blurb}</span>
              </span>
              {badges[m.id] ? (
                <span className="absolute right-3 top-3 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary" aria-label={`${badges[m.id]} new`}>
                  {badges[m.id]}
                </span>
              ) : null}
            </Link>
          )
        })}
      </section>

      <div className={hasOnThisDay ? 'grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch' : 'flex flex-col gap-4'}>
        {hasOnThisDay && (
          <Link
            to={PATHS.onThisDay}
            data-testid="on-this-day-home-card"
            className="on-this-day-card card flex min-h-[68px] flex-col justify-between gap-3 !p-4 transition-transform active:scale-[0.99] sm:!p-6"
          >
            <div className="flex items-center justify-between gap-3">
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
            </div>
            {otdPreview && (
              <p className="line-clamp-2 rounded-2xl bg-bg px-3.5 py-2.5 font-hand text-2xl leading-snug text-ink">
                “{otdPreview}”
              </p>
            )}
          </Link>
        )}
        <RightNow />
      </div>
    </div>
  )
}
