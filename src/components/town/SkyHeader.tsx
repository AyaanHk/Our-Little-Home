import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { preferredName } from '../../lib/names'
import { daysOfUs, greetingEmojiFor, greetingFor } from '../../lib/time'
import { pupThoughtFor } from '../../lib/today'
import { GroundArt, HillsArt, SkyArt } from './art'
import { Particles } from './Particles'
import { Wanderer } from './Wanderer'
import { usePup } from './TownHero'

/** The phone version of the town: a little sky with the puppy, the greeting and the days-of-us count. */
export function SkyHeader() {
  const { profile, settings } = useAuth()
  const { data } = useCornerData()
  const pup = usePup()
  const tz = profile?.timezone ?? 'UTC'
  const days = settings?.start_date ? daysOfUs(settings.start_date, tz) : null
  const thought = pupThoughtFor(data, tz)

  return (
    <section
      aria-label="Welcome"
      data-sky={pup.sky}
      data-partner-sky={pup.dualSky ? pup.partnerSky : undefined}
      className="sky-header town-sky relative isolate h-[192px] w-full overflow-hidden rounded-bubble md:hidden"
    >
      <SkyArt slice />
      <HillsArt slice />
      <GroundArt slice />
      <Particles season={pup.season} count={12} hearts={pup.isAnniversary} className="sky-header-particles" />
      <div className="sky-header-inner absolute inset-0 flex flex-col justify-start p-4 pb-5 sm:p-5">
        <p className="max-w-[62%] font-heading text-xl font-semibold leading-snug text-ink sm:max-w-[64%] sm:text-2xl sm:leading-tight">
          {greetingFor(tz)},{' '}
          <span className="whitespace-nowrap">
            {preferredName(profile, '')}{' '}
            <span aria-hidden="true">{greetingEmojiFor(tz)}</span>
          </span>
        </p>
        <p className="max-w-[62%] font-hand text-[28px] leading-tight text-ink sm:max-w-[64%]">
          {days && days > 0 ? `day ${days} of us` : 'our little home together'}
        </p>
        <p className="pup-thought-bubble mt-2 max-w-[62%] sm:max-w-[64%]" aria-label={`${pup.name}'s thought`}>
          {thought}
        </p>
      </div>
      <div className="pointer-events-none absolute inset-0">
        <div className="pup-still">
          <Wanderer
            state={pup.state === 'walk' ? 'idle' : pup.state}
            name={pup.name}
            carrying={pup.carrying}
            accessories={pup.accessories}
            partyHat={pup.isAnniversary}
            twoBlankets={pup.bothTuckedIn}
            still
          />
        </div>
      </div>
    </section>
  )
}
