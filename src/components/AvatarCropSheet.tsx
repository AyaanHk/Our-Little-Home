import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { computeCropRect, cropAndCompressAvatar, ImageError } from '../lib/image'
import { Sheet } from './Sheet'

interface AvatarCropSheetProps {
  file: File | null
  onClose: () => void
  onSave: (cropped: File) => Promise<void> | void
}

const STAGE_PX = 240
const NUDGE_STEP = 0.16

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function AvatarCropSheet({ file, onClose, onSave }: AvatarCropSheetProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [natural, setNatural] = useState<{ w: number; h: number }>({ w: 1, h: 1 })
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  useEffect(() => {
    setPanX(0)
    setPanY(0)
    setZoom(1)
    setErrorMsg('')
    if (!file) {
      setPreviewUrl(null)
      return
    }
    const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null
    setPreviewUrl(url)
    return () => {
      if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
    }
  }, [file])

  const rect = computeCropRect(natural.w, natural.h, panX, panY, zoom)
  const scale = STAGE_PX / rect.sw
  const imgWidthPx = natural.w * scale
  const imgHeightPx = natural.h * scale
  const imgLeftPx = -rect.sx * scale
  const imgTopPx = -rect.sy * scale
  const maxPanX = Math.max(0, natural.w - rect.sw)
  const maxPanY = Math.max(0, natural.h - rect.sh)

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = { x: e.clientX, y: e.clientY, panX, panY }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.x
    const dy = e.clientY - dragRef.current.y
    if (maxPanX > 0) {
      const nextX = dragRef.current.panX - (dx / scale) * (2 / maxPanX)
      setPanX(clamp(nextX, -1, 1))
    }
    if (maxPanY > 0) {
      const nextY = dragRef.current.panY - (dy / scale) * (2 / maxPanY)
      setPanY(clamp(nextY, -1, 1))
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    dragRef.current = null
  }

  async function handleSave() {
    if (!file || busy) return
    setBusy(true)
    setErrorMsg('')
    try {
      const cropped = await cropAndCompressAvatar(file, { panX, panY, zoom })
      await onSave(cropped)
    } catch (err) {
      setErrorMsg(err instanceof ImageError ? err.message : "We couldn't crop that photo. Try another image.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={file !== null}
      onClose={onClose}
      title="Frame your profile photo"
      placement="center"
      autoFocusField={false}
    >
      <div className="flex flex-col items-center gap-4">
        <p className="text-center text-xs text-ink-soft">
          Drag or nudge the photo to choose the exact circle that shows as your avatar. We compress it tiny so it loads fast and stays crystal clear.
        </p>

        <div
          className="avatar-crop-stage"
          style={{ width: STAGE_PX, height: STAGE_PX }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Drag to position your profile photo"
        >
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Profile crop preview"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNatural({ w: el.naturalWidth, h: el.naturalHeight })
                }
              }}
              style={{
                position: 'absolute',
                left: `${imgLeftPx}px`,
                top: `${imgTopPx}px`,
                width: `${imgWidthPx}px`,
                height: `${imgHeightPx}px`,
                maxWidth: 'none',
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            />
          )}
          <div className="avatar-crop-ring" aria-hidden="true" />
        </div>

        <label className="flex w-full max-w-[280px] flex-col gap-1 text-xs font-semibold text-ink">
          <span className="flex items-center justify-between">
            <span>Zoom</span>
            <span>{zoom.toFixed(1)}×</span>
          </span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="min-h-[44px] w-full accent-[var(--primary)]"
          />
        </label>

        <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Nudge photo position">
          <button
            type="button"
            aria-label="Move photo left"
            className="btn-soft !min-h-[44px] !min-w-[44px] !px-2 text-sm"
            onClick={() => setPanX((v) => clamp(v - NUDGE_STEP, -1, 1))}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Move photo up"
            className="btn-soft !min-h-[44px] !min-w-[44px] !px-2 text-sm"
            onClick={() => setPanY((v) => clamp(v - NUDGE_STEP, -1, 1))}
          >
            ↑
          </button>
          <button
            type="button"
            className="btn-soft !min-h-[44px] !px-3 text-xs"
            onClick={() => {
              setPanX(0)
              setPanY(0)
              setZoom(1)
            }}
          >
            Center
          </button>
          <button
            type="button"
            aria-label="Move photo down"
            className="btn-soft !min-h-[44px] !min-w-[44px] !px-2 text-sm"
            onClick={() => setPanY((v) => clamp(v + NUDGE_STEP, -1, 1))}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="Move photo right"
            className="btn-soft !min-h-[44px] !min-w-[44px] !px-2 text-sm"
            onClick={() => setPanX((v) => clamp(v + NUDGE_STEP, -1, 1))}
          >
            →
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="text-center text-sm font-semibold text-primary">
            {errorMsg}
          </p>
        )}

        <div className="flex w-full justify-end gap-2">
          <button type="button" className="btn-soft" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void handleSave()}>
            {busy ? 'Saving…' : 'Save photo'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
