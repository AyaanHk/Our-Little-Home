import { useRef, useState } from 'react'
import { softHaptic } from '../lib/world'

const HOLD_MS = 550

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface WaxSealHoldProps {
  initial?: string | null
  label: string
  hint?: string
  disabled?: boolean
  onComplete: () => void
  size?: 'sm' | 'md'
}

/**
 * R10: Reusable wax-heart seal control.
 * Supports pointer press-and-hold (550ms), quick tap/click fallback, and keyboard Enter/Space
 * (completes instantly under prefers-reduced-motion).
 */
export function WaxSealHold({
  initial,
  label,
  hint,
  disabled = false,
  onComplete,
  size = 'md',
}: WaxSealHoldProps) {
  const [holding, setHolding] = useState(false)
  const timerRef = useRef<number | null>(null)
  const completedRef = useRef(false)

  const badgeText = initial?.trim() ? initial.trim().slice(0, 2).toUpperCase() : '💌'
  const isSm = size === 'sm'

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  function startHold() {
    if (disabled) return
    completedRef.current = false
    if (prefersReducedMotion()) {
      completedRef.current = true
      softHaptic()
      onComplete()
      return
    }
    setHolding(true)
    clearTimer()
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      completedRef.current = true
      setHolding(false)
      softHaptic()
      onComplete()
    }, HOLD_MS)
  }

  function cancelHold() {
    clearTimer()
    setHolding(false)
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onClick={() => {
        if (disabled) return
        if (completedRef.current) {
          completedRef.current = false
          return
        }
        onComplete()
      }}
      className={`wax-seal-btn group inline-flex min-h-[48px] select-none items-center gap-2.5 rounded-full bg-primary px-4 py-1.5 font-heading text-sm font-semibold text-on-primary shadow-soft transition-transform active:scale-95 disabled:opacity-60 ${
        holding ? 'wax-seal-holding' : ''
      }`}
    >
      <span
        aria-hidden="true"
        className={`wax-seal-stamp relative inline-flex shrink-0 items-center justify-center rounded-full ${
          isSm ? 'h-8 w-8 text-sm' : 'h-9 w-9 text-base'
        }`}
      >
        <span className="font-hand font-bold leading-none">{badgeText}</span>
      </span>
      <span className="flex flex-col text-left leading-tight">
        <span>{holding ? 'Sealing…' : label}</span>
        {hint && !holding && <span className="text-[10px] font-normal opacity-90">{hint}</span>}
      </span>
    </button>
  )
}
