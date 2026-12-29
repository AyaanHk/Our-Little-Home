import type { CSSProperties } from 'react'
import type { Season } from '../../lib/season'
import { rand } from '../../lib/rand'

const KIND: Record<Season, string> = { winter: 'p-snow', spring: 'p-petal', autumn: 'p-leaf', summer: 'p-spark rise' }

/** Snow, petals, leaves, sparkles, or anniversary hearts drifting through the scene. Hidden for people who prefer less motion. */
export function Particles({
  season,
  count = 16,
  hearts = false,
  className = '',
}: {
  season: Season
  count?: number
  hearts?: boolean
  className?: string
}) {
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`particle ${hearts && i % 2 === 0 ? 'p-heart rise' : KIND[season]}`}
          style={{
            left: `${rand(i, 1) * 100}%`,
            animationDuration: `${9 + rand(i, 2) * 9}s, ${3 + rand(i, 5) * 3}s`,
            animationDelay: `${-rand(i, 3) * 14}s, ${-rand(i, 6) * 4}s`,
            '--drift': `${(rand(i, 4) - 0.5) * 60}px`,
          } as CSSProperties}
        >
          {hearts && i % 2 === 0 ? '💗' : null}
        </span>
      ))}
    </div>
  )
}
