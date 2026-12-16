import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { selfieFilename } from '../../lib/saveToPhone'
import { preferredName } from '../../lib/names'
import { expiryInfo } from '../../lib/selfieExpiry'
import { buildMonthGrid, sameDayLastMonth, type SelfieRow } from '../../lib/showUp'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function monthLabel(year: number, monthIndex0: number): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, monthIndex0, 1)),
  )
}

function monthBounds(year: number, monthIndex0: number): { start: string; end: string } {
  const m = String(monthIndex0 + 1).padStart(2, '0')
  const lastDay = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate()
  return {
    start: `${String(year).padStart(4, '0')}-${m}-01`,
    end: `${String(year).padStart(4, '0')}-${m}-${String(lastDay).padStart(2, '0')}`,
  }
}

function mimeFromPath(path: string | null): string {
  if (!path) return 'image/jpeg'
  if (/\.png$/i.test(path)) return 'image/png'
  if (/\.webp$/i.test(path)) return 'image/webp'
  return 'image/jpeg'
}

interface FacesPayload {
  monthRows: SelfieRow[]
  lastMonthRows: SelfieRow[]
}

export function FacesOverTimeTab() {
  const { profile, other } = useAuth()
  const { data: corner, realtimeTick } = useCornerData()

  const today = corner?.day ?? (profile ? todayIn(profile.timezone) : todayIn('UTC'))
  const [todayYear, todayMonth] = today.split('-').map(Number)

  const [viewYear, setViewYear] = useState(todayYear)
  const [viewMonth0, setViewMonth0] = useState(todayMonth - 1)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const lastMonthDay = useMemo(() => sameDayLastMonth(today), [today])
  const bounds = useMemo(() => monthBounds(viewYear, viewMonth0), [viewYear, viewMonth0])

  // Month-scoped query (at most 62 rows) instead of a fixed global 120-row cap; no duplicate polling interval.
  const fetcher = useCallback(async (): Promise<FacesPayload> => {
    const monthPromise = supabase
      .from('selfies')
      .select('*')
      .gte('day', bounds.start)
      .lte('day', bounds.end)
      .order('day', { ascending: false })

    const needSeparateLastMonth =
      Boolean(lastMonthDay) && (lastMonthDay! < bounds.start || lastMonthDay! > bounds.end)
    const lastMonthPromise = needSeparateLastMonth
      ? supabase.from('selfies').select('*').eq('day', lastMonthDay!)
      : null

    const [monthRes, lastRes] = await Promise.all([monthPromise, lastMonthPromise])
    if (monthRes.error) throw monthRes.error
    const monthRows = (monthRes.data ?? []) as SelfieRow[]
    const lastMonthRows = needSeparateLastMonth
      ? ((lastRes?.data ?? []) as SelfieRow[])
      : lastMonthDay
        ? monthRows.filter((r) => r.day === lastMonthDay)
        : []
    return { monthRows, lastMonthRows }
  }, [bounds.end, bounds.start, lastMonthDay])

  const { data: payload, loading, failed, reload } = useLoad(
    fetcher,
    `faces:${viewYear}-${viewMonth0}:${profile?.id ?? ''}`,
  )

  useEffect(() => {
    if ((realtimeTick ?? 0) > 0) void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick])

  // Refresh the current month view when CornerData receives updated today selfies.
  const todaySig = useMemo(
    () => (corner?.todaySelfies ?? []).map((s) => `${s.id}:${s.status}:${s.storage_path ?? ''}`).join('|'),
    [corner?.todaySelfies],
  )
  const prevSigRef = useRef(todaySig)
  useEffect(() => {
    if (prevSigRef.current === todaySig) return
    prevSigRef.current = todaySig
    if (viewYear === todayYear && viewMonth0 === todayMonth - 1) {
      void reload()
    }
  }, [reload, todayMonth, todaySig, todayYear, viewMonth0, viewYear])

  const monthRows = useMemo(() => payload?.monthRows ?? [], [payload?.monthRows])
  const lastMonthConfirmed = useMemo(
    () => (payload?.lastMonthRows ?? []).filter((r) => r.status === 'confirmed'),
    [payload?.lastMonthRows],
  )

  const weeks = useMemo(
    () => (profile ? buildMonthGrid(viewYear, viewMonth0, monthRows, profile.id, other?.id ?? null, today) : []),
    [monthRows, other?.id, profile, today, viewMonth0, viewYear],
  )

  const selectedRows = useMemo(() => {
    if (!selectedDay || !payload) return []
    const inMonth = payload.monthRows.filter((r) => r.day === selectedDay)
    if (inMonth.length > 0) return inMonth
    return payload.lastMonthRows.filter((r) => r.day === selectedDay)
  }, [payload, selectedDay])

  if (!profile) return null
  if (failed && !payload) return <LoadError onRetry={() => void reload()} />

  const atCurrentMonth = viewYear > todayYear || (viewYear === todayYear && viewMonth0 >= todayMonth - 1)
  const myName = preferredName(profile)
  const otherName = preferredName(other, 'The other person')

  function stepMonth(delta: number) {
    const d = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1))
    setViewYear(d.getUTCFullYear())
    setViewMonth0(d.getUTCMonth())
  }

  const nameFor = (authorId: string) => (authorId === profile.id ? myName : otherName)

  const selectedHasLivePhoto = selectedRows.some(
    (r) => Boolean(r.storage_path) && !expiryInfo(r.image_expires_at).expired,
  )

  return (
    <div className="flex flex-col gap-4">
      {failed && payload && <LoadError compact onRetry={() => void reload()} />}

      {lastMonthDay && lastMonthConfirmed.length > 0 && (
        <section aria-label="This day last month" className="card flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">This day last month · {formatShortDate(lastMonthDay)}</h2>
            <button
              type="button"
              className="btn-soft !px-4 text-sm"
              onClick={() => setSelectedDay(lastMonthDay)}
            >
              Peek ✨
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {lastMonthConfirmed.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1 text-sm">
                <span>{nameFor(r.author_id)}</span>
                <span aria-hidden="true">{r.reaction ?? '✓'}</span>
                {r.comment && <span className="text-ink-soft [overflow-wrap:anywhere]">“{r.comment}”</span>}
              </span>
            ))}
          </div>
        </section>
      )}

      {loading && !payload ? (
        <div className="card h-72 animate-pulse bg-card2" />
      ) : (
        <section aria-label="Monthly selfie calendar" className="card flex flex-col gap-3 px-2.5 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="btn-soft !px-4"
              aria-label="Previous month"
              onClick={() => stepMonth(-1)}
            >
              ‹
            </button>
            <h2 className="text-lg font-semibold">{monthLabel(viewYear, viewMonth0)}</h2>
            <button
              type="button"
              className="btn-soft !px-4"
              aria-label="Next month"
              disabled={atCurrentMonth}
              onClick={() => stepMonth(1)}
            >
              ›
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-soft sm:gap-1.5">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {weeks.flat().map((cell, idx) => {
              if (!cell.day || cell.dayNumber === null) {
                return <div key={`pad-${idx}`} aria-hidden="true" className="min-h-[44px] sm:min-h-[52px]" />
              }
              const hasAny = Boolean(cell.mine || cell.theirs)
              const tone = cell.bothConfirmed
                ? 'cal-done'
                : cell.anyConfirmed
                  ? 'cal-partial'
                  : 'bg-bg'
              const myState = cell.mine
                ? cell.mine.status === 'confirmed'
                  ? 'confirmed'
                  : 'pending'
                : 'empty'
              const theirState = cell.theirs
                ? cell.theirs.status === 'confirmed'
                  ? 'confirmed'
                  : 'pending'
                : 'empty'

              const label = `${formatShortDate(cell.day)}${
                cell.bothConfirmed ? ', both confirmed' : cell.anyConfirmed ? ', one confirmed' : ''
              }`

              return (
                <button
                  key={cell.day}
                  type="button"
                  disabled={!hasAny}
                  aria-label={label}
                  onClick={() => hasAny && setSelectedDay(cell.day)}
                  className={`flex min-h-[44px] w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl p-1 text-xs transition-transform active:scale-95 disabled:opacity-60 sm:min-h-[52px] ${tone} ${
                    cell.isToday ? 'ring-2 ring-primary' : ''
                  }`}
                >
                  <span className="font-heading text-xs font-semibold leading-none text-ink sm:text-sm">
                    {cell.dayNumber}
                  </span>
                  <span className="flex items-center justify-center gap-1" aria-hidden="true">
                    <span
                      data-dot="me"
                      data-state={myState}
                      className={`cal-dot ${
                        myState === 'confirmed'
                          ? 'cal-dot-me'
                          : myState === 'pending'
                            ? 'cal-dot-pending'
                            : 'cal-dot-empty'
                      }`}
                    />
                    <span
                      data-dot="them"
                      data-state={theirState}
                      className={`cal-dot ${
                        theirState === 'confirmed'
                          ? 'cal-dot-them'
                          : theirState === 'pending'
                            ? 'cal-dot-pending'
                            : 'cal-dot-empty'
                      }`}
                    />
                  </span>
                </button>
              )
            })}
          </div>

          {monthRows.length === 0 && (
            <EmptyState title="No selfies collected this month">
              Post today&apos;s hello in Today&apos;s Booth to start filling your calendar together 📸
            </EmptyState>
          )}

          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="cal-dot cal-dot-me" />
              {myName}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="cal-dot cal-dot-them" />
              {otherName}
            </span>
            <span>· Tap any marked day to look back.</span>
          </div>
        </section>
      )}

      <Sheet
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        title={selectedDay ? formatShortDate(selectedDay) : ''}
        size={selectedHasLivePhoto ? 'media' : 'default'}
      >
        <div className="flex flex-col gap-4">
          {selectedRows.map((r) => {
            const who = nameFor(r.author_id)
            const exp = expiryInfo(r.image_expires_at)
            const live = Boolean(r.storage_path) && !exp.expired
            return (
              <div key={r.id} className="flex flex-col gap-2 rounded-2xl bg-card p-4 shadow-soft">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-heading text-base font-semibold">{who}</p>
                  <span className="rounded-full bg-card2 px-3 py-0.5 text-xs font-semibold text-ink-soft">
                    {r.status === 'confirmed'
                      ? 'Confirmed ✓'
                      : r.status === 'retry'
                        ? 'One more, please 🥺'
                        : 'Waiting for a little thumbs-up ☁️'}
                  </span>
                </div>

                {live && r.storage_path ? (
                  <SignedImage
                    bucket="selfies"
                    path={r.storage_path}
                    alt={`${who}'s selfie on ${r.day}`}
                    fit="natural"
                    expandable
                    expiresAt={r.image_expires_at}
                    downloadName={selfieFilename(r.day, who, mimeFromPath(r.storage_path))}
                  />
                ) : (
                  <div className="rounded-2xl bg-bg px-4 py-5 text-center text-sm text-ink-soft">
                    This photo has floated away — the memory &amp; reaction stay forever ☁️
                  </div>
                )}

                {r.pose_prompt && (
                  <p className="text-xs text-ink-soft [overflow-wrap:anywhere]">Pose: {r.pose_prompt}</p>
                )}

                {(r.reaction || r.comment) && (
                  <p className="text-sm text-ink [overflow-wrap:anywhere]">
                    {r.reaction ? `${r.reaction} ` : ''}
                    {r.comment ?? ''}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </Sheet>
    </div>
  )
}
