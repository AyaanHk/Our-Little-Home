import { useCallback, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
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
  const [errorMsg, setErrorMsg] = useState('')

  const meId = profile?.id ?? ''
  const otherId = other?.id ?? null
  const otherName = preferredName(other, 'Your love')
  const tz = profile?.timezone ?? 'UTC'
  const today = todayIn(tz)

  const load = useLoad(
    useCallback(() => fetchSurprises(), []),
    `daily-surprises|${meId}`,
  )
  useRealtimeTables(['daily_surprises'], load.reload)

  const rows = load.data ?? []
  const todayRow = rows.find((r) => r.day === today) ?? null
  const openedByMe = isSurpriseOpenedBy(todayRow, meId)
  const openedByOther = otherId ? isSurpriseOpenedBy(todayRow, otherId) : false
  // Archive only shows previous days (never spoils an unopened box for today).
  const archive = rows.filter((r) => r.day < today && isSurpriseOpenedBy(r, meId))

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
    } catch {
      setErrorMsg(SAVE_PROBLEM)
    } finally {
      window.setTimeout(() => setUnwrapping(false), 700)
    }
  }

  if (load.loading && !load.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading daily surprise">
        <div className="skeleton-pulse h-56 rounded-card bg-card" />
        <div className="skeleton-pulse h-28 rounded-card bg-card" />
      </div>
    )
  }

  if (load.failed && !load.data) {
    return <LoadError onRetry={() => void load.reload()} />
  }

  const meta = todayRow ? (KIND_META[todayRow.kind] ?? { label: 'Daily Surprise', emoji: '🎁' }) : null

  return (
    <div className="flex flex-col gap-5">
      {!openedByMe ? (
        <section className="surprise-box-stage gap-4 text-center">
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
        <section className="card reveal flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card2 px-3 py-1 text-xs font-bold text-ink">
              <span aria-hidden="true">{meta?.emoji}</span>
              <span>{meta?.label}</span>
            </span>
            <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
              {openedByOther ? `${otherName} opened theirs too 💞` : `Waiting for ${otherName} to unwrap theirs 🎁`}
            </span>
          </div>
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="text-4xl">{todayRow?.content?.emoji || meta?.emoji || '🎁'}</span>
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-xl font-semibold text-ink">
                {todayRow?.content?.title || "Today's little treat"}
              </h2>
              <p className="mt-1 font-hand text-2xl leading-relaxed text-ink">
                <LinkedText text={todayRow?.content?.body || 'You are deeply loved, today and every tomorrow.'} />
              </p>
              {todayRow?.kind === 'memory' && todayRow.content?.source_date && (
                <p className="mt-2 text-xs text-ink-soft">
                  From {formatShortDate(todayRow.content.source_date, tz)}
                </p>
              )}
            </div>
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
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
