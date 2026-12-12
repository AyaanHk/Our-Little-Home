interface PupProps {
  size?: number
  sleepy?: boolean
  className?: string
}

/** Our little puppy mascot. The tail wags (unless motion is reduced). */
export function Pup({ size = 120, sleepy = false, className = '' }: PupProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="A little puppy" className={className}>
      <ellipse cx="60" cy="112" rx="30" ry="5" fill="var(--plum)" opacity=".12" />
      <g className={sleepy ? '' : 'tail-wag'}>
        <path d="M88 92c10-4 16-14 12-24" stroke="#E9B98F" strokeWidth="9" strokeLinecap="round" fill="none" />
      </g>
      <ellipse cx="60" cy="88" rx="26" ry="22" fill="#F6CFA8" />
      <ellipse cx="60" cy="94" rx="14" ry="12" fill="#FFF1DE" />
      <ellipse cx="26" cy="46" rx="13" ry="22" fill="#D9A173" transform="rotate(14 26 46)" />
      <ellipse cx="94" cy="46" rx="13" ry="22" fill="#D9A173" transform="rotate(-14 94 46)" />
      <circle cx="60" cy="50" r="34" fill="#F6CFA8" />
      <ellipse cx="60" cy="62" rx="17" ry="13" fill="#FFF1DE" />
      {sleepy ? (
        <>
          <path d="M40 48q6 5 12 0M68 48q6 5 12 0" stroke="#5B4466" strokeWidth="3" strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <circle cx="46" cy="48" r="5" fill="#5B4466" />
          <circle cx="74" cy="48" r="5" fill="#5B4466" />
          <circle cx="47.5" cy="46.2" r="1.7" fill="#fff" />
          <circle cx="75.5" cy="46.2" r="1.7" fill="#fff" />
        </>
      )}
      <ellipse cx="60" cy="58" rx="6.5" ry="4.5" fill="#5B4466" />
      <path d="M60 62v5M60 67q-5 5-10 1M60 67q5 5 10 1" stroke="#5B4466" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <path d="M55 70q5 9 10 0z" fill="#F4A6BC" />
      <circle cx="37" cy="60" r="5" fill="#F4A6BC" opacity=".55" />
      <circle cx="83" cy="60" r="5" fill="#F4A6BC" opacity=".55" />
    </svg>
  )
}
