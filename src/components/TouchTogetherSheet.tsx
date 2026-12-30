import { useEffect, useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { playSoftSound } from '../lib/sound'
import { softHaptic } from '../lib/world'
import { Sheet } from './Sheet'

/**
 * R-08: Touch each other through the screen over the private `corner-live` channel.
 * Nothing is stored in the database.
 */
export function TouchTogetherSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, other } = useAuth()
  const { sendLiveEvent, subscribeLiveEvent, otherOnline } = useCornerData()
  const meId = profile?.id ?? ''
  const otherName = preferredName(other, 'Your love')

  const [myThumb, setMyThumb] = useState(false)
  const [partnerThumb, setPartnerThumb] = useState(false)
  const [pulse, setPulse] = useState(false)
  const [kissFlying, setKissFlying] = useState(false)

  useEffect(() => {
    const unsubThumb = subscribeLiveEvent('thumb_kiss', (payload) => {
      if (payload.by === meId) return
      setPartnerThumb(Boolean(payload.holding))
    })
    const unsubBeat = subscribeLiveEvent('heartbeat_tap', (payload) => {
      if (payload.by === meId) return
      setPulse(true)
      playSoftSound('heartbeat')
      softHaptic()
      window.setTimeout(() => setPulse(false), 600)
    })
    const unsubKiss = subscribeLiveEvent('blow_kiss', (payload) => {
      if (payload.by === meId) return
      setKissFlying(true)
      playSoftSound('open')
      window.setTimeout(() => setKissFlying(false), 1400)
    })
    return () => {
      unsubThumb()
      unsubBeat()
      unsubKiss()
    }
  }, [meId, subscribeLiveEvent])

  const thumbsMet = myThumb && partnerThumb

  return (
    <Sheet open={open} onClose={onClose} title="Touch through the screen 💞" placement="center">
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-xs font-semibold text-ink-soft">
          {otherOnline
            ? `${otherName} is here right now — press together!`
            : `When ${otherName} opens this page, you'll feel each other live.`}
        </p>

        {/* Thumb Kiss */}
        <button
          type="button"
          onPointerDown={() => {
            setMyThumb(true)
            sendLiveEvent('thumb_kiss', { by: meId, holding: true })
          }}
          onPointerUp={() => {
            setMyThumb(false)
            sendLiveEvent('thumb_kiss', { by: meId, holding: false })
          }}
          onPointerLeave={() => {
            if (myThumb) {
              setMyThumb(false)
              sendLiveEvent('thumb_kiss', { by: meId, holding: false })
            }
          }}
          className={`flex h-28 w-28 flex-col items-center justify-center rounded-full border-4 transition-all select-none ${
            thumbsMet
              ? 'border-primary bg-blush scale-110 shadow-lift'
              : myThumb
                ? 'border-primary bg-paper-tint scale-95'
                : 'border-line bg-card2'
          }`}
        >
          <span className="text-3xl" aria-hidden="true">{thumbsMet ? '💥' : '👍'}</span>
          <span className="text-xs font-bold text-ink">{thumbsMet ? 'Thumb kiss!' : 'Hold thumb'}</span>
        </button>

        <div className="flex flex-wrap justify-center gap-3">
          {/* Heartbeat */}
          <button
            type="button"
            onClick={() => {
              sendLiveEvent('heartbeat_tap', { by: meId })
              setPulse(true)
              playSoftSound('heartbeat')
              softHaptic()
              window.setTimeout(() => setPulse(false), 600)
            }}
            className={`btn-soft !px-5 text-sm transition-transform ${pulse ? 'scale-110 border-2 border-primary' : ''}`}
          >
            💓 Tap heartbeat
          </button>

          {/* Blow a kiss */}
          <button
            type="button"
            onClick={() => {
              sendLiveEvent('blow_kiss', { by: meId })
              setKissFlying(true)
              playSoftSound('send')
              window.setTimeout(() => setKissFlying(false), 1400)
            }}
            className="btn-primary !px-5 text-sm"
          >
            Blow a kiss 😘
          </button>
        </div>

        {kissFlying && (
          <p className="pop-in text-4xl" aria-live="polite">
            💋✨
          </p>
        )}
      </div>
    </Sheet>
  )
}
