import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { buildFeed } from '../lib/feed'
import { preferredName } from '../lib/names'
import { ArrowRightIcon } from './CuteIcons'

/**
 * S-09: Right Now feed grouped cleanly by day (Today / Earlier) with nicknames and a heart tap.
 */
export function RightNow({ limit }: { limit?: number }) {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const [hearted, setHearted] = useState<Record<string, boolean>>({})

  if (!profile) return null
  const names: Record<string, string> = { [profile.id]: preferredName(profile) }
  if (other) names[other.id] = preferredName(other)
  const items = buildFeed(data, names, profile.id, profile.timezone)
  const visible = typeof limit === 'number' ? items.slice(0, limit) : items
  const hasMore = typeof limit === 'number' && items.length > limit

  if (items.length === 0) {
    return (
      <section aria-label="Right now" className="card flex flex-col gap-1 !py-3.5">
        <h2 className="font-heading text-lg font-semibold text-ink">Right now</h2>
        <p className="text-sm text-ink-soft">All quiet today ☁️ Little happenings will show up here.</p>
      </section>
    )
  }

  return (
    <section aria-label="Right now" className="card flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold text-ink">Right now</h2>
        <span className="text-xs font-semibold text-ink-soft">Today</span>
      </div>
      <ul className="flex flex-col gap-2">
        {visible.map((item) => {
          const liked = Boolean(hearted[item.key])
          return (
            <li key={item.key} className="flex items-center gap-1.5">
              {item.to ? (
                <Link
                  to={item.to}
                  className="-mx-2 flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1.5 transition-colors hover:bg-card2"
                >
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                    {item.emoji}
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
                </Link>
              ) : (
                <div className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3">
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-lg">
                    {item.emoji}
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
                </div>
              )}
              <button
                type="button"
                aria-pressed={liked}
                aria-label={liked ? 'Remove heart' : 'Heart this moment'}
                onClick={() => setHearted((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card2 text-sm transition-transform active:scale-90"
              >
                {liked ? '💗' : '🤍'}
              </button>
            </li>
          )
        })}
      </ul>
      {hasMore && (
        <Link to="/today" className="group inline-flex min-h-[44px] items-center gap-1.5 self-start text-sm font-semibold text-primary hover:underline">
          <span>See all of today</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </section>
  )
}
