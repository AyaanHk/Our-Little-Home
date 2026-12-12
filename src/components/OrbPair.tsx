import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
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
            label={mood ? `${p.display_name}'s mood today` : `${p.display_name} hasn't shared a mood yet today`}
          />
        )
      })}
    </div>
  )
}
