import type { ReactNode } from 'react'
import { orbFill, orbShape, type OrbShape } from '../lib/orb'
import { moodFor, type Face } from '../lib/moods'

const FACE_INK = '#4A3556'

const SHAPES: Record<OrbShape, ReactNode> = {
  round: <circle cx="20" cy="20" r="16" />,
  cloud: <path d="M11 30 a8 8 0 0 1 1-16 a10 10 0 0 1 19 3.5 a6.5 6.5 0 0 1 -1 12.5 Z" />,
  flower: (
    <>
      {[0, 72, 144, 216, 288].map((deg) => (
        <circle key={deg} cx="20" cy="10.5" r="7.5" transform={`rotate(${deg} 20 20)`} />
      ))}
      <circle cx="20" cy="20" r="9.5" />
    </>
  ),
  star: <polygon points="20,4 25,15 36,16 28,23.5 30.5,35 20,29 9.5,35 12,23.5 4,16 15,15" strokeLinejoin="round" strokeWidth="3" />,
  heart: <path d="M20 35 C5 24 3 13 10 8.5 C15 5.5 19 8.5 20 12 C21 8.5 25 5.5 30 8.5 C37 13 35 24 20 35Z" />,
}

const FACE_POS: Record<OrbShape, string> = {
  round: 'translate(20 20) scale(1) translate(-20 -20)',
  cloud: 'translate(20 22) scale(0.86) translate(-20 -20)',
  flower: 'translate(20 20) scale(0.84) translate(-20 -20)',
  star: 'translate(20 21.5) scale(0.74) translate(-20 -20)',
  heart: 'translate(20 19.5) scale(0.82) translate(-20 -20)',
}

function MoodFace({ face }: { face: Face }) {
  switch (face) {
    case 'smile':
      return (
        <>
          <circle cx="15" cy="18" r="1.6" fill={FACE_INK} />
          <circle cx="25" cy="18" r="1.6" fill={FACE_INK} />
          <path d="M15.5 23 Q20 27 24.5 23" fill="none" stroke={FACE_INK} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'excited':
      return (
        <>
          <circle cx="15" cy="17.5" r="1.8" fill={FACE_INK} />
          <circle cx="25" cy="17.5" r="1.8" fill={FACE_INK} />
          <path d="M15 22 Q20 29 25 22 Z" fill={FACE_INK} />
        </>
      )
    case 'content':
      return (
        <>
          <path d="M13 18.5 Q15 16 17 18.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M23 18.5 Q25 16 27 18.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M16 23 Q20 26.2 24 23" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'cozy':
      return (
        <>
          <path d="M13 18.5 Q15 16.2 17 18.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M23 18.5 Q25 16.2 27 18.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <ellipse cx="12.2" cy="21.5" rx="2.1" ry="1.3" fill="#E8799A" opacity=".6" />
          <ellipse cx="27.8" cy="21.5" rx="2.1" ry="1.3" fill="#E8799A" opacity=".6" />
          <path d="M16.5 23.2 Q20 25.8 23.5 23.2" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'loved':
      return (
        <>
          <path d="M15 20.2 C12.6 18.5 12.4 16.5 13.6 16 C14.3 15.7 14.8 16.2 15 16.8 C15.2 16.2 15.7 15.7 16.4 16 C17.6 16.5 17.4 18.5 15 20.2 Z" fill={FACE_INK} />
          <path d="M25 20.2 C22.6 18.5 22.4 16.5 23.6 16 C24.3 15.7 24.8 16.2 25 16.8 C25.2 16.2 25.7 15.7 26.4 16 C27.6 16.5 27.4 18.5 25 20.2 Z" fill={FACE_INK} />
          <path d="M16 23.5 Q20 26.8 24 23.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'sleepy':
      return (
        <>
          <line x1="13" y1="18.5" x2="17" y2="18.5" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <line x1="23" y1="18.5" x2="27" y2="18.5" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="20" cy="24" r="1.9" fill="none" stroke={FACE_INK} strokeWidth="1.6" />
        </>
      )
    case 'sad':
      return (
        <>
          <circle cx="15" cy="18" r="1.6" fill={FACE_INK} />
          <circle cx="25" cy="18" r="1.6" fill={FACE_INK} />
          <path d="M15.8 25.5 Q20 22 24.2 25.5" fill="none" stroke={FACE_INK} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'wobbly':
      return (
        <>
          <circle cx="15" cy="18" r="1.6" fill={FACE_INK} />
          <circle cx="25" cy="18" r="1.6" fill={FACE_INK} />
          <path d="M14.5 24.2 Q16.5 22.2 18.5 24.2 T22.5 24.2 T25.5 24.2" fill="none" stroke={FACE_INK} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M29.2 13 C29.2 13 31 15.3 31 16.4 A1.8 1.8 0 0 1 27.4 16.4 C27.4 15.3 29.2 13 29.2 13 Z" fill="#7EC8E3" stroke={FACE_INK} strokeWidth="0.9" />
        </>
      )
  }
}

interface MoodOrbProps {
  color?: string | null
  shape?: string | null
  size?: number
  label: string
}

/** A person's mood for today. Before they share one, it's a soft empty dashed circle. */
export function MoodOrb({ color, shape, size = 32, label }: MoodOrbProps) {
  const fill = orbFill(color)
  const resolvedShape = fill ? orbShape(shape) : 'round'
  const def = fill ? moodFor(color) : null

  const decorative = !label

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      style={{ filter: fill ? `drop-shadow(0 0 5px ${fill})` : undefined }}
    >
      {!decorative && <title>{label}</title>}
      <g
        fill={fill ?? 'var(--card2)'}
        stroke={fill ?? 'var(--line)'}
        strokeWidth={fill ? 0 : 2}
        strokeDasharray={fill ? undefined : '3 3'}
      >
        {SHAPES[resolvedShape]}
      </g>
      {fill && <ellipse cx="14" cy="12.5" rx="4.5" ry="2.6" fill="#fff" opacity=".5" transform="rotate(-25 14 12.5)" />}
      {def && (
        <g transform={FACE_POS[resolvedShape]}>
          <MoodFace face={def.face} />
        </g>
      )}
    </svg>
  )
}
