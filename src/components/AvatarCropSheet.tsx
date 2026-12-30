import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AVATAR_MAX_ZOOM, computeCropRect, cropAndCompressAvatar, ImageError } from '../lib/image'
import { Sheet } from './Sheet'

interface AvatarCropSheetProps {
  file: File | null
  onClose: () => void
  onSave: (cropped: File) => Promise<void> | void
}

const STAGE_PX = 240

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
  const stageRef = useRef<HTMLDivElement | null>(null)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const dragRef = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null)
  const pinchRef = useRef<{
    startDist: number
    startZoom: number
    startMidX: number
    startMidY: number
    startPanX: number
    startPanY: number
  } | null>(null)

  useEffect(() => {
    setPanX(0)
    setPanY(0)
    setZoom(1)
    setErrorMsg('')
    pointersRef.current.clear()
    dragRef.current = null
    pinchRef.current = null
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

  useEffect(() => {
    if (!file) return
    const stage = stageRef.current
    if (!stage) return
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      const factor = Math.exp(-e.deltaY * 0.01)
      setZoom((z) => clamp(z * factor, 1, AVATAR_MAX_ZOOM))
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      stage.removeEventListener('wheel', onWheel)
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
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      /* ignore */
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointersRef.current.size === 1) {
      pinchRef.current = null
      dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, panX, panY }
    } else if (pointersRef.current.size === 2) {
      dragRef.current = null
      const [p1, p2] = Array.from(pointersRef.current.values())
      const startDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
      const startMidX = (p1.x + p2.x) / 2
      const startMidY = (p1.y + p2.y) / 2
      pinchRef.current = { startDist, startZoom: zoom, startMidX, startMidY, startPanX: panX, startPanY: panY }
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(e.pointerId)) return
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values())
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
      const nextZoom = clamp(pinchRef.current.startZoom * (dist / pinchRef.current.startDist), 1, AVATAR_MAX_ZOOM)
      setZoom(nextZoom)
      const midX = (p1.x + p2.x) / 2
      const midY = (p1.y + p2.y) / 2
      const dx = midX - pinchRef.current.startMidX
      const dy = midY - pinchRef.current.startMidY
      const nextRect = computeCropRect(natural.w, natural.h, pinchRef.current.startPanX, pinchRef.current.startPanY, nextZoom)
      const nextScale = STAGE_PX / nextRect.sw
      const nextMaxPanX = Math.max(0, natural.w - nextRect.sw)
      const nextMaxPanY = Math.max(0, natural.h - nextRect.sh)
      if (nextMaxPanX > 0) {
        setPanX(clamp(pinchRef.current.startPanX - (dx / nextScale) * (2 / nextMaxPanX), -1, 1))
      }
      if (nextMaxPanY > 0) {
        setPanY(clamp(pinchRef.current.startPanY - (dy / nextScale) * (2 / nextMaxPanY), -1, 1))
      }
    } else if (pointersRef.current.size === 1 && dragRef.current && dragRef.current.pointerId === e.pointerId) {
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
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {
      /* ignore */
    }
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2) {
      pinchRef.current = null
    }
    if (pointersRef.current.size === 1) {
      const [[remainingId, remainingPt]] = Array.from(pointersRef.current.entries())
      dragRef.current = { pointerId: remainingId, x: remainingPt.x, y: remainingPt.y, panX, panY }
    } else if (pointersRef.current.size === 0) {
      dragRef.current = null
    }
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
          Drag or use arrow keys to move, and pinch or use the slider (+ / −) to zoom in on the exact circle that shows as your avatar. We compress it tiny so it loads fast and stays crystal clear.
        </p>

        <div
          ref={stageRef}
          className="avatar-crop-stage"
          style={{ width: STAGE_PX, height: STAGE_PX }}
          tabIndex={0}
          role="group"
          onKeyDown={(e) => {
            const step = 0.15
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              setPanX((p) => clamp(p + step, -1, 1))
            } else if (e.key === 'ArrowRight') {
              e.preventDefault()
              setPanX((p) => clamp(p - step, -1, 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setPanY((p) => clamp(p + step, -1, 1))
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setPanY((p) => clamp(p - step, -1, 1))
            } else if (e.key === '+' || e.key === '=') {
              e.preventDefault()
              setZoom((z) => clamp(z + 0.25, 1, AVATAR_MAX_ZOOM))
            } else if (e.key === '-') {
              e.preventDefault()
              setZoom((z) => clamp(z - 0.25, 1, AVATAR_MAX_ZOOM))
            } else if (e.key === 'Home') {
              e.preventDefault()
              setPanX(0)
              setPanY(0)
              setZoom(1)
            }
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Drag or use arrow keys to move, pinch or use plus and minus to zoom your profile photo"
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
            max={AVATAR_MAX_ZOOM}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            style={{ ['--range-fill' as string]: `${Math.round(((zoom - 1) / (AVATAR_MAX_ZOOM - 1)) * 100)}%` }}
            className="cozy-range min-h-[44px] w-full"
          />
        </label>

        <button
          type="button"
          className="btn-soft !min-h-[44px] !px-4 text-xs"
          onClick={() => {
            setPanX(0)
            setPanY(0)
            setZoom(1)
          }}
        >
          Center
        </button>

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
