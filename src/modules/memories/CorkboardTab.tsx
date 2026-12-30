import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { MemorySlideshow } from '../../components/MemorySlideshow'
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, PlayIcon, RotateLeftIcon, RotateRightIcon } from '../../components/CuteIcons'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor, isPhotoFile } from '../../lib/image'
import {
  CORKBOARD_STICKERS,
  MAX_CORKBOARD_STICKERS,
  clampCorkboardCoords,
  defaultPinLayout,
  normalizeCorkboardStickers,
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
import { ReactionBar } from '../../components/ReactionBar'
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const CORKBOARD_COLUMNS = 'id, created_at, created_by, photo_path, caption, x, y, rotation, z, stickers, deleted_at'
const VISIT_KEY_PREFIX = 'olc:corkboard-last-visit:'

interface DragState {
  id: string
  pointerId: number
  startClientX: number
  startClientY: number
  origX: number
  origY: number
  lastX: number
  lastY: number
  origZ: number
  nextZ: number
  moved: boolean
}

export function CorkboardTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const boardRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const draggingIdRef = useRef<string | null>(null)
  const pendingPatchesRef = useRef<Map<string, Partial<CorkboardItemRow>>>(new Map())
  const saveTimersRef = useRef<Map<string, number>>(new Map())

  const [pins, setPins] = useState<CorkboardItemRow[]>([])
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [activePinId, setActivePinId] = useState<string | null>(null)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [captionDraft, setCaptionDraft] = useState('')
  const [slideshowOpen, setSlideshowOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [prevVisitIso, setPrevVisitIso] = useState<string | null>(null)

  useEffect(() => {
    if (!meId) return
    void sweepExpiredSoftDeletedMemories(meId)
    try {
      const key = `${VISIT_KEY_PREFIX}${meId}`
      const saved = window.localStorage.getItem(key)
      setPrevVisitIso(saved)
      window.localStorage.setItem(key, new Date().toISOString())
    } catch {
      // Ignore storage access errors in private browsing.
    }
  }, [meId])

  useEffect(() => {
    if (!activePinId) return
    void fetchReactionsForTargets('corkboard_items', [activePinId]).then((map) =>
      setReactionsMap((prev) => new Map([...prev, ...map])),
    )
  }, [activePinId])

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
        .order('z', { ascending: false })
        .limit(80)
      if (error) throw error
      return ((data ?? []) as CorkboardItemRow[])
        .reverse()
        .map((row) => ({
          ...row,
          stickers: normalizeCorkboardStickers(row.stickers),
        }))
    },
    `corkboard|${meId}`,
  )

  useEffect(() => {
    if (!loaded.data || draggingIdRef.current) return
    setPins(
      loaded.data.map((row) => {
        const pending = pendingPatchesRef.current.get(row.id)
        return pending ? { ...row, ...pending } : row
      }),
    )
  }, [loaded.data])

  useRealtimeTables(['corkboard_items'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')
  const activePin = activePinId ? (pins.find((p) => p.id === activePinId) ?? null) : null
  const activeMine = Boolean(activePin && activePin.created_by === meId)

  const prevVisitMs = prevVisitIso ? Date.parse(prevVisitIso) : NaN
  const isFreshPin = (pin: CorkboardItemRow): boolean => {
    if (!Number.isFinite(prevVisitMs) || pin.created_by === meId) return false
    const createdMs = Date.parse(pin.created_at)
    return Number.isFinite(createdMs) && createdMs > prevVisitMs
  }
  const hasFreshPins = pins.some(isFreshPin)

  function clearPendingKeys(id: string, patch: Partial<CorkboardItemRow>) {
    const current = pendingPatchesRef.current.get(id)
    if (!current) return
    const remaining: Partial<CorkboardItemRow> = { ...current }
    for (const key of Object.keys(patch) as Array<keyof typeof patch>) {
      if (remaining[key] === patch[key]) delete remaining[key]
    }
    if (Object.keys(remaining).length === 0) pendingPatchesRef.current.delete(id)
    else pendingPatchesRef.current.set(id, remaining)
  }

  function persistPatch(
    id: string,
    patch: Partial<Pick<CorkboardItemRow, 'x' | 'y' | 'rotation' | 'z' | 'caption' | 'stickers'>>,
  ) {
    if (Object.keys(patch).length === 0) return
    const merged = { ...(pendingPatchesRef.current.get(id) ?? {}), ...patch }
    pendingPatchesRef.current.set(id, merged)
    void supabase
      .from('corkboard_items')
      .update(patch)
      .eq('id', id)
      .then(({ error }) => {
        if (error) {
          clearPendingKeys(id, patch)
          show({ message: SAVE_PROBLEM })
          void loaded.reload()
          return
        }
        clearPendingKeys(id, patch)
      })
  }

  function schedulePersist(id: string, patch: Partial<Pick<CorkboardItemRow, 'x' | 'y' | 'rotation' | 'z' | 'caption' | 'stickers'>>) {
    const merged = { ...(pendingPatchesRef.current.get(id) ?? {}), ...patch }
    pendingPatchesRef.current.set(id, merged)
    const existing = saveTimersRef.current.get(id)
    if (existing) window.clearTimeout(existing)
    const timer = window.setTimeout(() => {
      saveTimersRef.current.delete(id)
      const latest = pendingPatchesRef.current.get(id) ?? patch
      persistPatch(id, latest)
    }, 450)
    saveTimersRef.current.set(id, timer)
  }

  function allocateTopZ(id: string): number {
    const maxZ = pins.reduce((m, p) => Math.max(m, p.z), 0)
    if (maxZ < 950) return Math.min(1000, maxZ + 1)
    // Compact layer numbers back to 1..N when z approaches the DB check constraint ceiling (1000) (S2).
    const sorted = [...pins].sort((a, b) => a.z - b.z)
    const updates: Array<{ id: string; z: number }> = []
    let next = 1
    for (const p of sorted) {
      if (p.id === id) continue
      if (p.z !== next) updates.push({ id: p.id, z: next })
      next += 1
    }
    const topZ = next
    setPins((prev) =>
      prev.map((p) => {
        if (p.id === id) return { ...p, z: topZ }
        const hit = updates.find((u) => u.id === p.id)
        return hit ? { ...p, z: hit.z } : p
      }),
    )
    for (const u of updates) persistPatch(u.id, { z: u.z })
    return topZ
  }

  function applyPinUpdate(
    id: string,
    patch: Partial<Pick<CorkboardItemRow, 'x' | 'y' | 'rotation' | 'z' | 'caption' | 'stickers'>>,
    immediate = false,
  ) {
    const current = pins.find((item) => item.id === id)
    if (!current) return
    const nextPatch: Partial<Pick<CorkboardItemRow, 'x' | 'y' | 'rotation' | 'z' | 'caption' | 'stickers'>> = { ...patch }
    if (nextPatch.x !== undefined || nextPatch.y !== undefined || nextPatch.rotation !== undefined || nextPatch.z !== undefined) {
      const clamped = clampCorkboardCoords(
        nextPatch.x ?? current.x,
        nextPatch.y ?? current.y,
        nextPatch.rotation ?? current.rotation,
        nextPatch.z ?? current.z,
      )
      if (nextPatch.x !== undefined) nextPatch.x = clamped.x
      if (nextPatch.y !== undefined) nextPatch.y = clamped.y
      if (nextPatch.rotation !== undefined) nextPatch.rotation = clamped.rotation
      if (nextPatch.z !== undefined) nextPatch.z = clamped.z
    }
    if (nextPatch.stickers !== undefined) {
      nextPatch.stickers = normalizeCorkboardStickers(nextPatch.stickers)
    }
    setPins((prev) => prev.map((item) => (item.id === id ? { ...item, ...nextPatch } : item)))
    if (immediate) {
      const existing = saveTimersRef.current.get(id)
      if (existing) {
        window.clearTimeout(existing)
        saveTimersRef.current.delete(id)
      }
      persistPatch(id, nextPatch)
    } else {
      schedulePersist(id, nextPatch)
    }
  }

  function openInspector(pin: CorkboardItemRow) {
    setActivePinId(pin.id)
    setCaptionDraft(pin.caption ?? '')
  }

  function onPinPointerDown(pin: CorkboardItemRow, e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const maxZ = pins.reduce((m, p) => Math.max(m, p.z), 0)
    const nextZ = pin.z >= maxZ && maxZ > 0 ? pin.z : Math.min(1000, maxZ + 1)
    dragRef.current = {
      id: pin.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pin.x,
      origY: pin.y,
      lastX: pin.x,
      lastY: pin.y,
      origZ: pin.z,
      nextZ,
      moved: false,
    }
    draggingIdRef.current = pin.id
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
    const clamped = clampCorkboardCoords(nextX, nextY, pin.rotation, d.nextZ)
    d.lastX = clamped.x
    d.lastY = clamped.y
    setPins((prev) => prev.map((p) => (p.id === pin.id ? { ...p, x: clamped.x, y: clamped.y, z: clamped.z } : p)))
  }

  function onPinPointerEnd(pin: CorkboardItemRow, e: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const d = dragRef.current
    if (!d || d.id !== pin.id || d.pointerId !== e.pointerId) return
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {
      // Ignore if pointer capture was already released.
    }
    dragRef.current = null
    draggingIdRef.current = null
    setDraggingId(null)
    if (cancelled) {
      setPins((prev) => prev.map((p) => (p.id === pin.id ? { ...p, x: d.origX, y: d.origY, z: d.origZ } : p)))
      return
    }
    if (!d.moved) {
      openInspector(pin)
      return
    }
    const existing = saveTimersRef.current.get(pin.id)
    if (existing) {
      window.clearTimeout(existing)
      saveTimersRef.current.delete(pin.id)
    }
    const clamped = clampCorkboardCoords(d.lastX, d.lastY, pin.rotation, d.nextZ)
    persistPatch(pin.id, { x: clamped.x, y: clamped.y, z: clamped.z })
  }

  async function onUploadPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !profile || uploading) return
    if (!isPhotoFile(file)) {
      show({ message: 'Please pick a photo file.' })
      return
    }

    setUploading(true)
    try {
      const compressed = await compressImage(file)
      const ext = imageExtensionFor(compressed)
      const path = `corkboard/${profile.id}/${makeUuid()}.${ext}`
      const layout = defaultPinLayout(pins.length)

      const res = await uploadWithRollback<{ id?: string } | null>({
        bucket: 'memories',
        path,
        file: compressed,
        contentType: compressed.type || 'image/webp',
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
              stickers: [],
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
    const current = pins.find((p) => p.id === id)
    if (!current) return
    applyPinUpdate(id, { x: current.x + dx, y: current.y + dy }, true)
  }

  function rotatePin(id: string, nextRot: number) {
    const clampedRot = Math.max(-15, Math.min(15, nextRot))
    applyPinUpdate(id, { rotation: clampedRot }, true)
  }

  function bringToFront(id: string) {
    const nextZ = allocateTopZ(id)
    applyPinUpdate(id, { z: nextZ }, true)
  }

  function toggleSticker(id: string, stickerId: string) {
    if (stickerId === 'pushpin') return
    const current = pins.find((p) => p.id === id)
    if (!current) return
    const has = current.stickers.includes(stickerId)
    if (!has && current.stickers.length >= MAX_CORKBOARD_STICKERS) {
      show({ message: `You can add up to ${MAX_CORKBOARD_STICKERS} stickers per photo.` })
      return
    }
    const nextStickers = has
      ? current.stickers.filter((s) => s !== stickerId)
      : [...current.stickers, stickerId].slice(0, MAX_CORKBOARD_STICKERS)
    applyPinUpdate(id, { stickers: nextStickers }, true)
  }

  function saveCaption() {
    if (!activePin || !activeMine) return
    const trimmed = captionDraft.trim().slice(0, 140)
    applyPinUpdate(activePin.id, { caption: trimmed || null }, true)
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
          const { data: restored, error: undoErr } = await supabase
            .from('corkboard_items')
            .update({ deleted_at: null })
            .eq('id', pin.id)
            .select('id')
          if (undoErr) {
            show({ message: SAVE_PROBLEM })
            return
          }
          if (!restored || restored.length === 0) {
            show({ message: 'That photo was already permanently removed.' })
            await Promise.all([loaded.reload(), refresh()])
            return
          }
          show({ message: 'Photo pinned back 📌' })
          await Promise.all([loaded.reload(), refresh()])
        })()
      },
    })

    await Promise.all([loaded.reload(), refresh()])
  }

  const renderSticker = (id: string) => {
    if (id === 'tape') {
      return (
        <svg viewBox="0 0 44 16" aria-label="Washi tape" className="h-4 w-11 opacity-85 drop-shadow-sm">
          <path d="M2 2 L42 1 L40 15 L1 14 Z" fill="#f7c8d6" />
          <path d="M8 2 L14 14 M22 1 L28 15 M35 1 L39 14" stroke="#fff7fb" strokeWidth="1.5" strokeOpacity="0.6" />
        </svg>
      )
    }
    return CORKBOARD_STICKERS.find((s) => s.id === id)?.emoji ?? id
  }

  async function tidyBoard() {
    if (pins.length === 0) return
    const cols = pins.length <= 2 ? pins.length : pins.length <= 6 ? 3 : 4
    const rows = Math.ceil(pins.length / cols)
    for (let i = 0; i < pins.length; i += 1) {
      const col = i % cols
      const row = Math.floor(i / cols)
      const x = Math.round(((col + 0.5) / cols) * 84 + 8)
      const y = Math.round(((row + 0.5) / rows) * 76 + 12)
      const rotation = i % 2 === 0 ? -2 : 2
      applyPinUpdate(pins[i].id, { x, y, rotation, z: i + 1 }, true)
    }
    show({ message: 'Board tidied up for us ✨' })
  }

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <ModuleHeaderAction>
        <label className="btn-primary inline-flex min-h-[44px] cursor-pointer items-center !px-4 text-sm">
          {uploading ? 'Pinning…' : 'Pin a photo 📌'}
          <input
            type="file"
            accept="image/*,.heic,.heif"
            disabled={uploading}
            className="sr-only"
            onChange={(e) => void onUploadPhoto(e)}
          />
        </label>
      </ModuleHeaderAction>
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0 flex-1 pr-1">
          <p className="text-sm leading-snug text-ink-soft">
            Drag Polaroids around, tap any pin to add captions or stickers, and arrange together.
          </p>
          {hasFreshPins && (
            <p className="mt-1 text-xs font-semibold text-primary">
              psst, something new on the board ✨
            </p>
          )}
        </div>
        {pins.length > 0 && (
          <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <button
              type="button"
              onClick={() => setSlideshowOpen(true)}
              className="btn-soft !min-h-[38px] whitespace-nowrap !px-3 text-xs font-semibold"
            >
              <PlayIcon className="h-3.5 w-3.5" />
              <span>Play our story</span>
            </button>
            {pins.length > 1 && (
              <button
                type="button"
                onClick={() => void tidyBoard()}
                className="btn-soft !min-h-[38px] whitespace-nowrap !px-3 text-xs font-semibold"
              >
                Tidy up for us ✨
              </button>
            )}
          </div>
        )}
      </div>

      <MemorySlideshow
        open={slideshowOpen}
        onClose={() => setSlideshowOpen(false)}
        items={pins.map((p) => ({
          id: p.id,
          bucket: 'memories',
          photo_path: p.photo_path,
          caption: p.caption || 'A favorite moment together',
        }))}
      />

      {pins.length === 0 && !loaded.loading && (
        <EmptyState title="The board's feeling a bit bare">
          Got a favorite snapshot? Pin it above — drag it anywhere, tilt it gently, and decorate with cute stickers. 📌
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
            const stickersToShow = normalizeCorkboardStickers(pin.stickers)
            const fresh = isFreshPin(pin)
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
                className={`cork-pin ${isDragging ? 'cork-pin-dragging' : ''} ${fresh ? 'cork-pin-fresh' : ''}`}
              >
                <span className="cork-pushpin" aria-hidden="true" />
                {stickersToShow[0] && (
                  <span
                    data-pin-sticker="left"
                    aria-hidden="true"
                    className="cork-corner-sticker cork-corner-sticker-left"
                  >
                    {renderSticker(stickersToShow[0])}
                  </span>
                )}
                {stickersToShow[1] && (
                  <span
                    data-pin-sticker="right"
                    aria-hidden="true"
                    className="cork-corner-sticker cork-corner-sticker-right"
                  >
                    {renderSticker(stickersToShow[1])}
                  </span>
                )}
                <div
                  role="button"
                  tabIndex={0}
                  draggable={false}
                  data-pin-handle={pin.id}
                  aria-label={pin.caption ? `Pinned photo: ${pin.caption}. Drag to move or tap to edit.` : 'Pinned photo. Drag to move or tap to edit.'}
                  onDragStart={(e) => e.preventDefault()}
                  onPointerDown={(e) => onPinPointerDown(pin, e)}
                  onPointerMove={(e) => onPinPointerMove(pin, e)}
                  onPointerUp={(e) => onPinPointerEnd(pin, e, false)}
                  onPointerCancel={(e) => onPinPointerEnd(pin, e, true)}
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

            <p className="text-center text-xs text-ink-soft">
              {activeMine ? 'Pinned by you' : `Pinned by ${otherName}`} · position {Math.round(activePin.x)}%, {Math.round(activePin.y)}% · tilt {activePin.rotation}°
            </p>

            {/* Caption editor (creator only) */}
            {activeMine ? (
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
            ) : (
              activePin.caption && (
                <div className="rounded-2xl bg-bg px-4 py-3 text-center">
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-xl text-ink">
                    <LinkedText text={activePin.caption} />
                  </p>
                </div>
              )
            )}

            {/* Accessible position & rotation controls */}
            <div className="flex flex-col gap-3 rounded-2xl bg-bg p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Move &amp; tilt
              </p>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex items-center gap-1.5" role="group" aria-label="Nudge position">
                  <button
                    type="button"
                    aria-label="Nudge left"
                    onClick={() => nudgePin(activePin.id, -8, 0)}
                    className="btn-soft flex h-10 w-10 !min-h-[40px] !min-w-[40px] items-center justify-center !rounded-xl !p-0"
                  >
                    <ArrowLeftIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge up"
                    onClick={() => nudgePin(activePin.id, 0, -8)}
                    className="btn-soft flex h-10 w-10 !min-h-[40px] !min-w-[40px] items-center justify-center !rounded-xl !p-0"
                  >
                    <ArrowUpIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge down"
                    onClick={() => nudgePin(activePin.id, 0, 8)}
                    className="btn-soft flex h-10 w-10 !min-h-[40px] !min-w-[40px] items-center justify-center !rounded-xl !p-0"
                  >
                    <ArrowDownIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge right"
                    onClick={() => nudgePin(activePin.id, 8, 0)}
                    className="btn-soft flex h-10 w-10 !min-h-[40px] !min-w-[40px] items-center justify-center !rounded-xl !p-0"
                  >
                    <ArrowRightIcon className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="segmented-tray inline-grid grid-cols-3" role="group" aria-label="Tilt">
                    <button
                      type="button"
                      aria-label="Rotate counter-clockwise"
                      onClick={() => rotatePin(activePin.id, activePin.rotation - 5)}
                      className="segmented-btn !min-h-[36px] !px-2.5 text-xs"
                    >
                      <RotateLeftIcon className="h-3.5 w-3.5" />
                      <span>-5°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rotatePin(activePin.id, 0)}
                      className={`segmented-btn !min-h-[36px] !px-2.5 text-xs ${activePin.rotation === 0 ? 'segmented-btn-active' : ''}`}
                    >
                      0°
                    </button>
                    <button
                      type="button"
                      aria-label="Rotate clockwise"
                      onClick={() => rotatePin(activePin.id, activePin.rotation + 5)}
                      className="segmented-btn !min-h-[36px] !px-2.5 text-xs"
                    >
                      <RotateRightIcon className="h-3.5 w-3.5" />
                      <span>+5°</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => bringToFront(activePin.id)}
                    className="btn-soft !min-h-[40px] !px-3.5 text-xs font-semibold"
                  >
                    Bring to front
                  </button>
                </div>
              </div>
            </div>

            {/* Stickers */}
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-ink">
                Stickers ({activePin.stickers.length}/{MAX_CORKBOARD_STICKERS})
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {CORKBOARD_STICKERS.map((st) => {
                  const active = activePin.stickers.includes(st.id)
                  const limitReached = !active && activePin.stickers.length >= MAX_CORKBOARD_STICKERS
                  return (
                    <button
                      key={st.id}
                      type="button"
                      disabled={limitReached}
                      aria-pressed={active}
                      onClick={() => toggleSticker(activePin.id, st.id)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-2xl px-2 text-xs font-semibold transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm ${
                        active ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                      }`}
                    >
                      {st.id === 'tape' ? renderSticker('tape') : st.emoji}{' '}
                      <span className="truncate">{st.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <ReactionBar
              targetTable="corkboard_items"
              targetId={activePin.id}
              reactions={reactionsMap.get(activePin.id) ?? []}
              onChange={handleReactionChange}
            />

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
