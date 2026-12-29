import { useEffect, useRef } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'

/**
 * R6: Ephemeral "Hold hands" pill shown gently on Home ONLY when the other person is online.
 * Uses Supabase Realtime broadcast — stores nothing in the database.
 */
export function HoldHandsPill() {
  const { other } = useAuth()
  const { otherOnline, partnerHoldingHands, selfHoldingHands, setHoldingHands } = useCornerData()
  const joinedRef = useRef(false)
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
      if (selfHoldingHands) setHoldingHands(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        onPointerDown={() => setHoldingHands(true)}
        onPointerUp={() => setHoldingHands(false)}
        onPointerCancel={() => setHoldingHands(false)}
        onPointerLeave={() => {
          if (selfHoldingHands) setHoldingHands(false)
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault()
            setHoldingHands(!selfHoldingHands)
          }
        }}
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
