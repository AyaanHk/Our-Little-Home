import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoveBurst } from '../../components/LoveBurst'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface LoveReasonRow {
  id: string
  created_at: string
  from_id: string
  for_id: string
  number: number
  body: string
  revealed_on: string | null
}

const STARTERS = [
  'The way you…',
  'I fell for you a little more when…',
  'You always make me smile by…',
  'My favorite tiny thing about you is…',
]

function downloadReasonsPoster(reasons: LoveReasonRow[], title: string) {
  const canvas = document.createElement('canvas')
  const width = 900
  const cols = 2
  const rows = Math.ceil(Math.max(1, reasons.length) / cols)
  const height = Math.max(600, 180 + rows * 32)
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff8f2'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#7c2d4a'
  ctx.font = 'bold 34px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.fillText(title, width / 2, 70)
  ctx.fillStyle = '#4a3540'
  ctx.font = '16px system-ui, sans-serif'
  ctx.textAlign = 'left'
  reasons.forEach((r, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    const x = col === 0 ? 50 : 465
    const y = 130 + row * 30
    ctx.fillText(`${r.number}. ${r.body}`.slice(0, 52), x, y)
  })
  const link = document.createElement('a')
  link.download = '100-reasons-i-love-you.png'
  link.href = canvas.toDataURL('image/png')
  link.click()
}

export function LoveReasonsTab() {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const meId = profile?.id ?? ''
  const otherName = preferredName(other, 'your love')
  const [mode, setMode] = useState<'read' | 'write'>('read')
  const [body, setBody] = useState('')
  const [todayReason, setTodayReason] = useState<LoveReasonRow | null>(null)
  const [totalWrittenForMe, setTotalWrittenForMe] = useState(0)
  const [complete100, setComplete100] = useState(false)
  const [burstActive, setBurstActive] = useState(false)
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<{ forMe: LoveReasonRow[]; byMe: LoveReasonRow[] }>(async () => {
    if (!meId) return { forMe: [], byMe: [] }
    const [forMeRes, byMeRes] = await Promise.all([
      supabase
        .from('love_reasons')
        .select('id, created_at, from_id, for_id, number, body, revealed_on')
        .eq('for_id', meId)
        .not('revealed_on', 'is', null)
        .order('number', { ascending: false }),
      supabase
        .from('love_reasons')
        .select('id, created_at, from_id, for_id, number, body, revealed_on')
        .eq('from_id', meId)
        .order('number', { ascending: false }),
    ])
    return {
      forMe: (!forMeRes.error && Array.isArray(forMeRes.data) ? forMeRes.data : []) as LoveReasonRow[],
      byMe: (!byMeRes.error && Array.isArray(byMeRes.data) ? byMeRes.data : []) as LoveReasonRow[],
    }
  }, `love-reasons|${meId}`)

  useRealtimeTables(['love_reasons'], () => {
    void loaded.reload()
  })

  async function revealToday() {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('reveal_todays_love_reason')
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const payload = (data ?? {}) as {
      today?: LoveReasonRow | null
      total_written?: number
      complete_100?: boolean
    }
    setTotalWrittenForMe(payload.total_written ?? 0)
    setComplete100(Boolean(payload.complete_100))
    if (payload.today) {
      setTodayReason(payload.today)
      setBurstActive(true)
      await loaded.reload()
    } else {
      show({ message: `${otherName} is still filling your jar — check back soon 💗` })
    }
  }

  async function addReason(e: FormEvent) {
    e.preventDefault()
    if (!other || !profile || busy) return
    const cleaned = body.trim()
    if (!cleaned) return
    const byMe = loaded.data?.byMe ?? []
    const nextNum = byMe.length > 0 ? Math.max(...byMe.map((r) => r.number)) + 1 : 1
    if (nextNum > 100) {
      show({ message: 'Your jar already has all 100 reasons! 💞' })
      return
    }
    setBusy(true)
    const { error } = await supabase.from('love_reasons').insert({
      for_id: other.id,
      number: nextNum,
      body: cleaned.slice(0, 200),
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setBody('')
    show({ message: `Reason #${nextNum} tucked into ${otherName}'s jar 💗` })
    if (nextNum === 100) setBurstActive(true)
    await loaded.reload()
  }

  const forMe = loaded.data?.forMe ?? []
  const byMe = loaded.data?.byMe ?? []

  return (
    <div className="flex flex-col gap-5">
      <LoveBurst kind="hearts" active={burstActive} onDone={() => setBurstActive(false)} />

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">100 reasons I love you 🫙</h2>
          <p className="text-sm text-ink-soft">
            One new reason opens each day — watch the jar fill up to 100!
          </p>
        </div>
        <div className="segmented-tray grid grid-cols-2 sm:inline-grid" role="group" aria-label="Love reasons view">
          <button
            type="button"
            aria-pressed={mode === 'read'}
            onClick={() => setMode('read')}
            className={`segmented-btn !min-h-[40px] !px-3.5 text-xs ${mode === 'read' ? 'segmented-btn-active' : ''}`}
          >
            For me ({forMe.length})
          </button>
          <button
            type="button"
            aria-pressed={mode === 'write'}
            onClick={() => setMode('write')}
            className={`segmented-btn !min-h-[40px] !px-3.5 text-xs ${mode === 'write' ? 'segmented-btn-active' : ''}`}
          >
            My jar for {otherName} ({byMe.length} of 100)
          </button>
        </div>
      </div>

      {mode === 'read' ? (
        <section className="card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-lg font-semibold">Today&apos;s little reason</h3>
              <p className="text-xs text-ink-soft">
                {totalWrittenForMe > 0
                  ? `${forMe.length} of ${totalWrittenForMe} opened so far`
                  : 'Tap below to open one new reason today.'}
              </p>
            </div>
            <button type="button" disabled={busy} onClick={() => void revealToday()} className="btn-primary text-sm">
              Open today&apos;s reason 💗
            </button>
          </div>

          {todayReason && (
            <div className="paper-card flex flex-col items-center gap-1 bg-paper-tint p-5 text-center">
              <span className="pill text-xs font-semibold text-primary">Reason #{todayReason.number}</span>
              <p className="font-hand text-2xl leading-relaxed text-ink">{todayReason.body}</p>
            </div>
          )}

          {(complete100 || forMe.length >= 100) && (
            <button
              type="button"
              onClick={() => downloadReasonsPoster(forMe, `100 Reasons ${otherName} Loves You`)}
              className="btn-soft self-start text-xs font-semibold"
            >
              Download keepsake image 🖼️
            </button>
          )}

          {forMe.length === 0 ? (
            <EmptyState bare title="Your jar is waiting">
              Once {otherName} writes reasons for you, one new note will open each day right here.
            </EmptyState>
          ) : (
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {forMe.map((r) => (
                <li key={r.id} className="paper-card flex flex-col gap-1 p-4">
                  <div className="flex items-center justify-between text-xs text-ink-soft">
                    <span className="font-semibold text-primary">#{r.number}</span>
                    {r.revealed_on && <span>{formatShortDate(r.revealed_on)}</span>}
                  </div>
                  <p className="font-hand text-xl text-ink">{r.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="card flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-lg font-semibold">{byMe.length} of 100 written</h3>
            <div className="h-2.5 w-32 overflow-hidden rounded-full bg-card2">
              <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, byMe.length)}%` }} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <button key={s} type="button" onClick={() => setBody(s)} className="pill !min-h-[38px] !px-3.5 text-xs font-semibold">
                {s}
              </button>
            ))}
          </div>

          <form onSubmit={addReason} className="flex flex-col gap-2">
            <textarea
              maxLength={200}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={`Write reason #${byMe.length + 1} for ${otherName}…`}
              className="field min-h-[84px] font-hand text-xl"
            />
            <button type="submit" disabled={busy || !other || byMe.length >= 100} className="btn-primary self-start">
              Add to jar 💗
            </button>
          </form>

          {byMe.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {byMe.map((r) => (
                <li key={r.id} className="rounded-2xl bg-bg p-3 text-sm">
                  <span className="font-semibold text-primary">#{r.number}</span>{' '}
                  <span className="text-ink">{r.body}</span>
                  {r.revealed_on && <span className="ml-2 text-xs text-ink-soft">✓ Opened</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
