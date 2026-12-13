import { batteryInfo } from '../lib/moods'

interface BatteryMeterProps {
  value: number | null
  label: string
  size?: number
}

const FILL_TOKEN = {
  low: 'var(--rose)',
  mid: 'var(--butter)',
  high: 'var(--leaf2)',
} as const

/** Cute SVG battery showing social energy (0–100) with both colour and clear words. */
export function BatteryMeter({ value, label, size = 120 }: BatteryMeterProps) {
  const clamped = value === null ? null : Math.max(0, Math.min(100, Math.round(value)))
  const info = clamped === null ? null : batteryInfo(clamped)
  const fillW = clamped === null ? 0 : Math.round((clamped / 100) * 86)
  const aria = clamped !== null && info ? `${label}: ${clamped} percent, ${info.label}` : `${label}: not set yet`

  return (
    <figure className="flex flex-col items-center gap-2" aria-label={aria}>
      <svg width={size} height={Math.round(size * 0.52)} viewBox="0 0 120 62" aria-hidden="true">
        {/* Battery shell */}
        <rect x="4" y="6" width="102" height="50" rx="14" fill="var(--bg)" stroke="var(--line)" strokeWidth="4" />
        {/* Battery tip */}
        <rect x="108" y="21" width="8" height="20" rx="4" fill="var(--line)" />
        {/* Fill bar */}
        {clamped !== null && info && fillW > 0 && (
          <rect x="12" y="14" width={fillW} height="34" rx="8" fill={FILL_TOKEN[info.level]} />
        )}
        {/* Bolt glyph */}
        <path
          d="M58 17 L47 33 H55 L52 46 L65 29 H57 Z"
          fill="var(--ink)"
          opacity={clamped === null ? 0.35 : 0.85}
        />
      </svg>
      <figcaption className="flex flex-col items-center text-center">
        <span className="font-heading text-xl font-semibold text-ink">{clamped === null ? '–' : `${clamped}%`}</span>
        <span className="text-sm text-ink-soft">{info ? info.label : 'not set yet today'}</span>
      </figcaption>
    </figure>
  )
}
