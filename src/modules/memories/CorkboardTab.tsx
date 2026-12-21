import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, compressImage } from '../../lib/image'
import {
  CORKBOARD_STICKERS,
  clampCorkboardCoords,
  defaultPinLayout,
  type CorkboardItemRow,
} from '../../lib/memories'
import {
  cancelMemoryHardDelete,
  hardDeleteCorkboardItem,
  scheduleMemoryHardDelete,
  sweepExpiredSoftDeletedMemories,
} from '../../lib/memoryCleanup'
import { preferredName } from '../../lib/names'
import { dismissLocalNotification, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const CORKBOARD_COLUMNS = 'id, created_at, created_by, photo_path, caption, x, y, rotation, z, stickers, deleted_at'

function makeUuid(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

interface DragState {
  id: string
  pointerId: number
  startClientX: number
  startClientY: number
  origX: number
  origY: number
  moved: boolean
}

export function CorkboardTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const boardRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const saveTimersRef = useRef<Map<string, number>>(new Map())

  const [pins, setPins] = useState<CorkboardItemRow[]>([])
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [activePinId, setActivePinId] = useState<string | null>(null)
  const [captionDraft, setCaptionDraft] = useState('')
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!meId) return
    void sweepExpiredSoftDeletedMemories(meId)
  }, [meId])

  useEffect(() => {
    const timers = saveTimersRef.current
    return () => {
      for (const t of timers.values()) window.clearTimeout(t)
      timers.clear()
    }
  }, [])

  const loaded = useLoad<CorkboardItemRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('corkboard_items')
        .select(CORKBOARD_COLUMNS)
        .is('deleted_at', null)
        .order('z', { ascending: true })
        .limit(80)
      if (error) throw error
      return ((data ?? []) as CorkboardItemRow[]).map((row) => ({
        ...row,
        stickers: Array.isArray(row.stickers) ? row.stickers.filter((s): s is string => typeof s === 'string') : [],
      }))
    },
    `corkboard|${meId}`,
  )

  useEffect(() => {
    if (loaded.data && !draggingId) {
      setPins(loaded.data)
    }
  }, [loaded.data, draggingId])

  useRealtimeTables(['corkboard_items'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')
  const activePin = activePinId ? (pins.find((p) => p.id === activePinId) ?? null) : null
  const activeMine = Boolean(activePin && activePin.created_by === meId)

  function schedulePersist(id: string, patch: Partial<Pick<CorkboardItemRow, 'x' | 'y' | 'rotation' | 'z' | 'caption' | 'stickers'>>) {
    const existing = saveTimersRef.current.get(id)
    if (existing) window.clearTimeout(existing)
    const timer = window.setTimeout(() => {
      saveTimersRef.current.delete(id)
      void supabase
        .from('corkboard_items')
        .update(patch)
        .eq('id', id)
        .then(({ error }) => {
          if (error) show({ message: SAVE_PROBLEM })
        })
    }, 450)
    saveTimersRef.current.set(id, timer)
  }

  function applyPinUpdate(
    id: string,
    updater: (prev: CorkboardItemRow) => CorkboardItemRow,
    immediate = false,
  ) {
    const current = pins.find((item) => item.id === id)
    if (!current) return
    const updated = updater(current)
    const clamped = clampCorkboardCoords(updated.x, updated.y, updated.rotation, updated.z)
    const finalRow: CorkboardItemRow = { ...updated, ...clamped }
    setPins((prev) => prev.map((item) => (item.id === id ? finalRow : item)))
    const patch = {
      x: finalRow.x,
      y: finalRow.y,
      rotation: finalRow.rotation,
      z: finalRow.z,
      caption: finalRow.caption,
      stickers: finalRow.stickers,
    }
    if (immediate) {
      const existing = saveTimersRef.current.get(id)
      if (existing) {
        window.clearTimeout(existing)
        saveTimersRef.current.delete(id)
      }
      void supabase
        .from('corkboard_items')
        .update(patch)
        .eq('id', id)
        .then(({ error }) => {
          if (error) show({ message: SAVE_PROBLEM })
        })
    } else {
      schedulePersist(id, patch)
    }
  }

  function openInspector(pin: CorkboardItemRow) {
    setActivePinId(pin.id)
    setCaptionDraft(pin.caption ?? '')
  }

  function onPinPointerDown(pin: CorkboardItemRow, e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = {
      id: pin.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pin.x,
      origY: pin.y,
      moved: false,
    }
    setDraggingId(pin.id)
  }

  function onPinPointerMove(pin: CorkboardItemRow, e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    const board = boardRef.current
    if (!d || d.id !== pin.id || d.pointerId !== e.pointerId || !board) return
    const dxPx = e.clientX - d.startClientX
    const dyPx = e.clientY - d.startClientY
    if (Math.hypot(dxPx, dyPx) >= 6) {
      d.moved = true
    }
    if (!d.moved) return
    const rect = board.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nextX = d.origX + (dxPx / rect.width) * 100
    const nextY = d.origY + (dyPx / rect.height) * 100
    const clamped = clampCorkboardCoords(nextX, nextY, pin.rotation, pin.z)
    setPins((prev) => prev.map((p) => (p.id === pin.id ? { ...p, x: clamped.x, y: clamped.y } : p)))
  }

  function onPinPointerEnd(pin: CorkboardItemRow, e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (!d || d.id !== pin.id || d.pointerId !== e.pointerId) return
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    dragRef.current = null
    setDraggingId(null)
    if (!d.moved) {
      openInspector(pin)
      return
    }
    const latest = pins.find((p) => p.id === pin.id) ?? pin
    const clamped = clampCorkboardCoords(latest.x, latest.y, latest.rotation, latest.z)
    schedulePersist(pin.id, { x: clamped.x, y: clamped.y })
  }

  async function onUploadPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !profile || uploading) return
    if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
      show({ message: 'Please pick a photo file.' })
      return
    }

    setUploading(true)
    try {
      const compressed = await compressImage(file)
      const path = `corkboard/${profile.id}/${makeUuid()}.webp`
      const layout = defaultPinLayout(pins.length)

      const res = await uploadWithRollback<{ id?: string } | null>({
        bucket: 'memories',
        path,
        file: compressed,
        contentType: 'image/webp',
        insertRow: async () =>
          supabase
            .from('corkboard_items')
            .insert({
              photo_path: path,
              caption: null,
              x: layout.x,
              y: layout.y,
              rotation: layout.rotation,
              z: layout.z,
              stickers: ['pushpin'],
            })
            .select('id')
            .single(),
      })

      if (res.error) {
        show({ message: SAVE_PROBLEM })
        return
      }

      softHaptic()
      show({ message: 'Pinned to the corkboard 📌' })
      const createdId = (res.data as { id?: string } | null)?.id
      if (createdId && other) {
        void sendPushNotice({
          type: 'corkboard',
          tag: `corkboard-${createdId}`,
          title: `📌 ${myName} pinned a photo`,
          body: 'Peek at the Photo Corkboard!',
          url: PATHS.corkboard,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      show({ message: err instanceof ImageError ? err.message : SAVE_PROBLEM })
    } finally {
      setUploading(false)
    }
  }

  function nudgePin(id: string, dx: number, dy: number) {
    applyPinUpdate(id, (p) => ({ ...p, x: p.x + dx, y: p.y + dy }), true)
  }

  function rotatePin(id: string, nextRot: number) {
    const clampedRot = Math.max(-15, Math.min(15, nextRot))
    applyPinUpdate(id, (p) => ({ ...p, rotation: clampedRot }), true)
  }

  function bringToFront(id: string) {
    const maxZ = pins.reduce((m, p) => Math.max(m, p.z), 0)
    applyPinUpdate(id, (p) => ({ ...p, z: Math.min(1000, maxZ + 1) }), true)
  }

  function toggleSticker(id: string, stickerId: string) {
    applyPinUpdate(
      id,
      (p) => {
        const has = p.stickers.includes(stickerId)
        return {
          ...p,
          stickers: has ? p.stickers.filter((s) => s !== stickerId) : [...p.stickers, stickerId],
        }
      },
      true,
    )
  }

  function saveCaption() {
    if (!activePin) return
    const trimmed = captionDraft.trim().slice(0, 140)
    applyPinUpdate(activePin.id, (p) => ({ ...p, caption: trimmed || null }), true)
    show({ message: 'Caption saved 📌' })
  }

  async function softDeletePin(pin: CorkboardItemRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase
      .from('corkboard_items')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', pin.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setActivePinId(null)
    void dismissLocalNotification(`corkboard-${pin.id}`)
    scheduleMemoryHardDelete(
      'corkboard',
      pin.id,
      async () => {
        await hardDeleteCorkboardItem(pin.id, pin.photo_path)
        if (other) {
          void sendPushNotice({
            type: 'corkboard',
            tag: `corkboard-${pin.id}`,
            title: 'Our Little Home',
            body: 'A corkboard photo was removed.',
            url: PATHS.corkboard,
            renotify: false,
            replace: true,
            keepDeletedSkip: true,
          })
        }
        await Promise.all([loaded.reload(), refresh()])
      },
      10_500,
      pin.photo_path,
    )

    show({
      message: 'Photo unpinned',
      actionLabel: 'Undo',
      durationMs: 10_000,
      onAction: () => {
        cancelMemoryHardDelete('corkboard', pin.id)
        void (async () => {
          const { error: undoErr } = await supabase
            .from('corkboard_items')
            .update({ deleted_at: null })
            .eq('id', pin.id)
          if (undoErr) {
            show({ message: SAVE_PROBLEM })
            return
          }
          show({ message: 'Photo pinned back 📌' })
          await Promise.all([loaded.reload(), refresh()])
        })()
      },
    })

    await Promise.all([loaded.reload(), refresh()])
  }

  const stickerEmoji = (id: string) => CORKBOARD_STICKERS.find((s) => s.id === id)?.emoji ?? id

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold text-ink">📌 Photo Corkboard</h2>
          <p className="text-sm text-ink-soft">
            Drag Polaroids around, tap any pin to add captions or stickers, and arrange together.
          </p>
        </div>
        <label className="btn-primary inline-flex min-h-[44px] cursor-pointer items-center">
          {uploading ? 'Pinning…' : 'Pin a photo 📌'}
          <input
            type="file"
            accept="image/*,.heic,.heif"
            disabled={uploading}
            className="sr-only"
            onChange={(e) => void onUploadPhoto(e)}
          />
        </label>
      </div>

      {pins.length === 0 && !loaded.loading && (
        <EmptyState title="An empty corkboard waiting for photos">
          Pin a favourite snapshot above — drag it anywhere, tilt it gently, and decorate with cute stickers.
        </EmptyState>
      )}

      {pins.length > 0 && (
        <div
          ref={boardRef}
          data-testid="corkboard-surface"
          aria-label="Photo corkboard"
          className="corkboard-surface w-full"
        >
          {pins.map((pin) => {
            const isDragging = draggingId === pin.id
            const stickersToShow = pin.stickers.filter((s) => s !== 'pushpin').slice(0, 4)
            return (
              <div
                key={pin.id}
                data-pin-id={pin.id}
                style={{
                  left: `${pin.x}%`,
                  top: `${pin.y}%`,
                  zIndex: isDragging ? 999 : pin.z,
                  transform: `translate(-50%, -50%) rotate(${pin.rotation}deg)`,
                }}
                className={`cork-pin ${isDragging ? 'cork-pin-dragging' : ''}`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  data-pin-handle={pin.id}
                  aria-label={pin.caption ? `Pinned photo: ${pin.caption}. Drag to move or tap to edit.` : 'Pinned photo. Drag to move or tap to edit.'}
                  onPointerDown={(e) => onPinPointerDown(pin, e)}
                  onPointerMove={(e) => onPinPointerMove(pin, e)}
                  onPointerUp={(e) => onPinPointerEnd(pin, e)}
                  onPointerCancel={(e) => onPinPointerEnd(pin, e)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openInspector(pin)
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault()
                      nudgePin(pin.id, -5, 0)
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault()
                      nudgePin(pin.id, 5, 0)
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      nudgePin(pin.id, 0, -5)
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      nudgePin(pin.id, 0, 5)
                    }
                  }}
                  className="cork-pin-handle relative flex flex-col gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="cork-pushpin" aria-hidden="true" />
                  <div className="pointer-events-none overflow-hidden rounded-md bg-card2">
                    <SignedImage
                      bucket="memories"
                      path={pin.photo_path}
                      alt={pin.caption || 'Corkboard photo'}
                      fit="contain"
                      className="!p-0 !rounded-md"
                    />
                  </div>
                  {pin.caption && (
                    <p className="truncate px-1 text-center font-hand text-base leading-tight">
                      {pin.caption}
                    </p>
                  )}
                  {stickersToShow.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-0.5 text-sm" aria-hidden="true">
                      {stickersToShow.map((st) => (
                        <span key={st}>{stickerEmoji(st)}</span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Sheet
        open={Boolean(activePin)}
        onClose={() => {
          if (!busy) setActivePinId(null)
        }}
        title="Pinned photo"
        autoFocusField={false}
      >
        {activePin && (
          <div className="flex flex-col gap-4" data-typing-box="true">
            <SignedImage
              bucket="memories"
              path={activePin.photo_path}
              alt={activePin.caption || 'Corkboard photo'}
              fit="contain"
              expandable
              downloadName={`corkboard-${activePin.id.slice(0, 8)}.webp`}
            />

            <p className="text-xs text-ink-soft">
              {activeMine ? 'Pinned by you' : `Pinned by ${otherName}`} · position {Math.round(activePin.x)}%, {Math.round(activePin.y)}% · tilt {activePin.rotation}°
            </p>

            {/* Caption editor */}
            <div className="flex flex-col gap-2">
              <label htmlFor="corkboard-caption" className="text-sm font-semibold text-ink">
                Handwritten caption
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="corkboard-caption"
                  type="text"
                  maxLength={140}
                  value={captionDraft}
                  onChange={(e) => setCaptionDraft(e.target.value)}
                  placeholder="Write a tiny caption…"
                  className="field min-h-[44px] flex-1 font-hand text-lg"
                />
                <button type="button" onClick={saveCaption} className="btn-primary min-h-[44px]">
                  Save
                </button>
              </div>
            </div>

            {/* Accessible position & rotation controls */}
            <div className="flex flex-col gap-2 rounded-2xl bg-bg p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Move &amp; tilt
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-label="Nudge left"
                  onClick={() => nudgePin(activePin.id, -8, 0)}
                  className="btn-soft !min-h-[44px] !px-3.5 text-sm"
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Nudge up"
                  onClick={() => nudgePin(activePin.id, 0, -8)}
                  className="btn-soft !min-h-[44px] !px-3.5 text-sm"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="Nudge down"
                  onClick={() => nudgePin(activePin.id, 0, 8)}
                  className="btn-soft !min-h-[44px] !px-3.5 text-sm"
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label="Nudge right"
                  onClick={() => nudgePin(activePin.id, 8, 0)}
                  className="btn-soft !min-h-[44px] !px-3.5 text-sm"
                >
                  →
                </button>
                <button
                  type="button"
                  aria-label="Rotate counter-clockwise"
                  onClick={() => rotatePin(activePin.id, activePin.rotation - 5)}
                  className="btn-soft !min-h-[44px] !px-3 text-sm"
                >
                  ↺ -5°
                </button>
                <button
                  type="button"
                  onClick={() => rotatePin(activePin.id, 0)}
                  className="btn-soft !min-h-[44px] !px-3 text-sm"
                >
                  Straight
                </button>
                <button
                  type="button"
                  aria-label="Rotate clockwise"
                  onClick={() => rotatePin(activePin.id, activePin.rotation + 5)}
                  className="btn-soft !min-h-[44px] !px-3 text-sm"
                >
                  ↻ +5°
                </button>
                <button
                  type="button"
                  onClick={() => bringToFront(activePin.id)}
                  className="btn-soft !min-h-[44px] !px-3 text-sm"
                >
                  Bring to front
                </button>
              </div>
            </div>

            {/* Stickers */}
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-ink">Stickers</p>
              <div className="flex flex-wrap gap-2">
                {CORKBOARD_STICKERS.map((st) => {
                  const active = activePin.stickers.includes(st.id)
                  return (
                    <button
                      key={st.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleSticker(activePin.id, st.id)}
                      className={`min-h-[44px] rounded-full px-3 text-sm font-semibold ${
                        active ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                      }`}
                    >
                      {st.emoji} {st.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {activeMine && (
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void softDeletePin(activePin)}
                  className="btn-soft min-h-[44px] text-sm"
                >
                  Unpin &amp; delete photo
                </button>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  )
}
