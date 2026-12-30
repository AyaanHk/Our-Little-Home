import { useEffect, useRef } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'

/**
 * R6 / C-03: Ephemeral "Hold hands" pill shown gently on Home ONLY when your love is online.
 * Uses pointer capture + touch-action: none so a small finger slip never releases early.
 * Uses private Realtime broadcast — stores nothing in the database.
 */
export function HoldHandsPill() {
  const { other } = useAuth()
  const { otherOnline, partnerHoldingHands, selfHoldingHands, setHoldingHands } = useCornerData()
  const joinedRef = useRef(false)
  const holdingRef = useRef(selfHoldingHands)
  const setHoldingRef = useRef(setHoldingHands)
  holdingRef.current = selfHoldingHands
  setHoldingRef.current = setHoldingHands
  const bothHolding = otherOnline && selfHoldingHands && partnerHoldingHands

  useEffect(() => {
    if (bothHolding && !joinedRef.current) {
      joinedRef.current = true
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(40)
      }
    } else if (!bothHolding) {
      joinedRef.current = false
    }
  }, [bothHolding])

  useEffect(() => {
    return () => {
      if (holdingRef.current) setHoldingRef.current(false)
    }
  }, [])

  if (!otherOnline || !other) return null
  const otherName = preferredName(other, 'your love')

  const label = bothHolding
    ? `Holding ${otherName}'s hand 💞`
    : partnerHoldingHands
      ? `${otherName} is reaching for your hand 💗`
      : selfHoldingHands
        ? `Reaching for ${otherName}… 🤍`
        : `Press & hold ${otherName}'s hand 🤍`

  return (
    <div className="flex justify-center">
      <button
        type="button"
        data-testid="hold-hands-pill"
        aria-pressed={selfHoldingHands}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // ignore in synthetic test environments
          }
          setHoldingHands(true)
        }}
        onPointerUp={(e) => {
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
          } catch {
            // ignore
          }
          setHoldingHands(false)
        }}
        onPointerCancel={() => setHoldingHands(false)}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault()
            setHoldingHands(!holdingRef.current)
          }
        }}
        style={{ touchAction: 'none', WebkitTouchCallout: 'none' }}
        className={`hold-hands-pill inline-flex min-h-[44px] select-none items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-transform active:scale-95 ${
          bothHolding
            ? 'hold-hands-active bg-primary text-on-primary'
            : partnerHoldingHands
              ? 'bg-blush text-ink ring-2 ring-primary'
              : 'hold-hands-idle bg-blush text-ink'
        }`}
      >
        <span>{label}</span>
      </button>
    </div>
  )
}
