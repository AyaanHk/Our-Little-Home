import { useEffect, useState } from 'react'

export type BurstKind = 'hearts' | 'petals' | 'stars'

const EMOJI_MAP: Record<BurstKind, readonly string[]> = {
  hearts: ['💗', '💞', '💖', '💕', '❤️', '✨'],
  petals: ['🌸', '🌷', '🌺', '💗', '🌼', '✨'],
  stars: ['⭐', '✨', '🌟', '💫', '💛', '✨'],
}

/**
 * Shared tiny celebration burst (R-10).
 * Lasts at most 1.5s, never blocks tapping, renders still glow under prefers-reduced-motion.
 */
export function LoveBurst({
  kind = 'hearts',
  active,
  onDone,
}: {
  kind?: BurstKind
  active: boolean
  onDone?: () => void
}) {
  const [visible, setVisible] = useState(active)

  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }
    setVisible(true)
    const id = window.setTimeout(() => {
      setVisible(false)
      onDone?.()
    }, 1450)
    return () => window.clearTimeout(id)
  }, [active, onDone])

  if (!visible) return null
  const emojis = EMOJI_MAP[kind]

  return (
    <div
      aria-hidden="true"
      className="love-burst pointer-events-none fixed inset-0 z-[70] flex items-center justify-center overflow-hidden"
    >
      {emojis.map((em, i) => {
        const angle = (i / emojis.length) * Math.PI * 2
        const dx = Math.round(Math.cos(angle) * 78)
        const dy = Math.round(Math.sin(angle) * 72) - 18
        return (
          <span
            key={i}
            className="love-burst-particle absolute text-2xl sm:text-3xl"
            style={
              {
                '--bx': `${dx}px`,
                '--by': `${dy}px`,
              } as React.CSSProperties
            }
          >
            {em}
          </span>
        )
      })}
    </div>
  )
}
