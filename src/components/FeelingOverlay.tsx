import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { preferredName } from '../lib/names'
import { feelingMetaFor } from '../lib/reachOut'
import { lockBodyScroll } from '../lib/scrollLock'
import { supabase } from '../lib/supabase'
import { softHaptic } from '../lib/world'
import type { RecentFeeling } from '../lib/cornerData'

const SESSION_KEY = 'olc:shown-feelings'

function readShownIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return new Set()
    const arr = JSON.parse(raw)
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function recordShownId(id: string) {
  try {
    const next = Array.from(readShownIds())
    if (!next.includes(id)) next.push(id)
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next.slice(-30)))
  } catch {
    // storage unavailable
  }
}

const PARTICLE_SLOTS = [
  { left: '12%', delay: '0s', drift: '-14px' },
  { left: '28%', delay: '0.2s', drift: '18px' },
  { left: '46%', delay: '0.45s', drift: '-10px' },
  { left: '64%', delay: '0.15s', drift: '14px' },
  { left: '80%', delay: '0.35s', drift: '-16px' },
  { left: '90%', delay: '0.55s', drift: '10px' },
]

/** Gentle celebration overlay when a new unseen feeling arrives for the signed-in person. */
export function FeelingOverlay() {
  const { other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()
  const [active, setActive] = useState<RecentFeeling | null>(null)
  const [busy, setBusy] = useState(false)
  const shownRef = useRef<Set<string>>(readShownIds())
  const primaryBtnRef = useRef<HTMLButtonElement>(null)

  const latest = data?.latestUnseenFeeling ?? null

  useEffect(() => {
    if (!latest) return
    if (shownRef.current.has(latest.id)) return
    if (!feelingMetaFor(latest.type)) return
    shownRef.current.add(latest.id)
    recordShownId(latest.id)
    setActive(latest)
  }, [latest])

  useEffect(() => {
    if (!active) return
    const unlock = lockBodyScroll()
    primaryBtnRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      unlock()
      window.removeEventListener('keydown', onKey)
    }
  }, [active])

  if (!active) return null
  const meta = feelingMetaFor(active.type)
  if (!meta) return null

  const senderName = preferredName(other, 'Someone')

  async function markSeen() {
    if (!active || busy) return
    setBusy(true)
    const { error } = await supabase
      .from('feelings')
      .update({ seen_at: new Date().toISOString() })
      .eq('id', active.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    setActive(null)
    await refresh()
  }

  return (
    <div
      className="feeling-overlay scrim fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${senderName} ${meta.receivedPhrase}`}
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {PARTICLE_SLOTS.map((slot, idx) => (
          <span
            key={slot.left}
            className="feeling-particle text-3xl"
            style={{
              left: slot.left,
              animationDelay: slot.delay,
              ['--drift' as string]: slot.drift,
            }}
          >
            {meta.particles[idx % meta.particles.length]}
          </span>
        ))}
      </div>

      <div className="feeling-card card relative z-10 flex w-full max-w-sm flex-col items-center gap-4 text-center shadow-lift">
        <span aria-hidden="true" className="text-6xl leading-none">
          {meta.emoji}
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-heading text-2xl font-semibold">
            {senderName} {meta.receivedPhrase}
          </p>
          <p className="text-sm text-ink-soft">A little warmth sent straight to your corner.</p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            ref={primaryBtnRef}
            type="button"
            disabled={busy}
            onClick={() => void markSeen()}
            className="btn-primary w-full sm:w-auto"
          >
            Got it 💗
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setActive(null)}
            className="btn-soft w-full sm:w-auto"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  )
}
