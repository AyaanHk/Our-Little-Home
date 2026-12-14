import { Pup } from '../Pup'

export type PupState = 'walk' | 'sleep' | 'cheer' | 'idle'

/** The puppy: wanders along the path, curls up to sleep late at night, bounces when everything is done today. */
export function Wanderer({ state, name, accessories = [] }: { state: PupState; name: string; accessories?: string[] }) {
  const place = state === 'sleep' ? { left: '30%' } : state === 'cheer' ? { left: '46%' } : undefined
  return (
    <div className={`pup-walker ${state === 'walk' ? 'pup-roam' : ''}`} style={place} role="img" aria-label={`${name} the puppy is ${{ sleep: 'sleeping', cheer: 'bouncing happily', walk: 'wandering', idle: 'relaxing' }[state]}`}>
      <div className={{ walk: 'pup-step', cheer: 'pup-cheer', idle: 'pup-idle', sleep: '' }[state]}>
        <Pup size={120} sleepy={state === 'sleep'} accessories={accessories} className="h-auto w-full" />
      </div>
      {state === 'sleep' && <span className="zzz" aria-hidden="true">z z z</span>}
      {state === 'cheer' && <span className="zzz" aria-hidden="true">♥ ♥</span>}
    </div>
  )
}
