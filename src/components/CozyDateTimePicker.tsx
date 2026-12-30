import { useEffect, useMemo, useRef, useState } from 'react'
import {
  clampToFutureDateTime,
  earliestCustomDelivery,
  isPastDateTime,
  localClockParts,
  zonedWallClockToDate,
  type LocalDateTime,
} from '../lib/reachOut'
import { scrollPanelIntoView } from '../lib/scrollIntoView'
import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from './CuteIcons'

interface CozyDateTimePickerProps {
  value: LocalDateTime
  timeZone: string
  now?: Date
  onChange: (next: LocalDateTime) => void
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const
const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const
const MINUTES_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const
const QUICK_TIMES = [
  { label: 'Morning', hour: 9, minute: 0, display: '9:00 AM' },
  { label: 'Noon', hour: 12, minute: 0, display: '12:00 PM' },
  { label: 'Evening', hour: 18, minute: 0, display: '6:00 PM' },
  { label: 'Night', hour: 21, minute: 0, display: '9:00 PM' },
] as const

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

function parseYmd(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.split('-').map(Number)
  return { year: y, month: m, day: d }
}

function toYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function to24Hour(hour12: number, period: 'AM' | 'PM'): number {
  if (period === 'AM') return hour12 === 12 ? 0 : hour12
  return hour12 === 12 ? 12 : hour12 + 12
}

/** Cozy calendar + time picker that prevents selecting any past date or time in the user's timezone. */
export function CozyDateTimePicker({ value, timeZone, now, onChange }: CozyDateTimePickerProps) {
  const tz = timeZone || 'UTC'
  const refNow = useMemo(() => now ?? new Date(), [now])
  const todayStr = useMemo(() => localClockParts(tz, refNow).date, [tz, refNow])
  const earliest = useMemo(() => earliestCustomDelivery(tz, refNow), [tz, refNow])
  const earliestParts = useMemo(() => parseYmd(earliest.date), [earliest.date])

  const selectedParts = parseYmd(value.date)
  const [viewYear, setViewYear] = useState(selectedParts.year)
  const [viewMonth, setViewMonth] = useState(selectedParts.month)
  const pickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => scrollPanelIntoView(pickerRef.current), [])

  const canGoPrev =
    viewYear > earliestParts.year || (viewYear === earliestParts.year && viewMonth > earliestParts.month)

  function prevMonth() {
    if (!canGoPrev) return
    if (viewMonth === 1) {
      setViewYear((y) => y - 1)
      setViewMonth(12)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  function nextMonth() {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1)
      setViewMonth(1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay()
  const totalDays = daysInMonth(viewYear, viewMonth)
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ]

  const period: 'AM' | 'PM' = value.hour >= 12 ? 'PM' : 'AM'
  const hour12 = value.hour % 12 === 0 ? 12 : value.hour % 12
  const amDisabled = value.date === earliest.date && earliest.hour >= 12

  function isHourDisabled(h12: number, p: 'AM' | 'PM'): boolean {
    const h24 = to24Hour(h12, p)
    return isPastDateTime({ date: value.date, hour: h24, minute: 55 }, tz, refNow)
  }

  function isMinuteDisabled(m: number, h24 = value.hour): boolean {
    return isPastDateTime({ date: value.date, hour: h24, minute: m }, tz, refNow)
  }

  function selectDate(day: number) {
    const dateStr = toYmd(viewYear, viewMonth, day)
    if (dateStr < earliest.date) return
    onChange(clampToFutureDateTime({ ...value, date: dateStr }, tz, refNow))
  }

  function selectPeriod(nextPeriod: 'AM' | 'PM') {
    if (nextPeriod === 'AM' && amDisabled) return
    const nextH24 = to24Hour(hour12, nextPeriod)
    let nextCandidate: LocalDateTime = { ...value, hour: nextH24 }
    if (isHourDisabled(hour12, nextPeriod)) {
      const firstValidH12 = HOURS_12.find((h) => !isHourDisabled(h, nextPeriod))
      if (firstValidH12 === undefined) return
      nextCandidate = { ...value, hour: to24Hour(firstValidH12, nextPeriod) }
    }
    if (isMinuteDisabled(nextCandidate.minute, nextCandidate.hour)) {
      const firstValidMin = MINUTES_5.find((m) => !isMinuteDisabled(m, nextCandidate.hour)) ?? 0
      nextCandidate = { ...nextCandidate, minute: firstValidMin }
    }
    onChange(clampToFutureDateTime(nextCandidate, tz, refNow))
  }

  function selectHour12(nextH12: number) {
    const nextH24 = to24Hour(nextH12, period)
    if (isHourDisabled(nextH12, period)) return
    let nextMinute = value.minute
    if (isMinuteDisabled(nextMinute, nextH24)) {
      nextMinute = MINUTES_5.find((m) => !isMinuteDisabled(m, nextH24)) ?? 0
    }
    onChange(clampToFutureDateTime({ ...value, hour: nextH24, minute: nextMinute }, tz, refNow))
  }

  function selectMinute(nextMin: number) {
    if (isMinuteDisabled(nextMin)) return
    onChange(clampToFutureDateTime({ ...value, minute: nextMin }, tz, refNow))
  }

  const previewDate = zonedWallClockToDate(value.date, value.hour, value.minute, tz)
  const previewText = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(previewDate)

  return (
    <div
      ref={pickerRef}
      className="cozy-cal-card scroll-panel mt-1 flex flex-col gap-3 rounded-2xl p-4"
      data-testid="cozy-datetime-picker"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2 text-sm">
        <span className="font-heading font-semibold text-ink">📅 {previewText}</span>
        <span className="text-xs text-ink-soft">{tz}</span>
      </div>

      {/* Month header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          disabled={!canGoPrev}
          onClick={prevMonth}
          className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0 disabled:opacity-35"
        >
          <ChevronLeftIcon className="h-4 w-4" />
        </button>
        <p className="font-heading text-base font-semibold text-ink">
          {MONTH_NAMES[viewMonth - 1]} {viewYear}
        </p>
        <button
          type="button"
          aria-label="Next month"
          onClick={nextMonth}
          className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0"
        >
          <ChevronRightIcon className="h-4 w-4" />
        </button>
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <span key={wd} className="pb-1 text-xs font-semibold text-ink-soft">
            {wd}
          </span>
        ))}
        {cells.map((day, idx) => {
          if (day === null) {
            return <span key={`empty-${idx}`} aria-hidden="true" />
          }
          const dateStr = toYmd(viewYear, viewMonth, day)
          const isPastDay = dateStr < earliest.date
          const isSelected = dateStr === value.date
          const isToday = dateStr === todayStr
          return (
            <button
              key={dateStr}
              type="button"
              disabled={isPastDay}
              aria-label={`${MONTH_NAMES[viewMonth - 1]} ${day}, ${viewYear}`}
              aria-pressed={isSelected}
              onClick={() => selectDate(day)}
              className={`cozy-cal-day ${isToday ? 'cozy-cal-day-today' : ''} ${
                isSelected ? 'cozy-cal-day-selected' : ''
              }`}
            >
              {day}
            </button>
          )
        })}
      </div>

      {/* Time controls */}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Pick a time</p>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_TIMES.map((qt) => {
            const disabled = isPastDateTime({ date: value.date, hour: qt.hour, minute: qt.minute }, tz, refNow)
            const active = value.hour === qt.hour && value.minute === qt.minute
            return (
              <button
                key={qt.label}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onChange({ date: value.date, hour: qt.hour, minute: qt.minute })}
                className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 ${
                  active ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                }`}
              >
                {qt.label} · {qt.display}
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
            Hour
            <select
              aria-label="Delivery hour"
              className="field select-cozy !min-h-[44px] !pl-3 !pr-8 text-sm font-semibold"
              value={hour12}
              onChange={(e) => selectHour12(Number(e.target.value))}
            >
              {HOURS_12.map((h) => (
                <option key={h} value={h} disabled={isHourDisabled(h, period)}>
                  {h}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
            Minute
            <select
              aria-label="Delivery minute"
              className="field select-cozy !min-h-[44px] !pl-3 !pr-8 text-sm font-semibold"
              value={value.minute}
              onChange={(e) => selectMinute(Number(e.target.value))}
            >
              {MINUTES_5.map((m) => (
                <option key={m} value={m} disabled={isMinuteDisabled(m)}>
                  :{String(m).padStart(2, '0')}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
            <span>AM / PM</span>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="AM or PM">
              {(['AM', 'PM'] as const).map((p) => {
                const disabled = p === 'AM' && amDisabled
                const active = period === p
                return (
                  <button
                    key={p}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => selectPeriod(p)}
                    className={`min-h-[44px] rounded-xl text-xs font-bold transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 ${
                      active ? 'bg-primary text-on-primary shadow-soft' : 'bg-bg text-ink'
                    }`}
                  >
                    {p}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

interface CozyDatePickerProps {
  value: string // YYYY-MM-DD or ''
  minDate?: string // YYYY-MM-DD (defaults to 1900-01-01 when allowPast is true)
  allowPast?: boolean
  placeholder?: string
  clearable?: boolean
  today?: string // YYYY-MM-DD highlight override
  disabled?: boolean
  onChange: (next: string) => void
}

function formatYmdShort(dateStr: string): string {
  const { year, month, day } = parseYmd(dateStr)
  return `${MONTH_NAMES[month - 1]?.slice(0, 3) ?? ''} ${day}, ${year}`
}

/** Optional date-only cozy calendar picker matching the Mailbox calendar theme. */
export function CozyDatePicker({
  value,
  minDate,
  allowPast = false,
  placeholder,
  clearable = true,
  today,
  disabled = false,
  onChange,
}: CozyDatePickerProps) {
  const [open, setOpen] = useState(false)
  const calRef = useRef<HTMLDivElement>(null)
  const effectiveMin = allowPast ? (minDate ?? '1900-01-01') : (minDate ?? today ?? new Date().toISOString().slice(0, 10))
  const todayStr = today ?? (allowPast ? new Date().toISOString().slice(0, 10) : (minDate ?? ''))
  const minParts = useMemo(() => parseYmd(effectiveMin), [effectiveMin])
  const todayParts = useMemo(() => parseYmd(todayStr || effectiveMin), [todayStr, effectiveMin])
  const initialParts = value ? parseYmd(value) : allowPast ? todayParts : minParts
  const [viewYear, setViewYear] = useState(initialParts.year)
  const [viewMonth, setViewMonth] = useState(initialParts.month)

  useEffect(() => {
    if (!open) return
    return scrollPanelIntoView(calRef.current)
  }, [open])

  const canGoPrev = viewYear > minParts.year || (viewYear === minParts.year && viewMonth > minParts.month)
  const canGoPrevYear = viewYear > minParts.year
  const maxYear = Math.max(todayParts.year + 10, viewYear + 2)
  const yearOptions = useMemo(() => {
    const startYear = allowPast ? Math.max(minParts.year, Math.min(todayParts.year - 60, viewYear - 5)) : minParts.year
    const years: number[] = []
    for (let y = maxYear; y >= startYear; y -= 1) years.push(y)
    return years
  }, [allowPast, minParts.year, todayParts.year, viewYear, maxYear])

  function prevMonth() {
    if (!canGoPrev) return
    if (viewMonth === 1) {
      setViewYear((y) => y - 1)
      setViewMonth(12)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  function nextMonth() {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1)
      setViewMonth(1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  function prevYear() {
    if (!canGoPrevYear) return
    const nextY = Math.max(minParts.year, viewYear - 1)
    setViewYear(nextY)
    if (nextY === minParts.year && viewMonth < minParts.month) {
      setViewMonth(minParts.month)
    }
  }

  function nextYear() {
    setViewYear((y) => y + 1)
  }

  const firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay()
  const totalDays = daysInMonth(viewYear, viewMonth)
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ]

  const emptyLabel = placeholder ?? '📅 Pick an expiry date (optional)'
  const selectedLabel = allowPast ? `📅 ${formatYmdShort(value)}` : `📅 Expires ${formatYmdShort(value)}`

  return (
    <div className="flex flex-col gap-2" data-testid="cozy-date-picker">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => {
            if (!open) {
              const target = value ? parseYmd(value) : allowPast ? todayParts : minParts
              setViewYear(target.year)
              setViewMonth(target.month)
            }
            setOpen((v) => !v)
          }}
          className="btn-soft !min-h-[44px] !px-4 text-sm"
        >
          {value ? selectedLabel : emptyLabel}
        </button>
        {clearable && value && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
            className="btn-soft !min-h-[44px] !px-3 text-xs"
          >
            Clear
          </button>
        )}
      </div>

      {open && (
        <div ref={calRef} className="cozy-cal-card scroll-panel flex max-w-sm flex-col gap-3 rounded-2xl p-4">
          {allowPast && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Previous year"
                disabled={!canGoPrevYear}
                onClick={prevYear}
                className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0 disabled:opacity-35"
              >
                <ChevronsLeftIcon className="h-4 w-4" />
              </button>
              <label className="sr-only" htmlFor="cozy-date-year-select">
                Jump to year
              </label>
              <select
                id="cozy-date-year-select"
                aria-label="Jump to year"
                value={viewYear}
                onChange={(e) => {
                  const nextY = Number(e.target.value)
                  setViewYear(nextY)
                  if (nextY === minParts.year && viewMonth < minParts.month) {
                    setViewMonth(minParts.month)
                  }
                }}
                className="field select-cozy !min-h-[44px] !w-auto !pl-3 !pr-9 text-base font-semibold"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Next year"
                onClick={nextYear}
                className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0"
              >
                <ChevronsRightIcon className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous month"
              disabled={!canGoPrev}
              onClick={prevMonth}
              className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0 disabled:opacity-35"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </button>
            <p className="font-heading text-base font-semibold text-ink">
              {MONTH_NAMES[viewMonth - 1]} {viewYear}
            </p>
            <button
              type="button"
              aria-label="Next month"
              onClick={nextMonth}
              className="btn-soft flex h-9 w-9 !min-h-[36px] !min-w-[36px] items-center justify-center rounded-full !p-0"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((wd) => (
              <span key={wd} className="pb-1 text-xs font-semibold text-ink-soft">
                {wd}
              </span>
            ))}
            {cells.map((day, idx) => {
              if (day === null) {
                return <span key={`empty-${idx}`} aria-hidden="true" />
              }
              const dateStr = toYmd(viewYear, viewMonth, day)
              const isPastDay = dateStr < effectiveMin
              const isSelected = dateStr === value
              const isToday = dateStr === todayStr
              return (
                <button
                  key={dateStr}
                  type="button"
                  disabled={disabled || isPastDay}
                  aria-label={`${MONTH_NAMES[viewMonth - 1]} ${day}, ${viewYear}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChange(dateStr)
                    setOpen(false)
                  }}
                  className={`cozy-cal-day ${isToday ? 'cozy-cal-day-today' : ''} ${
                    isSelected ? 'cozy-cal-day-selected' : ''
                  }`}
                >
                  {day}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
