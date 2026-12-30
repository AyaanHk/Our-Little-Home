import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EraserIcon, PalettePlusIcon, RedoIcon, UndoIcon } from '../../components/CuteIcons'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { EmptyState } from '../../components/EmptyState'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import {
  OFFLINE_QUEUE_EVENT,
  enqueueOfflineAction,
  isLikelyOfflineError,
  listOfflineQueue,
  type OfflineQueueItem,
} from '../../lib/offlineQueue'
import { supabase } from '../../lib/supabase'
import { DRAFT_KEY_PREFIX } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'

interface DoodleRow {
  id: string
  created_at: string
  created_by: string
  title: string | null
  photo_path: string
  pinned: boolean
}

interface DoodleDraft {
  dataUrl: string
  title: string
  hasStrokes: boolean
  savedAt: string
}

type PendingDoodleItem = Extract<OfflineQueueItem, { kind: 'doodle' }>

const CANVAS_BG = '#FFFDFB'
const MAX_HISTORY = 30

const PINNED_COLORS = [
  { hex: '#b84a62', name: 'Berry' },
  { hex: '#3b82f6', name: 'Sky' },
  { hex: '#10b981', name: 'Mint' },
  { hex: '#f59e0b', name: 'Honey' },
] as const

const CURATED_COLORS = [
  // Row 1: Cozy Brights
  { hex: '#b84a62', name: 'Berry' },
  { hex: '#f497b6', name: 'Pastel Pink' },
  { hex: '#f59e0b', name: 'Honey' },
  { hex: '#10b981', name: 'Mint' },
  { hex: '#3b82f6', name: 'Cobalt' },
  { hex: '#8b5cf6', name: 'Lavender' },
  // Row 2: Pastels
  { hex: '#fda4af', name: 'Blush' },
  { hex: '#fcd34d', name: 'Butter' },
  { hex: '#86efac', name: 'Matcha' },
  { hex: '#93c5fd', name: 'Baby Blue' },
  { hex: '#d8b4fe', name: 'Lilac' },
  { hex: '#fdba74', name: 'Peach' },
  // Row 3: Neutrals (5 + custom color picker = 6)
  { hex: '#1f1926', name: 'Ink Black' },
  { hex: '#5c506b', name: 'Plum Gray' },
  { hex: '#9ca3af', name: 'Silver' },
  { hex: '#78350f', name: 'Cocoa' },
  { hex: '#ffffff', name: 'White' },
] as const

const PINNED_HEX_SET = new Set<string>(PINNED_COLORS.map((c) => c.hex.toLowerCase()))
const SIZES = [3, 7, 14] as const
const STAMPS = ['💗', '⭐', '🌸'] as const

function doodleDraftKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}|doodle`
}

function readDoodleDraft(userId: string): DoodleDraft | null {
  if (!userId || typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(doodleDraftKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<DoodleDraft> | null
    if (!parsed || typeof parsed !== 'object') return null
    const dataUrl = typeof parsed.dataUrl === 'string' ? parsed.dataUrl : ''
    const title = typeof parsed.title === 'string' ? parsed.title : ''
    const hasStrokes = Boolean(parsed.hasStrokes)
    const savedAt = typeof parsed.savedAt === 'string' ? parsed.savedAt : ''
    if (!hasStrokes && !title.trim()) return null
    return { dataUrl, title, hasStrokes, savedAt: savedAt || new Date().toISOString() }
  } catch {
    return null
  }
}

function writeDoodleDraft(userId: string, draft: DoodleDraft): void {
  if (!userId || typeof localStorage === 'undefined') return
  try {
    if (!draft.hasStrokes && !draft.title.trim()) {
      localStorage.removeItem(doodleDraftKey(userId))
      return
    }
    localStorage.setItem(doodleDraftKey(userId), JSON.stringify(draft))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function clearDoodleDraft(userId: string): void {
  if (!userId || typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(doodleDraftKey(userId))
  } catch {
    // Ignore storage errors
  }
}

function listPendingDoodles(userId: string): PendingDoodleItem[] {
  if (!userId) return []
  return listOfflineQueue(userId).filter((item): item is PendingDoodleItem => item.kind === 'doodle')
}

export function DoodleTab() {
  const { profile } = useAuth()
  const { sendLiveEvent, subscribeLiveEvent } = useCornerData()
  const { show } = useToast()
  const meId = profile?.id ?? ''

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const colorWrapRef = useRef<HTMLDivElement>(null)
  const drawingRef = useRef(false)
  const drewInGestureRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)
  const historyRef = useRef<string[]>([])
  const historyIndexRef = useRef(-1)
  const hasStrokesRef = useRef(false)
  const titleRef = useRef('')
  const draftRestoredRef = useRef(false)
  const initUserRef = useRef<string>('')
  const pendingCountRef = useRef(0)

  const [activeColor, setActiveColor] = useState<string>(PINNED_COLORS[0].hex)
  const [size, setSize] = useState<number>(SIZES[1])
  const [isEraser, setIsEraser] = useState(false)
  const [stampMode, setStampMode] = useState<string | null>(null)
  const [isColorOpen, setIsColorOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [historyMeta, setHistoryMeta] = useState({ index: 0, length: 1 })
  const [draftRestoredAt, setDraftRestoredAt] = useState<string | null>(null)
  const [pendingDoodles, setPendingDoodles] = useState<PendingDoodleItem[]>(() => listPendingDoodles(meId))

  useEffect(() => {
    titleRef.current = title
  }, [title])

  const loaded = useLoad<DoodleRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('doodles')
        .select('id, created_at, created_by, title, photo_path, pinned')
        .order('created_at', { ascending: false })
        .limit(24)
      if (error) throw error
      return (data ?? []) as DoodleRow[]
    },
    `doodles|${meId}`,
  )

  useRealtimeTables(['doodles'], () => {
    void loaded.reload()
  })

  // Keep queued offline doodles in sync and reload gallery once OfflineBanner flushes them
  useEffect(() => {
    const syncPending = () => {
      const next = listPendingDoodles(meId)
      const prev = pendingCountRef.current
      pendingCountRef.current = next.length
      setPendingDoodles(next)
      if (prev > 0 && next.length < prev) {
        void loaded.reload()
      }
    }
    syncPending()
    window.addEventListener(OFFLINE_QUEUE_EVENT, syncPending)
    window.addEventListener('online', syncPending)
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, syncPending)
      window.removeEventListener('online', syncPending)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meId])

  const snapshotCanvas = useCallback((): string | null => {
    const c = canvasRef.current
    if (!c) return null
    try {
      return c.toDataURL('image/png')
    } catch {
      return null
    }
  }, [])

  const fillBlank = useCallback(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = CANVAS_BG
    ctx.fillRect(0, 0, c.width, c.height)
  }, [])

  const restoreDataUrl = useCallback(
    (dataUrl: string) => {
      const c = canvasRef.current
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      fillBlank()
      if (!dataUrl || typeof Image === 'undefined') return
      const img = new Image()
      img.onload = () => {
        const curCanvas = canvasRef.current
        const curCtx = curCanvas?.getContext('2d')
        if (!curCanvas || !curCtx) return
        curCtx.fillStyle = CANVAS_BG
        curCtx.fillRect(0, 0, curCanvas.width, curCanvas.height)
        curCtx.drawImage(img, 0, 0, curCanvas.width, curCanvas.height)
      }
      img.src = dataUrl
    },
    [fillBlank],
  )

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      index: historyIndexRef.current,
      length: historyRef.current.length,
    })
  }, [])

  const flushDraftNow = useCallback(
    (overrideDataUrl?: string | null) => {
      if (!meId) return
      const currentTitle = titleRef.current
      const strokes = hasStrokesRef.current
      if (!strokes && !currentTitle.trim()) {
        clearDoodleDraft(meId)
        return
      }
      const dataUrl =
        overrideDataUrl !== undefined
          ? overrideDataUrl
          : (snapshotCanvas() ?? historyRef.current[historyIndexRef.current] ?? '')
      if (!dataUrl && !currentTitle.trim()) return
      writeDoodleDraft(meId, {
        dataUrl: dataUrl || '',
        title: currentTitle,
        hasStrokes: strokes,
        savedAt: new Date().toISOString(),
      })
    },
    [meId, snapshotCanvas],
  )

  const pushHistory = useCallback(
    (explicitDataUrl?: string | null, markHasStrokes = true) => {
      const snap = explicitDataUrl !== undefined ? explicitDataUrl : snapshotCanvas()
      if (snap === null) return
      const base = historyRef.current.slice(0, historyIndexRef.current + 1)
      base.push(snap)
      if (base.length > MAX_HISTORY) {
        base.splice(0, base.length - MAX_HISTORY)
      }
      historyRef.current = base
      historyIndexRef.current = base.length - 1
      hasStrokesRef.current = markHasStrokes
      syncHistoryMeta()
      flushDraftNow(snap)
    },
    [flushDraftNow, snapshotCanvas, syncHistoryMeta],
  )

  const resetCanvasBlank = useCallback(
    (clearTitleAndDraft = true) => {
      fillBlank()
      const blank = snapshotCanvas() ?? ''
      historyRef.current = [blank]
      historyIndexRef.current = 0
      hasStrokesRef.current = false
      syncHistoryMeta()
      if (clearTitleAndDraft) {
        setTitle('')
        titleRef.current = ''
        setDraftRestoredAt(null)
        draftRestoredRef.current = false
        clearDoodleDraft(meId)
      }
    },
    [fillBlank, meId, snapshotCanvas, syncHistoryMeta],
  )

  // Initialize crisp canvas and restore any cached draft for this user
  useEffect(() => {
    if (initUserRef.current === meId && historyRef.current.length > 0) return
    initUserRef.current = meId
    fillBlank()
    const blank = snapshotCanvas() ?? ''
    const draft = readDoodleDraft(meId)
    if (draft) {
      if (draft.dataUrl) {
        restoreDataUrl(draft.dataUrl)
        historyRef.current = [blank, draft.dataUrl]
        historyIndexRef.current = 1
      } else {
        historyRef.current = [blank]
        historyIndexRef.current = 0
      }
      hasStrokesRef.current = draft.hasStrokes
      setTitle(draft.title)
      titleRef.current = draft.title
      setDraftRestoredAt(draft.savedAt)
      draftRestoredRef.current = true
      syncHistoryMeta()
    } else {
      historyRef.current = [blank]
      historyIndexRef.current = 0
      hasStrokesRef.current = false
      syncHistoryMeta()
    }
  }, [fillBlank, meId, restoreDataUrl, snapshotCanvas, syncHistoryMeta])

  // Debounced draft save when title changes
  useEffect(() => {
    if (!meId) return
    if (draftRestoredRef.current && !hasStrokesRef.current && !title.trim()) {
      clearDoodleDraft(meId)
      return
    }
    const timer = window.setTimeout(() => {
      flushDraftNow()
    }, 300)
    return () => window.clearTimeout(timer)
  }, [flushDraftNow, meId, title])

  // Flush draft on pagehide, visibilitychange (hidden), and unmount
  useEffect(() => {
    const onHide = () => {
      flushDraftNow()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushDraftNow()
    }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
      flushDraftNow()
    }
  }, [flushDraftNow])

  // Subscribe to live partner strokes over private corner-live channel (N-09)
  useEffect(() => {
    const unsub = subscribeLiveEvent('doodle_stroke', (payload) => {
      if (payload.by === meId) return
      const c = canvasRef.current
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      if (payload.kind === 'clear') {
        fillBlank()
        return
      }
      if (payload.kind === 'snapshot' && typeof payload.dataUrl === 'string') {
        restoreDataUrl(payload.dataUrl)
        return
      }
      if (payload.kind === 'stamp' && typeof payload.emoji === 'string') {
        ctx.font = '32px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(payload.emoji, Number(payload.x) || 0, Number(payload.y) || 0)
        return
      }
      if (
        typeof payload.x1 === 'number' &&
        typeof payload.y1 === 'number' &&
        typeof payload.x2 === 'number' &&
        typeof payload.y2 === 'number'
      ) {
        ctx.strokeStyle = typeof payload.color === 'string' ? payload.color : PINNED_COLORS[0].hex
        ctx.lineWidth = Number(payload.size) || 6
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(payload.x1, payload.y1)
        ctx.lineTo(payload.x2, payload.y2)
        ctx.stroke()
      }
    })
    return unsub
  }, [fillBlank, meId, restoreDataUrl, subscribeLiveEvent])

  // Close color popover on outside pointerdown or Escape
  useEffect(() => {
    if (!isColorOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!colorWrapRef.current?.contains(e.target as Node)) {
        setIsColorOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsColorOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isColorOpen])

  const undo = useCallback(() => {
    if (historyIndexRef.current <= 0) return
    const nextIndex = historyIndexRef.current - 1
    historyIndexRef.current = nextIndex
    const snap = historyRef.current[nextIndex]
    hasStrokesRef.current = nextIndex > 0
    if (snap) {
      restoreDataUrl(snap)
      sendLiveEvent('doodle_stroke', { by: meId, kind: 'snapshot', dataUrl: snap })
    } else {
      fillBlank()
      sendLiveEvent('doodle_stroke', { by: meId, kind: 'clear' })
    }
    syncHistoryMeta()
    flushDraftNow(snap)
  }, [fillBlank, flushDraftNow, meId, restoreDataUrl, sendLiveEvent, syncHistoryMeta])

  const redo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return
    const nextIndex = historyIndexRef.current + 1
    historyIndexRef.current = nextIndex
    const snap = historyRef.current[nextIndex]
    hasStrokesRef.current = nextIndex > 0
    if (snap) {
      restoreDataUrl(snap)
      sendLiveEvent('doodle_stroke', { by: meId, kind: 'snapshot', dataUrl: snap })
    }
    syncHistoryMeta()
    flushDraftNow(snap)
  }, [flushDraftNow, meId, restoreDataUrl, sendLiveEvent, syncHistoryMeta])

  // Keyboard shortcuts for Undo / Redo (ignore while typing in inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return
      if (!(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo])

  function getPoint(e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * c.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * c.height,
    }
  }

  function strokeColorNow(): string {
    return isEraser ? CANVAS_BG : activeColor
  }

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    setIsColorOpen(false)
    const pt = getPoint(e)
    if (stampMode) {
      ctx.font = '32px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(stampMode, pt.x, pt.y)
      sendLiveEvent('doodle_stroke', { by: meId, kind: 'stamp', emoji: stampMode, x: pt.x, y: pt.y })
      pushHistory(undefined, true)
      return
    }
    const drawColor = strokeColorNow()
    drawingRef.current = true
    drewInGestureRef.current = true
    lastPtRef.current = pt
    ctx.strokeStyle = drawColor
    ctx.lineWidth = size
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    sendLiveEvent('doodle_stroke', {
      by: meId,
      kind: 'line',
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      color: drawColor,
      size,
    })
    c.setPointerCapture?.(e.pointerId)
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !lastPtRef.current) return
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const pt = getPoint(e)
    const drawColor = strokeColorNow()
    ctx.strokeStyle = drawColor
    ctx.lineWidth = size
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    drewInGestureRef.current = true
    sendLiveEvent('doodle_stroke', {
      by: meId,
      kind: 'line',
      x1: lastPtRef.current.x,
      y1: lastPtRef.current.y,
      x2: pt.x,
      y2: pt.y,
      color: drawColor,
      size,
    })
    lastPtRef.current = pt
  }

  function onPointerUp() {
    if (!drawingRef.current) return
    drawingRef.current = false
    lastPtRef.current = null
    if (drewInGestureRef.current) {
      drewInGestureRef.current = false
      pushHistory(undefined, true)
    }
  }

  function clearCanvas() {
    setIsColorOpen(false)
    fillBlank()
    sendLiveEvent('doodle_stroke', { by: meId, kind: 'clear' })
    // Push cleared state onto history so accidental clears can be undone
    pushHistory(undefined, false)
  }

  function selectColor(hex: string, closePopover = true) {
    setActiveColor(hex)
    setIsEraser(false)
    setStampMode(null)
    if (closePopover) setIsColorOpen(false)
  }

  function toggleEraser() {
    setIsColorOpen(false)
    setStampMode(null)
    setIsEraser((prev) => !prev)
  }

  function queueOfflineDoodle(dataUrl: string, cleanTitle: string | null) {
    enqueueOfflineAction(meId, {
      kind: 'doodle',
      title: cleanTitle,
      dataUrl,
    })
    resetCanvasBlank(true)
    show({ message: "Saved offline — your doodle will sync when you're back 🎨" })
  }

  async function saveDoodle() {
    const c = canvasRef.current
    if (!c || !meId || saving) return
    const cleanTitle = title.trim() || null
    const dataUrl = snapshotCanvas() ?? historyRef.current[historyIndexRef.current] ?? ''

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (!dataUrl) {
        show({ message: SAVE_PROBLEM })
        return
      }
      queueOfflineDoodle(dataUrl, cleanTitle)
      return
    }

    setSaving(true)
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        try {
          c.toBlob(resolve, 'image/png')
        } catch {
          resolve(null)
        }
      })
      if (!blob) throw new Error('canvas')
      const id = makeUuid()
      const path = `doodles/${meId}/${id}.png`
      const { error: upErr } = await supabase.storage.from('memories').upload(path, blob, {
        contentType: 'image/png',
        upsert: true,
      })
      if (upErr) throw upErr
      const { error: insErr } = await supabase.from('doodles').insert({
        id,
        title: cleanTitle,
        photo_path: path,
      })
      if (insErr) {
        if (isLikelyOfflineError(insErr)) throw insErr
        void supabase.storage.from('memories').remove([path]).catch(() => undefined)
        throw insErr
      }
      resetCanvasBlank(true)
      show({ message: 'Saved our doodle! 🎨' })
      await loaded.reload()
    } catch (err) {
      if (dataUrl && isLikelyOfflineError(err)) {
        queueOfflineDoodle(dataUrl, cleanTitle)
      } else {
        show({ message: SAVE_PROBLEM })
      }
    } finally {
      setSaving(false)
    }
  }

  const canUndo = historyMeta.index > 0
  const canRedo = historyMeta.index < historyMeta.length - 1
  const isCustomActive =
    !isEraser && !stampMode && !PINNED_HEX_SET.has(activeColor.toLowerCase())
  const doodles = loaded.data ?? []
  const totalSavedCount = pendingDoodles.length + doodles.length

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-semibold text-ink">Draw together 🎨</h2>
            <p className="text-xs text-ink-soft">
              Strokes appear live when you are both here, and work offline too.
            </p>
          </div>
          <div
            className="doodle-action-pill"
            role="group"
            aria-label="Canvas actions"
          >
            <button
              type="button"
              aria-label="Undo"
              title="Undo"
              disabled={!canUndo}
              onClick={undo}
              className={`doodle-pill-btn ${!canUndo ? 'pointer-events-none opacity-35' : ''}`}
            >
              <UndoIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo"
              disabled={!canRedo}
              onClick={redo}
              className={`doodle-pill-btn ${!canRedo ? 'pointer-events-none opacity-35' : ''}`}
            >
              <RedoIcon className="h-4 w-4" />
            </button>
            <span className="doodle-pill-divider" aria-hidden="true" />
            <button
              type="button"
              onClick={clearCanvas}
              className="doodle-clear-btn"
            >
              Clear
            </button>
          </div>
        </div>

        <DraftRestoredBanner
          restoredAt={draftRestoredAt}
          onStartFresh={() => resetCanvasBlank(true)}
        />

        <canvas
          ref={canvasRef}
          width={640}
          height={420}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="w-full touch-none rounded-2xl border-2 border-line bg-paper cursor-crosshair"
        />

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Colors Pill: 4 quick swatches + rainbow popover trigger + divider + eraser */}
          <div ref={colorWrapRef} className="relative">
            {isColorOpen && (
              <div
                role="dialog"
                aria-label="Color palette"
                className="doodle-color-popover absolute bottom-full left-0 z-30 mb-2.5 rounded-2xl p-3"
              >
                <div className="grid grid-cols-6 gap-2">
                  {CURATED_COLORS.map(({ hex, name }) => {
                    const active =
                      !isEraser && !stampMode && activeColor.toLowerCase() === hex.toLowerCase()
                    const isWhite = hex.toLowerCase() === '#ffffff'
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={name}
                        title={name}
                        aria-pressed={active}
                        onClick={() => selectColor(hex, true)}
                        className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 active:scale-95 ${
                          active
                            ? 'doodle-swatch-active border-white'
                            : isWhite
                              ? 'doodle-swatch-white'
                              : 'border-line'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    )
                  })}
                  <label
                    className={`doodle-custom-swatch ${isCustomActive ? 'doodle-swatch-active' : ''}`}
                    title="Custom color"
                  >
                    <input
                      type="color"
                      aria-label="Custom color"
                      value={activeColor}
                      onChange={(e) => selectColor(e.target.value, false)}
                      onBlur={() => setIsColorOpen(false)}
                      className="sr-only"
                    />
                    <span className="doodle-custom-swatch-inner" aria-hidden="true">
                      +
                    </span>
                  </label>
                </div>
              </div>
            )}

            <div
              className="toolbar-tray flex items-center gap-1.5 px-2.5 py-2"
              role="group"
              aria-label="Brush color and eraser"
            >
              {PINNED_COLORS.map(({ hex, name }) => {
                const active =
                  !isEraser && !stampMode && activeColor.toLowerCase() === hex.toLowerCase()
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={name}
                    title={name}
                    aria-pressed={active}
                    onClick={() => selectColor(hex, true)}
                    className={`h-8 w-8 rounded-full border-2 transition-transform active:scale-90 ${
                      active ? 'doodle-swatch-active border-white' : 'border-line'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                )
              })}

              <button
                type="button"
                aria-label="More colors"
                title="More colors"
                aria-expanded={isColorOpen}
                aria-haspopup="dialog"
                onClick={() => setIsColorOpen((open) => !open)}
                className={`doodle-rainbow-btn ${isCustomActive ? 'doodle-rainbow-btn-active' : ''}`}
                style={
                  isCustomActive
                    ? ({ '--doodle-active-color': activeColor } as CSSProperties)
                    : undefined
                }
              >
                <span className="doodle-rainbow-btn-inner">
                  <PalettePlusIcon className="h-3.5 w-3.5" />
                </span>
              </button>

              <span className="doodle-pill-divider" aria-hidden="true" />

              <button
                type="button"
                aria-label="Eraser"
                title="Eraser"
                aria-pressed={isEraser}
                onClick={toggleEraser}
                className={`doodle-eraser-btn ${isEraser ? 'doodle-eraser-btn-active' : ''}`}
              >
                <EraserIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="toolbar-tray flex items-center gap-1.5 px-2 py-1.5" role="group" aria-label="Brush size">
            {SIZES.map((s) => {
              const active = !stampMode && size === s
              const dotPx = s === 3 ? 6 : s === 7 ? 11 : 16
              return (
                <button
                  key={s}
                  type="button"
                  aria-label={s === 3 ? 'Fine' : s === 7 ? 'Soft' : 'Bold'}
                  title={s === 3 ? 'Fine' : s === 7 ? 'Soft' : 'Bold'}
                  aria-pressed={active}
                  onClick={() => {
                    setStampMode(null)
                    setSize(s)
                  }}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90 ${
                    active ? 'bg-primary text-on-primary shadow-soft' : 'bg-card2 text-ink'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-current"
                    style={{ width: `${dotPx}px`, height: `${dotPx}px` }}
                  />
                </button>
              )
            })}
          </div>

          <div className="toolbar-tray flex items-center gap-1 px-2 py-1.5" role="group" aria-label="Stamps">
            {STAMPS.map((em) => {
              const active = stampMode === em
              return (
                <button
                  key={em}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setIsColorOpen(false)
                    setIsEraser(false)
                    setStampMode((cur) => (cur === em ? null : em))
                  }}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-base transition-transform active:scale-90 ${
                    active ? 'bg-primary text-on-primary shadow-soft ring-2 ring-primary' : 'bg-card2 text-ink'
                  }`}
                >
                  {em}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name this doodle (optional)…"
            className="field min-w-[180px] flex-1 text-sm"
          />
          <button
            type="button"
            disabled={saving}
            className="btn-primary !px-5 text-sm"
            onClick={() => void saveDoodle()}
          >
            {saving ? 'Saving…' : 'Save doodle ✨'}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-heading text-base font-semibold text-ink">
          Saved doodles ({totalSavedCount})
        </h3>
        {totalSavedCount === 0 ? (
          <EmptyState title="No doodles saved yet">
            Draw a tiny heart or silly portrait together above!
          </EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {pendingDoodles.map((item) => (
              <figure key={item.clientId} className="card flex flex-col gap-2 !p-2.5">
                {item.dataUrl ? (
                  <img
                    src={item.dataUrl}
                    alt={item.title || 'Offline doodle waiting to sync'}
                    className="aspect-[640/420] w-full rounded-xl border border-line object-cover bg-paper"
                  />
                ) : (
                  <div className="flex aspect-[640/420] w-full items-center justify-center rounded-xl border border-line bg-paper text-xs text-ink-soft">
                    Doodle queued
                  </div>
                )}
                <div className="flex flex-col items-center gap-1">
                  {item.title && (
                    <figcaption className="text-center font-hand text-xl text-ink">
                      {item.title}
                    </figcaption>
                  )}
                  <span className="doodle-sync-badge rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    Waiting to sync ☁️
                  </span>
                </div>
              </figure>
            ))}
            {doodles.map((d) => (
              <figure key={d.id} className="card flex flex-col gap-2 !p-2.5">
                <SignedImage
                  bucket="memories"
                  path={d.photo_path}
                  alt={d.title || 'Shared doodle'}
                  expandable
                />
                {d.title && (
                  <figcaption className="text-center font-hand text-xl text-ink">
                    {d.title}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
