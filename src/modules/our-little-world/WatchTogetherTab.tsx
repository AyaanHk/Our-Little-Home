import { useEffect, useState } from 'react'
import { PlayIcon } from '../../components/CuteIcons'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { preferredName } from '../../lib/names'
import { playSoftSound } from '../../lib/sound'

const QUICK_REACTIONS = ['😂', '🥹', '😱', '❤️', '🍿', '😘'] as const

/**
 * N-14: Watch & Listen Together — synchronized 3-2-1 countdown & floating reactions
 * over the private corner-live channel (no external streaming service required).
 */
export function WatchTogetherTab() {
  const { profile, other } = useAuth()
  const { sendLiveEvent, subscribeLiveEvent, otherOnline } = useCornerData()
  const meId = profile?.id ?? ''
  const otherLabel = preferredName(other, 'Your love')

  const [title, setTitle] = useState('')
  const [myReady, setMyReady] = useState(false)
  const [partnerReady, setPartnerReady] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [floats, setFloats] = useState<Array<{ id: number; emoji: string }>>([])

  const startCountdown = () => {
    setPlaying(false)
    setCountdown(3)
    playSoftSound('pop')
  }

  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) {
      setCountdown(null)
      setPlaying(true)
      playSoftSound('chime')
      return
    }
    const id = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => window.clearTimeout(id)
  }, [countdown])

  useEffect(() => {
    const unsubReady = subscribeLiveEvent('watch_ready', (payload) => {
      if (payload.by === meId) return
      if (typeof payload.title === 'string' && payload.title) setTitle(payload.title)
      const isReady = Boolean(payload.ready)
      setPartnerReady(isReady)
      if (isReady && myReady) startCountdown()
    })
    const unsubReact = subscribeLiveEvent('watch_react', (payload) => {
      if (typeof payload.emoji !== 'string') return
      const id = Date.now() + Math.random()
      setFloats((prev) => [...prev.slice(-10), { id, emoji: payload.emoji as string }])
      window.setTimeout(() => setFloats((prev) => prev.filter((f) => f.id !== id)), 1600)
    })
    const unsubStart = subscribeLiveEvent('watch_start', () => startCountdown())
    return () => {
      unsubReady()
      unsubReact()
      unsubStart()
    }
  }, [meId, myReady, subscribeLiveEvent])

  function toggleReady() {
    const next = !myReady
    setMyReady(next)
    sendLiveEvent('watch_ready', { by: meId, ready: next, title: title.trim() })
    if (next && partnerReady) {
      sendLiveEvent('watch_start', { by: meId })
      startCountdown()
    }
  }

  function sendReact(emoji: string) {
    sendLiveEvent('watch_react', { by: meId, emoji })
    const id = Date.now() + Math.random()
    setFloats((prev) => [...prev.slice(-10), { id, emoji }])
    window.setTimeout(() => setFloats((prev) => prev.filter((f) => f.id !== id)), 1600)
  }

  return (
    <div className="relative flex flex-col gap-5">
      <section className="card flex flex-col items-center gap-4 text-center">
        <p className="text-sm font-semibold text-ink-soft">
          {otherOnline ? `${otherLabel} is here right now 🥹` : `Waiting for ${otherLabel} to open this room`}
        </p>
        <h2 className="font-heading text-2xl font-semibold text-ink">Press play together 🎬</h2>

        <input
          type="text"
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Movie, episode, or song name…"
          aria-label="What are we watching or listening to?"
          className="field max-w-md text-center text-base"
        />

        {countdown !== null ? (
          <div className="flex h-28 w-28 items-center justify-center rounded-full bg-primary text-5xl font-bold text-on-primary shadow-lift" aria-live="assertive">
            {countdown}
          </div>
        ) : playing ? (
          <div className="rounded-3xl bg-paper-tint px-6 py-4">
            <p className="inline-flex items-center justify-center gap-1.5 font-heading text-xl font-semibold text-primary">
              <PlayIcon className="h-5 w-5 shrink-0" />
              <span>Press play now!</span>
            </p>
            <p className="text-xs text-ink-soft">{title || 'Cozy watch party in progress'}</p>
          </div>
        ) : null}

        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={toggleReady}
            aria-pressed={myReady}
            className={myReady ? 'btn-primary !px-6 text-base' : 'btn-soft !px-6 text-base'}
          >
            {myReady ? "I'm ready ✓" : "I'm ready!"}
          </button>
          <button
            type="button"
            onClick={() => {
              sendLiveEvent('watch_start', { by: meId })
              startCountdown()
            }}
            className="btn-soft !px-5 text-sm"
          >
            Start 3-2-1 now
          </button>
        </div>

        <p className="text-xs text-ink-soft">
          {partnerReady ? `${otherLabel} is ready too! 💞` : `${otherLabel} hasn't tapped ready yet.`}
        </p>

        <div className="flex flex-wrap justify-center gap-2 border-t border-line pt-4">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => sendReact(emoji)}
              className="btn-soft !min-h-[48px] !min-w-[48px] !px-2 text-2xl"
              aria-label={`React with ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </section>

      {floats.length > 0 && (
        <div className="pointer-events-none flex justify-center gap-3 text-4xl" aria-hidden="true">
          {floats.map((f) => (
            <span key={f.id} className="pop-in">
              {f.emoji}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
