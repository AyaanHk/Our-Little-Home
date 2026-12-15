import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { orbAriaLabel } from '../lib/moods'
import { preferredName } from '../lib/names'
import { MoodOrb } from './MoodOrb'

/** Both people's mood orbs for today, side by side. */
export function OrbPair({ size = 30 }: { size?: number }) {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  if (!profile) return null
  const people = [profile, other].filter((p): p is NonNullable<typeof p> => Boolean(p))
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Today's moods">
      {people.map((p) => {
        const mood = data?.moods.find((m) => m.author_id === p.id)
        return (
          <MoodOrb
            key={p.id}
            size={size}
            color={mood?.orb_color}
            shape={mood?.orb_shape}
            label={orbAriaLabel(preferredName(p), mood?.orb_color)}
          />
        )
      })}
    </div>
  )
}
