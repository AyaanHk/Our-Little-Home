import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'

interface DoodleRow {
  id: string
  created_at: string
  created_by: string
  title: string | null
  photo_path: string
  pinned: boolean
}

const COLORS = ['#B34065', '#5B4466', '#2B57A8', '#18644D', '#D97B29', '#FFFFFF']
const SIZES = [3, 7, 14]
const STAMPS = ['💗', '⭐', '🌸'] as const

export function DoodleTab() {
  const { profile } = useAuth()
  const { sendLiveEvent, subscribeLiveEvent } = useCornerData()
  const { show } = useToast()
  const meId = profile?.id ?? ''

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)

  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const [stampMode, setStampMode] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)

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

  // Initialize crisp cream canvas
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#FFFDFB'
    ctx.fillRect(0, 0, c.width, c.height)
  }, [])

  // Subscribe to live partner strokes over private corner-live channel (N-09)
  useEffect(() => {
    const unsub = subscribeLiveEvent('doodle_stroke', (payload) => {
      if (payload.by === meId) return
      const c = canvasRef.current
      const ctx = c?.getContext('2d')
      if (!c || !ctx) return
      if (payload.kind === 'clear') {
        ctx.fillStyle = '#FFFDFB'
        ctx.fillRect(0, 0, c.width, c.height)
        return
      }
      if (payload.kind === 'stamp' && typeof payload.emoji === 'string') {
        ctx.font = '32px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(payload.emoji, Number(payload.x) || 0, Number(payload.y) || 0)
        return
      }
      if (typeof payload.x1 === 'number' && typeof payload.y1 === 'number' && typeof payload.x2 === 'number' && typeof payload.y2 === 'number') {
        ctx.strokeStyle = typeof payload.color === 'string' ? payload.color : COLORS[0]
        ctx.lineWidth = Number(payload.size) || 6
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(payload.x1, payload.y1)
        ctx.lineTo(payload.x2, payload.y2)
        ctx.stroke()
      }
    })
    return unsub
  }, [meId, subscribeLiveEvent])

  function getPoint(e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * c.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * c.height,
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const pt = getPoint(e)
    if (stampMode) {
      ctx.font = '32px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(stampMode, pt.x, pt.y)
      sendLiveEvent('doodle_stroke', { by: meId, kind: 'stamp', emoji: stampMode, x: pt.x, y: pt.y })
      return
    }
    drawingRef.current = true
    lastPtRef.current = pt
    c.setPointerCapture?.(e.pointerId)
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !lastPtRef.current) return
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const pt = getPoint(e)
    ctx.strokeStyle = color
    ctx.lineWidth = size
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    sendLiveEvent('doodle_stroke', {
      by: meId,
      kind: 'line',
      x1: lastPtRef.current.x,
      y1: lastPtRef.current.y,
      x2: pt.x,
      y2: pt.y,
      color,
      size,
    })
    lastPtRef.current = pt
  }

  function onPointerUp() {
    drawingRef.current = false
    lastPtRef.current = null
  }

  function clearCanvas() {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = '#FFFDFB'
    ctx.fillRect(0, 0, c.width, c.height)
    sendLiveEvent('doodle_stroke', { by: meId, kind: 'clear' })
  }

  async function saveDoodle() {
    const c = canvasRef.current
    if (!c || !meId || saving) return
    setSaving(true)
    try {
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('canvas')
      const path = `doodles/${meId}/${makeUuid()}.png`
      const { error: upErr } = await supabase.storage.from('memories').upload(path, blob, {
        contentType: 'image/png',
        upsert: false,
      })
      if (upErr) throw upErr
      const { error: insErr } = await supabase.from('doodles').insert({
        title: title.trim() || null,
        photo_path: path,
      })
      if (insErr) {
        void supabase.storage.from('memories').remove([path]).catch(() => undefined)
        throw insErr
      }
      setTitle('')
      show({ message: 'Saved our doodle! 🎨' })
      await loaded.reload()
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setSaving(false)
    }
  }

  const doodles = loaded.data ?? []

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-semibold text-ink">Draw together 🎨</h2>
            <p className="text-xs text-ink-soft">Strokes appear live when you are both here, or leave a doodle for later.</p>
          </div>
          <button type="button" className="btn-soft !min-h-[38px] !px-3 text-xs" onClick={clearCanvas}>
            Clear
          </button>
        </div>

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

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5" role="group" aria-label="Brush color">
            {COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color ${hex}`}
                aria-pressed={!stampMode && color === hex}
                onClick={() => {
                  setStampMode(null)
                  setColor(hex)
                }}
                className={`h-8 w-8 rounded-full border-2 ${!stampMode && color === hex ? 'border-ink scale-110' : 'border-line'}`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Brush size">
            {SIZES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={!stampMode && size === s}
                onClick={() => {
                  setStampMode(null)
                  setSize(s)
                }}
                className={!stampMode && size === s ? 'btn-primary !min-h-[34px] !px-2.5 text-xs' : 'btn-soft !min-h-[34px] !px-2.5 text-xs'}
              >
                {s === 3 ? 'Fine' : s === 7 ? 'Soft' : 'Bold'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Stamps">
            {STAMPS.map((em) => (
              <button
                key={em}
                type="button"
                aria-pressed={stampMode === em}
                onClick={() => setStampMode((cur) => (cur === em ? null : em))}
                className={stampMode === em ? 'btn-primary !min-h-[34px] !px-2.5 text-sm' : 'btn-soft !min-h-[34px] !px-2.5 text-sm'}
              >
                {em}
              </button>
            ))}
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
          <button type="button" disabled={saving} className="btn-primary !px-5 text-sm" onClick={() => void saveDoodle()}>
            {saving ? 'Saving…' : 'Save doodle ✨'}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-heading text-base font-semibold text-ink">Saved doodles ({doodles.length})</h3>
        {doodles.length === 0 ? (
          <EmptyState title="No doodles saved yet">Draw a tiny heart or silly portrait together above!</EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {doodles.map((d) => (
              <figure key={d.id} className="card flex flex-col gap-2 !p-2.5">
                <SignedImage bucket="memories" path={d.photo_path} alt={d.title || 'Shared doodle'} expandable />
                {d.title && <figcaption className="text-center font-hand text-xl text-ink">{d.title}</figcaption>}
              </figure>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
