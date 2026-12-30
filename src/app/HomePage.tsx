import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { ArrowRightIcon } from '../components/CuteIcons'
import { useCornerData } from './CornerData'
import { useToast } from './Toast'
import { MODULES } from './modules'
import { buildBadges } from '../lib/badges'
import { nextSpecialDate, nextVisit } from '../lib/dates'
import { preferredName } from '../lib/names'
import { parseNotificationPrefs } from '../lib/notifications'
import { PATHS } from '../lib/paths'
import { isGoodnightHours } from '../lib/romantic'
import { parseOnThisDayRows, pickHomeOnThisDayPreview } from '../lib/memories'
import { SignedImage } from '../components/SignedImage'
import { supabase } from '../lib/supabase'
import { useMinuteClock } from '../lib/useMinuteClock'
import { DayMilestoneBanner } from '../components/DayMilestoneBanner'
import { EveningNudgeCard } from '../components/EveningNudgeCard'
import { FirstMonthRecapCard } from '../components/FirstMonthRecapCard'
import { GoodnightCard } from '../components/GoodnightCard'
import { GoodnightRitualSheet } from '../components/GoodnightRitualSheet'
import { HoldHandsPill } from '../components/HoldHandsPill'
import { PetOnboardingCard } from '../components/PetOnboardingCard'
import { RightNow } from '../components/RightNow'
import { TodayRibbon } from '../components/TodayRibbon'
import { TouchTogetherSheet } from '../components/TouchTogetherSheet'
import { UsSidePanel } from '../components/UsSidePanel'
import { WhileYouWereAwayCard } from '../components/WhileYouWereAwayCard'
import { SkyHeader } from '../components/town/SkyHeader'
import { TownHero } from '../components/town/TownHero'

const BADGE = ['bg-blush', 'bg-lavender', 'bg-butter', 'bg-peach', 'bg-mint', 'bg-sky']

export function HomePage() {
  const { profile, other, settings } = useAuth()
  const { data, otherOnline, partnerHoldingHands, selfHoldingHands, refresh } = useCornerData()
  const { show } = useToast()
  const nowClock = useMinuteClock()
  const badges = profile ? buildBadges(data, profile.id) : {}

  const [touchOpen, setTouchOpen] = useState(false)
  const [ritualOpen, setRitualOpen] = useState(false)
  const [specialRows, setSpecialRows] = useState<Array<{ id: string; title: string; day: string; kind: 'birthday' | 'anniversary' | 'first' | 'visit' | 'holiday' | 'other'; repeats: boolean; emoji: string; end_day?: string | null; place?: string | null }>>([])

  const hasOnThisDay = (data?.onThisDayCount ?? 0) > 0
  const [otdPreview, setOtdPreview] = useState<{ snippet: string | null; photoPath: string | null; title: string | null } | null>(null)
  const otdDay = data?.day ?? ''
  const otdTz = profile?.timezone ?? 'UTC'
  const otherTz = other?.timezone ?? otdTz
  const tzDiffer = Boolean(other && otherTz && otherTz !== otdTz)
  const otherLabel = preferredName(other, 'Your love')
  const goodnightHours = parseNotificationPrefs(profile?.notification_prefs).goodnightHours
  const goodnightActive = isGoodnightHours(otdTz, nowClock, goodnightHours)
  const holdingTogether = otherOnline && selfHoldingHands && partnerHoldingHands
  const places = MODULES.filter((m) => m.id !== 'settings')

  // R-13: 11:11 pup wish moment
  const localHHMM = new Intl.DateTimeFormat('en-GB', { timeZone: otdTz, hour: '2-digit', minute: '2-digit', hour12: false }).format(nowClock)
  const is1111 = localHHMM === '11:11' || localHHMM === '23:11'

  // R-03: Moods that answer back & matching moods
  const myMood = profile ? data?.moods.find((m) => m.author_id === profile.id) : undefined
  const partnerMood = other ? data?.moods.find((m) => m.author_id === other.id) : undefined
  const partnerNeedsCare = Boolean(
    partnerMood &&
      (partnerMood.orb_color === 'blue' ||
        partnerMood.orb_color === 'wobbly' ||
        partnerMood.orb_color === 'sleepy' ||
        (typeof partnerMood.battery === 'number' && partnerMood.battery < 30)),
  )
  const matchingMood = Boolean(myMood?.orb_color && partnerMood?.orb_color && myMood.orb_color === partnerMood.orb_color)

  // N-01 & N-02: load special dates safely for Home chip & Next Visit countdown
  useEffect(() => {
    if (!profile?.id) return
    let alive = true
    const q = supabase.from('special_dates')
    if (typeof q?.select !== 'function') return
    void Promise.resolve(q.select('id, title, day, kind, repeats, emoji, end_day, place').limit(60))
      .then((res) => {
        if (!alive || res.error || !Array.isArray(res.data)) return
        setSpecialRows(res.data as typeof specialRows)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [profile?.id])

  const upcomingDate = otdDay && specialRows.length > 0 ? nextSpecialDate(specialRows, otdDay) : null
  const upcomingVisit = otdDay && specialRows.length > 0 ? nextVisit(specialRows, otdDay) : null
  const showDualClocks = Boolean(tzDiffer || upcomingVisit)
  const isValentinesWeek = otdDay ? otdDay.slice(5, 7) === '02' && Number(otdDay.slice(8, 10)) >= 7 && Number(otdDay.slice(8, 10)) <= 14 : false
  const isNye = otdDay ? otdDay.slice(5, 10) === '12-31' : false

  useEffect(() => {
    if (!hasOnThisDay || !otdDay) {
      setOtdPreview(null)
      return
    }
    let alive = true
    void (async () => {
      try {
        const res = await supabase.rpc('on_this_day_memories', { p_day: otdDay, p_tz: otdTz })
        if (!alive || res.error || !Array.isArray(res.data)) return
        const items = parseOnThisDayRows(res.data, otdDay)
        setOtdPreview(pickHomeOnThisDayPreview(items))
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
      {/* R-08 & R-07 quick cozy actions bar */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn-soft !min-h-[38px] !px-3.5 text-xs font-semibold" onClick={() => setTouchOpen(true)}>
          Touch through screen 💞
        </button>
        {goodnightActive && (
          <button type="button" className="btn-soft !min-h-[38px] !px-3.5 text-xs font-semibold" onClick={() => setRitualOpen(true)}>
            Tuck {otherLabel} in 🌙
          </button>
        )}
        {upcomingDate && (
          <Link to="/memories/our-dates" className="rounded-full bg-card2 px-3 py-1.5 text-xs font-semibold text-ink">
            {upcomingDate.date.emoji} {upcomingDate.date.title} {upcomingDate.sleeps === 0 ? 'today!' : `in ${upcomingDate.sleeps} ${upcomingDate.sleeps === 1 ? 'sleep' : 'sleeps'}`}
          </Link>
        )}
      </div>

      {/* N-02: Next Visit countdown + dual clocks (only when visit exists or timezones differ per D-1) */}
      {(upcomingVisit || showDualClocks) && (
        <section className="card flex flex-col gap-2 !py-3.5" aria-label="Next visit and clocks">
          {upcomingVisit && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-heading text-base font-semibold text-ink">
                  {upcomingVisit.during
                    ? 'Together right now 🥹'
                    : `${upcomingVisit.sleeps} ${upcomingVisit.sleeps === 1 ? 'sleep' : 'sleeps'} until I can hug you`}
                </p>
                {upcomingVisit.visit.place && (
                  <p className="text-xs text-ink-soft">✈️ {upcomingVisit.visit.place}</p>
                )}
              </div>
              <span aria-hidden="true" className="text-xs font-semibold tracking-widest text-primary">🏡 · · ✈️ · · 🏡</span>
            </div>
          )}
          {tzDiffer && (
            <div className="flex flex-wrap gap-3 text-xs text-ink-soft">
              <span>
                You: <strong className="text-ink">{new Intl.DateTimeFormat('en-US', { timeZone: otdTz, hour: 'numeric', minute: '2-digit' }).format(nowClock)}</strong>
              </span>
              <span>
                {otherLabel}: <strong className="text-ink">{new Intl.DateTimeFormat('en-US', { timeZone: otherTz, hour: 'numeric', minute: '2-digit' }).format(nowClock)}</strong>
              </span>
            </div>
          )}
        </section>
      )}

      {/* R-03: Gentle care prompt & matching mood celebration */}
      {partnerNeedsCare && other && (
        <div className="card flex flex-wrap items-center justify-between gap-2 bg-paper-tint !py-3">
          <p className="text-sm font-semibold text-ink">
            {otherLabel} is having a soft day. Send a forehead kiss?
          </p>
          <button
            type="button"
            className="btn-primary !min-h-[38px] !px-4 text-xs"
            onClick={() => {
              void supabase
                .from('feelings')
                .insert({ to_id: other.id, type: 'forehead-kiss' })
                .then(({ error }) => {
                  if (!error) {
                    show({ message: `Sent a forehead kiss to ${otherLabel} 😘` })
                    void refresh()
                  }
                })
            }}
          >
            Send forehead kiss 😘
          </button>
        </div>
      )}
      {matchingMood && myMood?.orb_color && (
        <p className="rounded-full bg-blush px-4 py-2 text-center text-xs font-semibold text-ink">
          You&apos;re both feeling {myMood.orb_color} today 💞
        </p>
      )}

      {/* R-06: Valentine's Post Office & NYE banners */}
      {isValentinesWeek && (
        <Link to={PATHS.mailbox} className="card bg-paper-tint text-center text-sm font-semibold text-primary">
          💝 Valentine&apos;s Post Office is open! Seal a love letter for February 14.
        </Link>
      )}
      {isNye && (
        <Link to={PATHS.yearInReview} className="group card inline-flex items-center justify-center gap-1.5 bg-card2 text-center text-sm font-semibold text-ink">
          <span>🎆 Happy New Year&apos;s Eve! Open our Year in Review story together</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}

      {/* R-13: 11:11 pup wish moment */}
      {is1111 && (
        <Link to={PATHS.addNote} className="group card inline-flex items-center justify-center gap-1.5 bg-butter text-center text-sm font-semibold text-ink">
          <span>✨ It&apos;s 11:11! {settings?.pet_name?.trim() || 'Biscuit'} says make a wish</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}

      <TouchTogetherSheet open={touchOpen} onClose={() => setTouchOpen(false)} />
      <GoodnightRitualSheet open={ritualOpen} onClose={() => setRitualOpen(false)} onTucked={() => void refresh()} />
      {/* UI-05: Us row shown horizontally under the town on wide desktop Home */}
      <div className="hidden xl:block">
        <UsSidePanel horizontal />
      </div>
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
            className="group on-this-day-card card flex min-h-[68px] flex-col justify-between gap-3 transition-transform active:scale-[0.99]"
          >
            {(otdPreview?.snippet || otdPreview?.photoPath) && (
              <div className="flex items-center gap-3 rounded-2xl bg-bg p-3">
                {otdPreview.photoPath && (
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 border-paper bg-paper-tint shadow-soft">
                    <SignedImage
                      bucket="memories"
                      path={otdPreview.photoPath}
                      alt={otdPreview.title || 'Memory polaroid'}
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                {otdPreview.snippet && (
                  <p className="line-clamp-2 font-hand text-2xl leading-snug text-ink">
                    “{otdPreview.snippet}”
                  </p>
                )}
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
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-bg px-3 py-1.5 text-sm font-semibold text-primary">
                <span>Look back</span>
                <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </Link>
        )}

        {/* Phones & touch tablets (<1024px): labelled 3x3 grid. Desktop uses the illustrated town buildings above. */}
        <section aria-label="Places in our corner" className="mt-2 flex flex-col gap-2.5 lg:hidden">
          <h2 className="font-heading text-lg font-semibold text-ink">Our places</h2>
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
