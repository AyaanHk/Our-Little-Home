import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { buildFeed } from '../lib/feed'
import { preferredName } from '../lib/names'

export function RightNow({ limit }: { limit?: number }) {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  if (!profile) return null
  const names: Record<string, string> = { [profile.id]: preferredName(profile) }
  if (other) names[other.id] = preferredName(other)
  const items = buildFeed(data, names, profile.id, profile.timezone)
  const visible = typeof limit === 'number' ? items.slice(0, limit) : items
  const hasMore = typeof limit === 'number' && items.length > limit

  if (items.length === 0) {
    return (
      <section aria-label="Right now" className="card flex flex-col gap-1 !py-3.5">
        <h2 className="font-heading text-lg font-semibold text-ink">right now</h2>
        <p className="text-sm text-ink-soft">All quiet today ☁️ Little happenings will show up here.</p>
      </section>
    )
  }

  return (
    <section aria-label="Right now" className="card flex flex-col gap-2">
      <h2 className="font-heading text-lg font-semibold text-ink">right now</h2>
      <ul className="flex flex-col gap-2">
        {visible.map((item) => (
          <li key={item.key}>
            {item.to ? (
              <Link
                to={item.to}
                className="-mx-2 flex min-h-[44px] items-center gap-3 rounded-2xl px-2 py-1.5 transition-colors hover:bg-card2"
              >
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                  {item.emoji}
                </span>
                <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
                <span aria-hidden="true" className="shrink-0 text-ink-soft">→</span>
              </Link>
            ) : (
              <div className="flex min-h-[44px] items-center gap-3">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                  {item.emoji}
                </span>
                <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {hasMore && (
        <Link to="/today" className="inline-flex min-h-[44px] items-center self-start text-sm font-semibold text-primary hover:underline">
          See all of today →
        </Link>
      )}
    </section>
  )
}
