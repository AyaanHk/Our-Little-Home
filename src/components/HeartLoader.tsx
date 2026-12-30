import { useEffect, useState } from 'react'

/**
 * UI-19: Softly beating heart loader that appears after a 400ms delay
 * so fast transitions stay calm and flicker-free.
 */
export function HeartLoader({ label = 'Opening our home…', delayMs = 400 }: { label?: string; delayMs?: number }) {
  const [visible, setVisible] = useState(delayMs <= 0)

  useEffect(() => {
    if (delayMs <= 0) {
      setVisible(true)
      return
    }
    const id = window.setTimeout(() => setVisible(true), delayMs)
    return () => window.clearTimeout(id)
  }, [delayMs])

  if (!visible) return <div className="min-h-[120px]" aria-hidden="true" />

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[120px] flex-col items-center justify-center gap-2 py-8 text-center"
    >
      <span aria-hidden="true" className="heart-loader-icon text-3xl">
        💗
      </span>
      <span className="text-sm font-semibold text-ink-soft">{label}</span>
    </div>
  )
}
