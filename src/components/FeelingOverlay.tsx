import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { useFocusTrap } from '../lib/focusTrap'
import { preferredName } from '../lib/names'
import { feelingMetaFor, flowerOptionFor, isBigHug } from '../lib/reachOut'
import { playSoftSound } from '../lib/sound'
import { supabase } from '../lib/supabase'
import { useIsUiBusy } from '../lib/uiBusy'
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
  const isUiBusy = useIsUiBusy()
  const [active, setActive] = useState<RecentFeeling | null>(null)
  const [busy, setBusy] = useState(false)
  const shownRef = useRef<Set<string>>(readShownIds())
  const dialogRef = useRef<HTMLDivElement>(null)

  const latest = data?.latestUnseenFeeling ?? null

  useEffect(() => {
    if (!latest) return
    if (shownRef.current.has(latest.id)) return
    if (!feelingMetaFor(latest.type)) return
    shownRef.current.add(latest.id)
    recordShownId(latest.id)
    setActive(latest)
    playSoftSound('chime')
  }, [latest])

  const showFullModal = Boolean(active) && !isUiBusy

  useFocusTrap(dialogRef, showFullModal, {
    onEscape: () => setActive(null),
    autoFocusField: true,
    lockScroll: true,
  })

  if (!active) return null
  const meta = feelingMetaFor(active.type)
  if (!meta) return null

  const senderName = preferredName(other, 'Someone')
  const bigHug = isBigHug(active)
  const flower = active.type === 'flower' ? flowerOptionFor(active.item) : null
  const headline = flower
    ? `${senderName} picked ${flower.articleLabel} for you`
    : bigHug
      ? `${senderName} squeezed the literal soul outta you (with love)`
      : `${senderName} ${meta.receivedPhrase}`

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

  // Defer modal while a Sheet is open or a voice recording is in progress so we never interrupt.
  if (isUiBusy) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-feeling-deferred="true"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
        className="fixed left-1/2 z-[60] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full bg-card px-4 py-2 text-center text-sm font-semibold text-ink shadow-lift"
      >
        <span aria-hidden="true">{flower ? flower.emoji : bigHug ? '🤗💗' : meta.emoji}</span>
        <span>{headline}</span>
        <button
          type="button"
          onClick={() => void markSeen()}
          disabled={busy}
          className="btn-soft !min-h-[36px] !px-3 text-xs"
        >
          Got it
        </button>
      </div>
    )
  }

  return (
    <div
      className="feeling-overlay scrim safe-x fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={headline}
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
            {flower
              ? idx % 3 === 0
                ? flower.emoji
                : idx % 3 === 1
                  ? '✨'
                  : flower.emoji === '🌸'
                    ? '🌷'
                    : '🌸'
              : bigHug
                ? idx % 2 === 0
                  ? '💞'
                  : '🫶'
                : meta.particles[idx % meta.particles.length]}
          </span>
        ))}
      </div>

      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`feeling-card card relative z-10 flex max-h-[92dvh] w-full max-w-sm flex-col items-center gap-4 overflow-y-auto overscroll-contain text-center shadow-lift ${
          bigHug ? 'presence-glow' : ''
        }`}
      >
        <span aria-hidden="true" className={bigHug ? 'feeling-emoji text-7xl leading-none' : 'feeling-emoji text-6xl leading-none'}>
          {flower ? flower.emoji : bigHug ? '💞' : meta.emoji}
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-heading text-2xl font-semibold">{headline}</p>
          <p className="text-sm text-ink-soft">
            {flower
              ? 'Freshly picked just for your little corner.'
              : bigHug
                ? 'An extra-long squeeze held just for you 💗'
                : 'A little warmth sent straight to your corner.'}
          </p>
          {active.note && active.note.trim() && (
            <p className="mt-2 break-words [overflow-wrap:anywhere] rounded-2xl bg-card2 px-3.5 py-2 font-hand text-2xl leading-snug text-ink">
              “because {active.note.trim()}”
            </p>
          )}
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <button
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