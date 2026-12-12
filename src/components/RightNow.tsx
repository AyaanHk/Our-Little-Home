import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { buildFeed } from '../lib/feed'

export function RightNow() {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  if (!profile) return null
  const names: Record<string, string> = { [profile.id]: profile.display_name }
  if (other) names[other.id] = other.nickname || other.display_name
  const items = buildFeed(data, names, profile.id, profile.timezone)

  return (
    <section aria-label="Right now" className="card flex flex-col gap-2">
      <h2 className="font-hand text-2xl text-ink-soft">right now</h2>
      {items.length === 0 ? (
        <p className="text-ink-soft">All quiet for now ☁️ Little happenings will show up here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-card2 text-lg">{item.emoji}</span>
              {item.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
