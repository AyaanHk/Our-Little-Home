interface PupProps {
  size?: number
  sleepy?: boolean
  carrying?: boolean
  accessories?: string[]
  partyHat?: boolean
  twoBlankets?: boolean
  className?: string
}

/** Our little puppy mascot. The tail wags (unless motion is reduced) and carries a tiny envelope when mail is waiting. */
export function Pup({
  size = 120,
  sleepy = false,
  carrying = false,
  accessories = [],
  partyHat = false,
  twoBlankets = false,
  className = '',
}: PupProps) {
  const hasRibbon = accessories.includes('ribbon_collar')
  const hasCrown = accessories.includes('flower_crown')
  const hasScarf = accessories.includes('tiny_scarf')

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
      {carrying && !sleepy && (
        <g data-carrying="mail" transform="translate(47 64) rotate(-8)">
          <rect x="0" y="0" width="26" height="17" rx="3" fill="#FFFBF5" stroke="#D9A173" strokeWidth="1.6" />
          <path d="M1.5 2l11.5 8L24.5 2" fill="none" stroke="#E8799A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="13" cy="9.5" r="2.4" fill="#E8799A" />
        </g>
      )}
      {hasRibbon && (
        <g data-accessory="ribbon_collar">
          <path d="M40 77q20 9 40 0" stroke="#E8799A" strokeWidth="5.5" strokeLinecap="round" fill="none" />
          <ellipse cx="53" cy="83" rx="6" ry="3.8" fill="#FFD6E0" stroke="#E8799A" strokeWidth="1.5" transform="rotate(-14 53 83)" />
          <ellipse cx="67" cy="83" rx="6" ry="3.8" fill="#FFD6E0" stroke="#E8799A" strokeWidth="1.5" transform="rotate(14 67 83)" />
          <circle cx="60" cy="83" r="3" fill="#E8799A" />
          <circle cx="60" cy="88" r="2.6" fill="#FFF1B8" stroke="#E8799A" strokeWidth="1.2" />
        </g>
      )}
      {hasScarf && (
        <g data-accessory="tiny_scarf">
          <path d="M36 75q24 10 48 0l-2 9q-22 9-44 0z" fill="#B9B4F5" />
          <path d="M44 78.5l2 8M56 80.5l1 8.5M68 80l-1 8.5M78 77.5l-2 8" stroke="#FFF1B8" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M69 81l11 2 3 16-9 2z" fill="#E4D9FF" stroke="#B9B4F5" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M72 91l9 1.5M73 96l9 1.5" stroke="#FFF1B8" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      {hasCrown && (
        <g data-accessory="flower_crown">
          <path d="M36 24q24-10 48 0" stroke="#9ACFB8" strokeWidth="3" strokeLinecap="round" fill="none" />
          <ellipse cx="40" cy="21" rx="5" ry="2.6" fill="#D4F1E4" transform="rotate(-24 40 21)" />
          <ellipse cx="80" cy="21" rx="5" ry="2.6" fill="#D4F1E4" transform="rotate(24 80 21)" />
          <g transform="translate(46 19)">
            <circle cx="-3.5" cy="0" r="3.4" fill="#FFD6E0" />
            <circle cx="3.5" cy="0" r="3.4" fill="#FFD6E0" />
            <circle cx="0" cy="-3.5" r="3.4" fill="#FFD6E0" />
            <circle cx="0" cy="3.5" r="3.4" fill="#FFD6E0" />
            <circle cx="0" cy="0" r="2.3" fill="#FFF1B8" />
          </g>
          <g transform="translate(60 16)">
            <circle cx="-4" cy="0" r="3.8" fill="#FFF1B8" />
            <circle cx="4" cy="0" r="3.8" fill="#FFF1B8" />
            <circle cx="0" cy="-4" r="3.8" fill="#FFF1B8" />
            <circle cx="0" cy="4" r="3.8" fill="#FFF1B8" />
            <circle cx="0" cy="0" r="2.6" fill="#E8799A" />
          </g>
          <g transform="translate(74 19)">
            <circle cx="-3.5" cy="0" r="3.4" fill="#E4D9FF" />
            <circle cx="3.5" cy="0" r="3.4" fill="#E4D9FF" />
            <circle cx="0" cy="-3.5" r="3.4" fill="#E4D9FF" />
            <circle cx="0" cy="3.5" r="3.4" fill="#E4D9FF" />
            <circle cx="0" cy="0" r="2.3" fill="#FFF1B8" />
          </g>
        </g>
      )}
      {partyHat && (
        <g data-accessory="party_hat" transform="translate(60 15)">
          <polygon points="-13,10 0,-18 13,10" fill="var(--primary)" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M-9 2l18 -5M-5 -6l10 -3" stroke="var(--butter)" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="0" cy="-19" r="3.6" fill="var(--butter)" />
        </g>
      )}
      {sleepy && twoBlankets && (
        <g data-accessory="two_blankets">
          <path d="M28 84 Q60 66 92 84 Q96 102 84 109 Q60 116 36 109 Q24 102 28 84 Z" fill="var(--blush)" stroke="var(--rose)" strokeWidth="1.8" />
          <path d="M36 92 Q64 78 94 90 Q96 103 84 109 Q60 115 36 109 Z" fill="var(--lavender)" stroke="var(--periwinkle)" strokeWidth="1.6" />
          <path d="M40 94 Q64 84 89 93" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 4" opacity=".8" />
        </g>
      )}
    </svg>
  )
}
