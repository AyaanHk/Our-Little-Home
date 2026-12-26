import { useAuth } from '../../app/AuthProvider'
import { preferredName } from '../../lib/names'
import { daysOfUs, greetingEmojiFor, greetingFor } from '../../lib/time'
import { GroundArt, HillsArt, SkyArt } from './art'
import { Particles } from './Particles'
import { Wanderer } from './Wanderer'
import { usePup } from './TownHero'

/** The phone version of the town: a little sky with the puppy, the greeting and the days-of-us count. */
export function SkyHeader() {
  const { profile, settings } = useAuth()
  const pup = usePup()
  const tz = profile?.timezone ?? 'UTC'
  const days = settings?.start_date ? daysOfUs(settings.start_date, tz) : null

  return (
    <section aria-label="Welcome" className="sky-header town-sky relative isolate h-[210px] w-full overflow-hidden rounded-bubble shadow-soft md:hidden">
      <SkyArt slice />
      <HillsArt slice />
      <GroundArt slice />
      <Particles season={pup.season} count={12} />
      <div className="sky-header-inner absolute inset-0 flex flex-col justify-start p-5">
        <h1 className="max-w-[62%] text-2xl font-semibold leading-tight">
          {greetingFor(tz)}, {preferredName(profile, '')} <span aria-hidden="true">{greetingEmojiFor(tz)}</span>
        </h1>
        <p className="font-hand text-2xl text-ink-soft">{days && days > 0 ? `day ${days} of us` : 'our little home together'}</p>
      </div>
      <div className="absolute inset-0">
        <div className="pup-still">
          <Wanderer state={pup.state === 'walk' ? 'idle' : pup.state} name={pup.name} carrying={pup.carrying} accessories={pup.accessories} />
        </div>
      </div>
    </section>
  )
}
