import { WAX_COLORS, stationeryClassFor, type StationeryTheme, type WaxColor } from '../lib/reachOut'

export function waxHexFor(color?: WaxColor | null): string {
  return WAX_COLORS.find((c) => c.id === color)?.hex ?? '#d96b86'
}

export function stationeryExtraStyle(stationery?: StationeryTheme | string | null): React.CSSProperties {
  if (stationery === 'pressed') {
    return {
      backgroundImage:
        'radial-gradient(circle at 12% 18%, rgba(244,182,194,0.35) 0 18px, transparent 19px), radial-gradient(circle at 88% 82%, rgba(200,220,180,0.35) 0 22px, transparent 23px)',
    }
  }
  if (stationery === 'starry') {
    return {
      background: 'linear-gradient(160deg, #211c3d 0%, #382e63 100%)',
      color: '#f8f2ff',
    }
  }
  if (stationery === 'notebook') {
    return {
      backgroundImage:
        'repeating-linear-gradient(to bottom, transparent 0 27px, rgba(160,180,210,0.28) 27px 28px)',
    }
  }
  if (stationery === 'airmail') {
    return {
      borderImage:
        'repeating-linear-gradient(45deg, #d66d75 0 10px, #fff8f0 10px 20px, #5d8bb0 20px 30px, #fff8f0 30px 40px) 8',
      borderWidth: '5px',
      borderStyle: 'solid',
    }
  }
  return {}
}

/**
 * UI-12: Drawn envelope card with flap triangle, day postmark stamp,
 * stationery color, and custom wax seal initial + color.
 */
export function EnvelopeCard({
  stationery,
  waxColor,
  sealInitial,
  stampLabel,
  title,
  subtitle,
  badge,
  action,
  className = '',
}: {
  stationery?: StationeryTheme | string | null
  waxColor?: WaxColor | null
  sealInitial?: string | null
  stampLabel?: string
  title: string
  subtitle?: string
  badge?: string
  action?: React.ReactNode
  className?: string
}) {
  const hex = waxHexFor(waxColor)
  const initialText = sealInitial?.trim() ? sealInitial.trim().slice(0, 2).toUpperCase() : '♥'

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-paper-line p-4 shadow-soft ${stationeryClassFor(stationery)} ${className}`}
      style={stationeryExtraStyle(stationery)}
    >
      {/* Envelope flap lines */}
      <svg
        viewBox="0 0 200 60"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-14 w-full opacity-30"
      >
        <path d="M0 0 L100 52 L200 0" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>

      <div className="relative flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            {badge && (
              <span className="inline-flex w-fit rounded-full bg-paper/80 px-2 py-0.5 text-[11px] font-semibold text-ink">
                {badge}
              </span>
            )}
            <p className="font-heading text-base font-semibold leading-snug">{title}</p>
            {subtitle && <p className="text-xs opacity-80">{subtitle}</p>}
          </div>
          {stampLabel && (
            <span
              aria-label={`Day stamp ${stampLabel}`}
              className="shrink-0 rotate-3 rounded border border-dashed border-current px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide opacity-75"
            >
              {stampLabel}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-hand text-base font-bold text-white shadow-soft"
            style={{ backgroundColor: hex }}
          >
            {initialText}
          </span>
          {action && <div className="flex-1 text-right">{action}</div>}
        </div>
      </div>
    </div>
  )
}
