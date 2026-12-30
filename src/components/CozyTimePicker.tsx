/** Rounded pill time picker replacing raw browser clock inputs (UI-16). */
export function CozyTimePicker({
  value,
  onChange,
  label,
  disabled,
}: {
  value: string // HH:MM (24h)
  onChange: (next: string) => void
  label: string
  disabled?: boolean
}) {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  const hour24 = match ? Number(match[1]) : 22
  const minute = match ? Number(match[2]) : 0
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12

  const emit = (nextH12: number, nextMin: number, nextPeriod: 'AM' | 'PM') => {
    let h24 = nextH12 % 12
    if (nextPeriod === 'PM') h24 += 12
    onChange(`${String(h24).padStart(2, '0')}:${String(nextMin).padStart(2, '0')}`)
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-ink-soft">{label}</span>
      <div className="flex items-center gap-1.5" role="group" aria-label={label}>
        <select
          aria-label={`${label} hour`}
          disabled={disabled}
          value={hour12}
          onChange={(e) => emit(Number(e.target.value), minute, period)}
          className="field select-cozy !min-h-[44px] !w-auto !pl-3 !pr-8 text-sm font-semibold"
        >
          {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
            <option key={h} value={h}>{h}</option>
          ))}
        </select>
        <span aria-hidden="true" className="font-heading text-base font-bold text-ink-soft">:</span>
        <select
          aria-label={`${label} minute`}
          disabled={disabled}
          value={Math.floor(minute / 5) * 5}
          onChange={(e) => emit(hour12, Number(e.target.value), period)}
          className="field select-cozy !min-h-[44px] !w-auto !pl-3 !pr-8 text-sm font-semibold"
        >
          {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
            <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Toggle ${label} AM or PM (currently ${period})`}
          onClick={() => emit(hour12, minute, period === 'AM' ? 'PM' : 'AM')}
          className="btn-soft !min-h-[44px] !px-3 text-xs font-bold"
        >
          {period}
        </button>
      </div>
    </div>
  )
}
