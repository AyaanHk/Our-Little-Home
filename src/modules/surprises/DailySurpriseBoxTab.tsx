import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { isSurpriseOpenedBy } from '../../lib/surprises'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

interface DailySurpriseRow {
  id: string
  day: string
  kind: 'compliment' | 'memory' | 'challenge' | 'fact' | string
  content: {
    title?: string
    body?: string
    emoji?: string
    source?: string
    source_date?: string
    opened_by?: string[]
    completed_by?: string[]
  }
}

const KIND_META: Record<string, { label: string; emoji: string }> = {
  compliment: { label: 'Sweet Compliment', emoji: '💗' },
  memory: { label: 'Memory Keepsake', emoji: '📸' },
  challenge: { label: 'Tiny Sweet Dare', emoji: '💌' },
  fact: { label: 'Cozy Love Fact', emoji: '✨' },
}

async function fetchSurprises(): Promise<DailySurpriseRow[]> {
  const { data, error } = await supabase
    .from('daily_surprises')
    .select('id, day, kind, content')
    .order('day', { ascending: false })
    .limit(30)
  if (error) throw error
  return (data ?? []) as DailySurpriseRow[]
}

export function DailySurpriseBoxTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const toast = useToast()
  const [unwrapping, setUnwrapping] = useState(false)
  const [dareBusy, setDareBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [hiddenSpots, setHiddenSpots] = useState<string[]>([])
  const [foundSurprise, setFoundSurprise] = useState<{ body?: string | null; spot?: string } | null>(null)
  const [hideSheetOpen, setHideSheetOpen] = useState(false)
  const [hideBody, setHideBody] = useState('')
  const [hideSpot, setHideSpot] = useState<'box' | 'window' | 'mailbox' | 'collar'>('box')
  const [hideDay, setHideDay] = useState('')
  const [hideBusy, setHideBusy] = useState(false)
  const unwrapTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (unwrapTimerRef.current !== null) {
        window.clearTimeout(unwrapTimerRef.current)
      }
    }
  }, [])

  const meId = profile?.id ?? ''
  const otherId = other?.id ?? null
  const myName = preferredName(profile, 'Someone')
  const otherName = preferredName(other, 'Your love')
  const tz = profile?.timezone ?? 'UTC'
  const today = todayIn(tz)

  const load = useLoad(
    useCallback(() => fetchSurprises(), []),
    `daily-surprises|${meId}`,
  )
  useRealtimeTables(['daily_surprises', 'planted_surprises'], load.reload)

  useEffect(() => {
    if (!meId) return
    let alive = true
    void supabase.rpc('has_hidden_surprise_today', { p_day: today }).then(({ data, error }) => {
      if (!alive || error || !data || typeof data !== 'object') return
      const spots = (data as { spots?: unknown }).spots
      setHiddenSpots(Array.isArray(spots) ? spots.map(String) : [])
    })
    return () => {
      alive = false
    }
  }, [meId, today])

  async function submitHiddenSurprise(e: FormEvent) {
    e.preventDefault()
    if (!otherId || !hideBody.trim() || hideBusy) return
    setHideBusy(true)
    const { error } = await supabase.from('planted_surprises').insert({
      for_id: otherId,
      kind: 'words',
      body: hideBody.trim().slice(0, 500),
      spot: hideSpot,
      on_day: hideDay || null,
    })
    setHideBusy(false)
    if (error) {
      toast.show({ message: SAVE_PROBLEM })
      return
    }
    setHideBody('')
    setHideDay('')
    setHideSheetOpen(false)
    toast.show({ message: `Hid a secret surprise for ${otherName} 🎁` })
  }

  async function openHiddenSpot(spot: string) {
    const { data, error } = await supabase.rpc('find_planted_surprise', { p_spot: spot, p_day: today })
    if (error || !data) {
      toast.show({ message: 'It already slipped away — check again tomorrow!' })
      return
    }
    setFoundSurprise(data as { body?: string | null; spot?: string })
    setHiddenSpots((prev) => prev.filter((s) => s !== spot))
    playSoftSound('open')
    softHaptic()
  }

  const rows = load.data ?? []
  const todayRow = rows.find((r) => r.day === today) ?? null
  const openedByMe = isSurpriseOpenedBy(todayRow, meId)
  const openedByOther = otherId ? isSurpriseOpenedBy(todayRow, otherId) : false
  const completedIds = Array.isArray(todayRow?.content?.completed_by) ? todayRow!.content.completed_by : []
  const dareDoneByMe = Boolean(meId && completedIds.includes(meId))
  const dareDoneByOther = Boolean(otherId && completedIds.includes(otherId))
  const dareDoneTogether = dareDoneByMe && dareDoneByOther
  // Archive only shows previous days (never spoils an unopened box for today).
  const archive = rows.filter((r) => r.day < today && isSurpriseOpenedBy(r, meId))

  async function handleCompleteDare() {
    if (!todayRow || !meId || dareBusy || dareDoneByMe) return
    setDareBusy(true)
    try {
      const { error } = await supabase.rpc('complete_daily_surprise_dare', { p_surprise_id: todayRow.id })
      if (error) {
        toast.show({ message: SAVE_PROBLEM })
        return
      }
      playSoftSound('chime')
      softHaptic()
      await Promise.all([load.reload(), refresh()])
      toast.show({ message: dareDoneByOther ? 'We did this together! 💗' : 'Marked done — saving your spot for your love 💗' })
    } catch {
      toast.show({ message: SAVE_PROBLEM })
    } finally {
      setDareBusy(false)
    }
  }

  async function handleOpen() {
    if (!meId || unwrapping) return
    setErrorMsg('')
    setUnwrapping(true)
    playSoftSound('open')
    softHaptic()
    try {
      const { error } = await supabase.rpc('open_daily_surprise', { p_day: today })
      if (error) {
        setErrorMsg(SAVE_PROBLEM)
        setUnwrapping(false)
        return
      }
      await Promise.all([load.reload(), refresh()])
      toast.show({ message: "+5 ⭐ Today's surprise unwrapped! 🎁" })
      void sendPushNotice({
        type: 'surpriseBox',
        tag: `surprise-${today}`,
        title: `${myName} unwrapped today's surprise box! 🎁`,
        body: 'Open Daily Surprise Box to unwrap yours too.',
        url: PATHS.surprise,
      })
    } catch {
      setErrorMsg(SAVE_PROBLEM)
    } finally {
      if (unwrapTimerRef.current !== null) window.clearTimeout(unwrapTimerRef.current)
      unwrapTimerRef.current = window.setTimeout(() => {
        unwrapTimerRef.current = null
        setUnwrapping(false)
      }, 700)
    }
  }

  if (load.loading && !load.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading daily surprise">
        <div className="skeleton-pulse mx-auto h-56 w-full max-w-2xl rounded-card bg-card" />
        <div className="skeleton-pulse h-28 rounded-card bg-card" />
      </div>
    )
  }

  if (load.failed && !load.data) {
    return <LoadError onRetry={() => void load.reload()} />
  }

  const meta = todayRow ? (KIND_META[todayRow.kind] ?? { label: 'Daily Surprise', emoji: '🎁' }) : null
  const showHugShortcut = todayRow?.kind === 'memory' || todayRow?.kind === 'challenge'

  return (
    <div className="flex flex-col gap-5">
      {hiddenSpots.length > 0 && (
        <section className="card flex flex-wrap items-center justify-between gap-2 bg-paper-tint">
          <div>
            <p className="font-heading text-base font-semibold text-ink">
              Someone hid something in our home 👀
            </p>
            <p className="text-xs text-ink-soft">Tap a glowing spot to open your secret surprise!</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hiddenSpots.map((spot) => (
              <button
                key={spot}
                type="button"
                onClick={() => void openHiddenSpot(spot)}
                className="btn-primary !min-h-[38px] !px-3 text-xs"
              >
                {spot === 'window' ? '🪟 Window' : spot === 'mailbox' ? '📬 Mailbox' : spot === 'collar' ? '🐾 Collar' : '🎁 Box'}
              </button>
            ))}
          </div>
        </section>
      )}

      {foundSurprise && (
        <section className="card flex flex-col items-center gap-2 bg-paper-tint p-5 text-center">
          <span className="pill text-xs font-semibold text-primary">Secret surprise found! 🎁</span>
          <p className="font-hand text-2xl text-ink">{foundSurprise.body || 'Made just for you 💗'}</p>
          <button type="button" onClick={() => setFoundSurprise(null)} className="btn-soft !min-h-[36px] !px-3 text-xs">
            Tuck away
          </button>
        </section>
      )}

      {otherId && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setHideSheetOpen(true)}
            className="btn-soft !min-h-[38px] !px-3 text-xs font-semibold"
          >
            Hide a surprise for {otherName} 🎁
          </button>
        </div>
      )}

      {!openedByMe ? (
        <section className="surprise-box-stage mx-auto w-full max-w-2xl gap-4 text-center">
          <div className={`relative inline-flex items-center justify-center ${unwrapping ? 'surprise-box-unwrapping' : ''}`}>
            {unwrapping && (
              <div className="surprise-box-sparkles" aria-hidden="true">
                <span>✨</span>
                <span>💗</span>
                <span>⭐</span>
              </div>
            )}
            <svg viewBox="0 0 160 150" className="h-36 w-36" aria-hidden="true">
              <g className="surprise-box-lid">
                <rect x="24" y="42" width="112" height="24" rx="8" fill="var(--primary)" />
                <rect x="70" y="42" width="20" height="24" fill="var(--butter)" />
                <path d="M80 42 C60 14, 42 26, 62 42 Z" fill="var(--butter)" />
                <path d="M80 42 C100 14, 118 26, 98 42 Z" fill="var(--butter)" />
              </g>
              <rect x="30" y="66" width="100" height="68" rx="14" fill="var(--rose)" />
              <rect x="70" y="66" width="20" height="68" fill="var(--butter)" />
              <circle cx="80" cy="42" r="7" fill="var(--primary)" />
            </svg>
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-2xl font-semibold text-ink">A little surprise is waiting for you</h2>
            <p className="mx-auto max-w-md text-sm text-ink-soft">
              One sweet treat every day: a compliment, a safe shared memory, a tiny romantic dare, or a cozy love fact.
            </p>
          </div>
          {errorMsg && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {errorMsg}
            </p>
          )}
          <button
            type="button"
            disabled={unwrapping}
            onClick={() => void handleOpen()}
            className="btn-primary !min-h-[48px] !px-8 text-base"
          >
            {unwrapping ? 'Unwrapping… ✨' : 'Tap to unwrap! 🎁'}
          </button>
          {openedByOther && (
            <p className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-ink-soft">
              {otherName} already unwrapped today&apos;s box! 💗
            </p>
          )}
        </section>
      ) : (
        <section className="card reveal mx-auto flex w-full max-w-2xl flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card2 px-3 py-1 text-xs font-bold text-ink">
              <span aria-hidden="true">{meta?.emoji}</span>
              <span>{meta?.label}</span>
            </span>
            {todayRow?.kind === 'memory' && todayRow.content?.source_date && (
              <span className="text-xs text-ink-soft">
                From {formatShortDate(todayRow.content.source_date, tz)}
              </span>
            )}
          </div>

          <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
            <span aria-hidden="true" className="text-5xl sm:text-4xl">{todayRow?.content?.emoji || meta?.emoji || '🎁'}</span>
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-xl font-semibold text-ink">
                {todayRow?.content?.title || "Today's little treat"}
              </h2>
              <p className="mt-1.5 font-hand text-2xl leading-relaxed text-ink">
                <LinkedText text={todayRow?.content?.body || 'You are deeply loved, today and every tomorrow.'} />
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            {todayRow?.kind === 'challenge' && (
              dareDoneTogether ? (
                <span className="surprise-together-pill inline-flex min-h-[44px] items-center rounded-full px-4 py-1.5 text-xs font-semibold text-ink">
                  We did this 💗
                </span>
              ) : dareDoneByMe ? (
                <span className="inline-flex min-h-[44px] items-center rounded-full bg-done px-4 py-1.5 text-xs font-semibold text-ink">
                  I did it 💗 · saving {otherName}&apos;s spot ☁️
                </span>
              ) : (
                <button
                  type="button"
                  disabled={dareBusy}
                  onClick={() => void handleCompleteDare()}
                  className="btn-primary !min-h-[44px] !px-4 text-xs"
                >
                  {dareBusy ? 'Saving…' : 'I did it 💗'}
                </button>
              )
            )}
            {showHugShortcut && (
              <Link to={PATHS.sendFeeling} className="btn-soft !min-h-[44px] !px-4 text-xs">
                Send a hug about this 🤗
              </Link>
            )}
          </div>

          <div className="flex justify-center border-t border-line pt-3 sm:justify-start">
            {openedByOther ? (
              <span className="surprise-together-pill rounded-full px-3.5 py-1.5 text-xs font-semibold text-ink">
                Unwrapped together today 💞
              </span>
            ) : (
              <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
                Saving your spot until {otherName} unwraps theirs ☁️
              </span>
            )}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="font-heading text-lg font-semibold text-ink">Past Surprises</h3>
        {archive.length === 0 ? (
          <EmptyState title="Your keepsake shelf starts today">
            Every Daily Surprise Box you unwrap stays tucked right here so you can re-read them anytime.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {archive.map((row) => {
              const rowMeta = KIND_META[row.kind] ?? { label: 'Daily Surprise', emoji: '🎁' }
              const rowDone = Array.isArray(row.content?.completed_by) ? row.content.completed_by : []
              const rowBothDone = Boolean(
                row.kind === 'challenge' && meId && otherId && rowDone.includes(meId) && rowDone.includes(otherId),
              )
              return (
                <li key={row.id} className="card flex flex-col gap-2 !p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ink-soft">
                      <span aria-hidden="true" className="mr-1">{rowMeta.emoji}</span>
                      {rowMeta.label}
                    </span>
                    <span className="text-xs text-ink-soft">{formatShortDate(row.day, tz)}</span>
                  </div>
                  <p className="font-heading text-sm font-semibold text-ink">
                    {row.content?.title || rowMeta.label}
                  </p>
                  <p className="text-sm text-ink-soft">
                    <LinkedText text={row.content?.body || ''} />
                  </p>
                  {rowBothDone && (
                    <span className="surprise-together-pill self-start rounded-full px-3 py-1 text-xs font-semibold text-ink">
                      We did this 💗
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <Sheet open={hideSheetOpen} onClose={() => setHideSheetOpen(false)} title={`Hide a surprise for ${otherName}`}>
        <form onSubmit={(e) => void submitHiddenSurprise(e)} className="flex flex-col gap-3">
          <p className="text-xs text-ink-soft">
            {otherName} won&apos;t see this exists until they find it on the day you choose.
          </p>
          <textarea
            maxLength={500}
            required
            value={hideBody}
            onChange={(e) => setHideBody(e.target.value)}
            placeholder="Write a secret sweet note or dare…"
            className="field min-h-[90px] font-hand text-xl"
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(['box', 'window', 'mailbox', 'collar'] as const).map((spot) => (
              <button
                key={spot}
                type="button"
                aria-pressed={hideSpot === spot}
                onClick={() => setHideSpot(spot)}
                className={`pill !min-h-[42px] justify-start !rounded-2xl !px-3 text-left text-xs font-semibold ${hideSpot === spot ? 'pill-active' : ''}`}
              >
                {spot === 'window' ? '🪟 Window' : spot === 'mailbox' ? '📬 Mailbox' : spot === 'collar' ? '🐾 Pup collar' : '🎁 Surprise box'}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            Reveal on day (optional)
            <input type="date" className="field cozy-date-field text-sm" value={hideDay} onChange={(e) => setHideDay(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={hideBusy} className="btn-primary">Hide it 🤫</button>
            <button type="button" onClick={() => setHideSheetOpen(false)} className="btn-soft">Cancel</button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
