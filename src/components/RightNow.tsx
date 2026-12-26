import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { buildFeed } from '../lib/feed'
import { preferredName } from '../lib/names'

// Phase 5 (Reach Out) prep: when `'miss-you'`, `'kiss'`, and `'call-me'` feelings launch in Reach Out,
// feed items with `item.to` will automatically render as tappable links here.
export function RightNow() {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  if (!profile) return null
  const names: Record<string, string> = { [profile.id]: preferredName(profile) }
  if (other) names[other.id] = preferredName(other)
  const items = buildFeed(data, names, profile.id, profile.timezone)

  return (
    <section aria-label="Today's happenings" className="card flex flex-col gap-2">
      <h2 className="font-hand text-2xl text-ink-soft">today</h2>
      {items.length === 0 ? (
        <p className="text-ink-soft">All quiet today ☁️ Little happenings will show up here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.key}>
              {item.to ? (
                <Link
                  to={item.to}
                  className="-mx-2 flex min-h-[44px] items-center gap-3 rounded-2xl px-2 py-1 transition-colors hover:bg-card2"
                >
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                    {item.emoji}
                  </span>
                  <span>{item.text}</span>
                  <span aria-hidden="true" className="ml-auto text-ink-soft">→</span>
                </Link>
              ) : (
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                    {item.emoji}
                  </span>
                  <span>{item.text}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
