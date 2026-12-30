import { useCallback, useRef, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { findModule } from '../../app/modules'
import { buildBadges } from '../../lib/badges'
import { anniversaryBannerForDay } from '../../lib/memories'
import { parseNotificationPrefs } from '../../lib/notifications'
import { dayPartFor, goodnightNightDayFor } from '../../lib/romantic'
import { seasonFor } from '../../lib/season'
import { todayIn } from '../../lib/time'
import { allDone, buildChips, pupStateFor, pupThoughtFor } from '../../lib/today'
import { effectivePetStats } from '../../lib/world'
import { BuildingsArt, GroundArt, HillsArt, SkyArt, TOWN_BUILDINGS } from './art'
import { Particles } from './Particles'
import { Wanderer } from './Wanderer'

const W = 1600
const H = 600
const layerStyle = (k: number) => ({ '--k': k }) as CSSProperties

/** Where the puppy is right now, shared by the town (desktop) and the sky header (phones). */
export function usePup() {
  const { profile, other, settings } = useAuth()
  const { data } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
  const now = new Date()
  const todayStr = data?.day ?? todayIn(tz, now)
  const done = profile ? allDone(buildChips(data, profile.id, other?.id ?? null, tz)) : false
  const petSleepy = data?.pet
    ? effectivePetStats({
        fullness: data.pet.fullness,
        happiness: data.pet.happiness,
        sleepiness: data.pet.sleepiness,
        last_fed_at: data.pet.last_fed_at,
        last_pet_at: data.pet.last_pet_at ?? null,
        last_played_at: data.pet.last_played_at ?? null,
      }).mood === 'sleepy'
    : false
  const hasUnlistenedVoice = Boolean(data?.recentVoiceNotes?.some((v) => !v.listened_at))
  const carrying = Boolean(
    (data?.lettersWaiting ?? 0) > 0 || (data?.feelingsUnseen ?? 0) > 0 || hasUnlistenedVoice,
  )
  const partnerTz = other?.timezone ?? tz
  const sky = dayPartFor(tz, now)
  const partnerSky = dayPartFor(partnerTz, now)
  const dualSky = partnerTz !== tz && partnerSky !== sky
  const isAnniversary = settings?.start_date
    ? anniversaryBannerForDay(settings.start_date, todayStr)?.kind === 'anniversary'
    : false
  const goodnightHours = parseNotificationPrefs(profile?.notification_prefs).goodnightHours
  const nightDay = goodnightNightDayFor(tz, now, goodnightHours)
  const tucks = data?.goodnightTucks ?? []
  const bothTuckedIn = Boolean(
    profile &&
      other &&
      tucks.some((t) => t.night_day === nightDay && t.from_id === profile.id) &&
      tucks.some((t) => t.night_day === nightDay && t.from_id === other.id),
  )
  return {
    state: bothTuckedIn ? ('sleep' as const) : pupStateFor(tz, done, now, petSleepy),
    carrying,
    name: data?.pet?.name ?? 'Biscuit',
    season: seasonFor(now, tz),
    accessories: data?.pet?.accessories ?? [],
    sky,
    partnerSky,
    dualSky,
    isAnniversary,
    bothTuckedIn,
  }
}

/** The illustrated town (tablet and desktop). Every building opens its module. */
export function TownHero() {
  const { profile } = useAuth()
  const { data } = useCornerData()
  const pup = usePup()
  const frame = useRef<HTMLElement>(null)
  const raf = useRef(0)
  const badges = profile ? buildBadges(data, profile.id) : {}
  const thought = pupThoughtFor(data, profile?.timezone ?? 'UTC')

  const onMove = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const el = frame.current
    if (!el) return
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect()
      el.style.setProperty('--px', String(((e.clientX - r.left) / r.width - 0.5) * -2))
    })
  }, [])

  return (
    <section
      ref={frame}
      aria-label="Our little town"
      data-sky={pup.sky}
      data-partner-sky={pup.dualSky ? pup.partnerSky : undefined}
      className="town-hero town-sky relative isolate hidden w-full overflow-hidden rounded-bubble shadow-soft md:block"
      style={{ aspectRatio: `${W} / ${600}` }}
      onPointerMove={onMove}
      onPointerLeave={() => frame.current?.style.setProperty('--px', '0')}
    >
      <div className="layer" style={layerStyle(0.4)}><SkyArt /></div>
      <div className="layer" style={layerStyle(0.8)}><HillsArt /></div>
      <div className="layer" style={layerStyle(1.2)}><GroundArt /></div>
      <div className="layer" style={layerStyle(1.2)}><BuildingsArt /></div>
      <Particles season={pup.season} hearts={pup.isAnniversary} />
      <div className="layer layer-fit" style={layerStyle(1.2)}>
        <Wanderer
          state={pup.state}
          name={pup.name}
          carrying={pup.carrying}
          accessories={pup.accessories}
          partyHat={pup.isAnniversary}
          twoBlankets={pup.bothTuckedIn}
          thought={thought}
        />
        {TOWN_BUILDINGS.map(({ id, box }) => {
          const m = findModule(id)
          if (!m) return null
          const count = badges[id] ?? 0
          const centre = (box.x + box.w / 2) / W
          const align = centre < 0.16 ? 'tip-left' : centre > 0.88 ? 'tip-right' : ''
          return (
            <Link
              key={id}
              to={m.path}
              className={`bldg ${align} ${box.y < 120 ? 'tip-below' : ''}`}
              style={{ left: `${(box.x / W) * 100}%`, top: `${(box.y / H) * 100}%`, width: `${(box.w / W) * 100}%`, height: `${(box.h / H) * 100}%` }}
              aria-label={`${m.name}: ${m.blurb}${count ? ` (${count} new)` : ''}`}
            >
              <span className="tip rounded-full bg-card px-3 py-1 font-heading text-sm font-medium text-ink shadow-soft">
                <span aria-hidden="true">{m.emoji}</span> {m.name}
              </span>
              {count > 0 && (
                <span aria-hidden="true" className="absolute -right-1 top-0 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary shadow-soft">
                  {count}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </section>
  )
}
