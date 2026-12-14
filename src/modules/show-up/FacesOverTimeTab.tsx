import { useCallback, useMemo, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { selfieFilename } from '../../lib/saveToPhone'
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

function mimeFromPath(path: string | null): string {
  if (!path) return 'image/jpeg'
  if (/\.png$/i.test(path)) return 'image/png'
  if (/\.webp$/i.test(path)) return 'image/webp'
  return 'image/jpeg'
}

export function FacesOverTimeTab() {
  const { profile, other } = useAuth()
  const { data: corner } = useCornerData()

  const today = corner?.day ?? (profile ? todayIn(profile.timezone) : todayIn('UTC'))
  const [todayYear, todayMonth] = today.split('-').map(Number)

  const [viewYear, setViewYear] = useState(todayYear)
  const [viewMonth0, setViewMonth0] = useState(todayMonth - 1)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const fetcher = useCallback(async () => {
    const { data, error } = await supabase
      .from('selfies')
      .select('*')
      .order('day', { ascending: false })
      .limit(120)
    if (error) throw error
    return (data ?? []) as SelfieRow[]
  }, [])

  const { data: rows, loading, failed, reload } = useLoad(fetcher, `faces:${profile?.id ?? ''}`, 30_000)

  const weeks = useMemo(
    () => (profile ? buildMonthGrid(viewYear, viewMonth0, rows ?? [], profile.id, other?.id ?? null, today) : []),
    [other?.id, profile, rows, today, viewMonth0, viewYear],
  )

  const lastMonthDay = useMemo(() => sameDayLastMonth(today), [today])
  const lastMonthRows = useMemo(
    () => (lastMonthDay && rows ? rows.filter((r) => r.day === lastMonthDay && r.status === 'confirmed') : []),
    [lastMonthDay, rows],
  )

  const selectedRows = useMemo(
    () => (selectedDay && rows ? rows.filter((r) => r.day === selectedDay) : []),
    [rows, selectedDay],
  )

  if (!profile) return null
  if (failed && !rows) return <LoadError onRetry={() => void reload()} />

  const atCurrentMonth = viewYear > todayYear || (viewYear === todayYear && viewMonth0 >= todayMonth - 1)

  function stepMonth(delta: number) {
    const d = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1))
    setViewYear(d.getUTCFullYear())
    setViewMonth0(d.getUTCMonth())
  }

  const nameFor = (authorId: string) =>
    authorId === profile.id ? profile.display_name : (other?.display_name ?? 'The other person')

  const selectedHasLivePhoto = selectedRows.some(
    (r) => Boolean(r.storage_path) && !expiryInfo(r.image_expires_at).expired,
  )

  return (
    <div className="flex flex-col gap-4">
      {failed && rows && <LoadError compact onRetry={() => void reload()} />}

      {lastMonthDay && lastMonthRows.length > 0 && (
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
            {lastMonthRows.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1 text-sm">
                <span>{nameFor(r.author_id)}</span>
                <span aria-hidden="true">{r.reaction ?? '✓'}</span>
                {r.comment && <span className="text-ink-soft [overflow-wrap:anywhere]">“{r.comment}”</span>}
              </span>
            ))}
          </div>
        </section>
      )}

      {loading && !rows ? (
        <div className="card h-72 animate-pulse bg-card2" />
      ) : (rows ?? []).length === 0 ? (
        <EmptyState title="No selfies collected yet">
          Post today&apos;s hello in Today&apos;s Booth to start filling your calendar together 📸
        </EmptyState>
      ) : (
        <section aria-label="Monthly selfie calendar" className="card flex flex-col gap-3">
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

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-soft">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {weeks.flat().map((cell, idx) => {
              if (!cell.day || cell.dayNumber === null) {
                return <div key={`pad-${idx}`} aria-hidden="true" className="min-h-[48px]" />
              }
              const hasAny = Boolean(cell.mine || cell.theirs)
              const tone = cell.bothConfirmed
                ? 'cal-done'
                : cell.anyConfirmed
                  ? 'cal-partial'
                  : 'bg-bg'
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
                  className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl p-1 text-xs transition-transform active:scale-95 disabled:opacity-60 ${tone} ${
                    cell.isToday ? 'ring-2 ring-primary' : ''
                  }`}
                >
                  <span className="font-heading text-sm font-semibold text-ink">{cell.dayNumber}</span>
                  <span className="flex items-center gap-0.5 text-[11px] leading-none" aria-hidden="true">
                    {cell.bothConfirmed ? '💗' : cell.anyConfirmed ? '✓' : hasAny ? '•' : ''}
                  </span>
                </button>
              )
            })}
          </div>

          <p className="text-xs text-ink-soft">
            💗 Both confirmed · ✓ One confirmed · Tap any marked day to look back.
          </p>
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
                    {r.status === 'confirmed' ? 'Confirmed ✓' : r.status === 'retry' ? 'Try again ↻' : 'Pending ☁️'}
                  </span>
                </div>

                {live && r.storage_path ? (
                  <SignedImage
                    bucket="selfies"
                    path={r.storage_path}
                    alt={`${who}'s selfie on ${r.day}`}
                    fit="natural"
                    expandable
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
