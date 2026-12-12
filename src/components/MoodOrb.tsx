import { orbFill, orbShape, type OrbShape } from '../lib/orb'

const SHAPES: Record<OrbShape, React.ReactNode> = {
  round: <circle cx="20" cy="20" r="16" />,
  star: <polygon points="20,4 25,15 36,16 28,23.5 30.5,35 20,29 9.5,35 12,23.5 4,16 15,15" strokeLinejoin="round" strokeWidth="3" />,
  heart: <path d="M20 35 C5 24 3 13 10 8.5 C15 5.5 19 8.5 20 12 C21 8.5 25 5.5 30 8.5 C37 13 35 24 20 35Z" />,
  cloud: <path d="M11 30 a8 8 0 0 1 1-16 a10 10 0 0 1 19 3.5 a6.5 6.5 0 0 1 -1 12.5 Z" />,
}

interface MoodOrbProps {
  color?: string | null
  shape?: string | null
  size?: number
  label: string
}

/** A person's mood for today. Before they share one, it's a soft empty circle. */
export function MoodOrb({ color, shape, size = 32, label }: MoodOrbProps) {
  const fill = orbFill(color)
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={label} style={{ filter: fill ? `drop-shadow(0 0 5px ${fill})` : undefined }}>
      <title>{label}</title>
      <g fill={fill ?? 'var(--card2)'} stroke={fill ?? 'var(--line)'} strokeWidth={fill ? 0 : 2} strokeDasharray={fill ? undefined : '3 3'}>
        {SHAPES[orbShape(shape)]}
      </g>
      {fill && <ellipse cx="14" cy="13" rx="5" ry="3" fill="#fff" opacity=".55" transform="rotate(-25 14 13)" />}
    </svg>
  )
}
