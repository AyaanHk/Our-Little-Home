import { useCallback, useRef, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { findModule } from '../../app/modules'
import { buildBadges } from '../../lib/badges'
import { seasonFor } from '../../lib/season'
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
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'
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
  return {
    state: pupStateFor(tz, done, new Date(), petSleepy),
    carrying,
    name: data?.pet?.name ?? 'Biscuit',
    season: seasonFor(new Date(), tz),
    accessories: data?.pet?.accessories ?? [],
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
      className="town-hero town-sky relative isolate hidden w-full overflow-hidden rounded-bubble shadow-soft md:block"
      style={{ aspectRatio: `${W} / ${600}` }}
      onPointerMove={onMove}
      onPointerLeave={() => frame.current?.style.setProperty('--px', '0')}
    >
      <div className="layer" style={layerStyle(0.4)}><SkyArt /></div>
      <div className="layer" style={layerStyle(0.8)}><HillsArt /></div>
      <div className="layer" style={layerStyle(1.2)}><GroundArt /></div>
      <div className="layer" style={layerStyle(1.2)}><BuildingsArt /></div>
      <Particles season={pup.season} />
      <div className="layer layer-fit" style={layerStyle(1.2)}>
        <span className="pup-thought-bubble pup-thought-hero" aria-label={`${pup.name}'s thought`}>
          {pup.name}: {thought}
        </span>
        <Wanderer state={pup.state} name={pup.name} carrying={pup.carrying} accessories={pup.accessories} />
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
                {m.emoji} {m.name}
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
