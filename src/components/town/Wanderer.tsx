import { Pup } from '../Pup'

export type PupState = 'walk' | 'sleep' | 'cheer' | 'idle'

/** The puppy: wanders along the path, curls up to sleep late at night, bounces when everything is done today, and carries mail when something is waiting. */
export function Wanderer({
  state,
  name,
  carrying = false,
  accessories = [],
  still = false,
}: {
  state: PupState
  name: string
  carrying?: boolean
  accessories?: string[]
  still?: boolean
}) {
  const place = still
    ? undefined
    : state === 'sleep'
      ? { left: '30%' }
      : state === 'cheer'
        ? { left: '46%' }
        : undefined
  const label = carrying && state !== 'sleep'
    ? `${name} the puppy is carrying a little envelope for you`
    : `${name} the puppy is ${{ sleep: 'sleeping', cheer: 'bouncing happily', walk: 'wandering', idle: 'relaxing' }[state]}`
  return (
    <div className={`pup-walker ${state === 'walk' ? 'pup-roam' : ''}`} style={place} role="img" aria-label={label}>
      <div className={{ walk: 'pup-step', cheer: 'pup-cheer', idle: 'pup-idle', sleep: '' }[state]}>
        <Pup size={120} sleepy={state === 'sleep'} carrying={carrying} accessories={accessories} className="h-auto w-full" />
      </div>
      {state === 'sleep' && <span className="zzz" aria-hidden="true">z z z</span>}
      {state === 'cheer' && <span className="zzz" aria-hidden="true">♥ ♥</span>}
      {carrying && state !== 'sleep' && state !== 'cheer' && <span className="zzz" aria-hidden="true">💌</span>}
    </div>
  )
}
