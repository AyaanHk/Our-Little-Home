/**
 * R-01: LittleMe SVG characters representing both partners in the same soft style as the pup.
 * Saved in `profiles.little_me` (jsonb). Zero external assets.
 */

export interface LittleMeConfig {
  skin: string
  hairStyle: 'short' | 'bob' | 'long' | 'curly' | 'bun'
  hairColor: string
  glasses: boolean
  headwear: 'none' | 'scarf' | 'beanie' | 'bow'
  outfitColor: string
}

export const DEFAULT_LITTLE_ME: LittleMeConfig = {
  skin: '#F3D0B8',
  hairStyle: 'bob',
  hairColor: '#4A3224',
  glasses: false,
  headwear: 'none',
  outfitColor: '#E8799A',
}

export function parseLittleMe(raw: unknown): LittleMeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_LITTLE_ME
  const o = raw as Partial<LittleMeConfig>
  return {
    skin: typeof o.skin === 'string' && /^#[0-9a-f]{6}$/i.test(o.skin) ? o.skin : DEFAULT_LITTLE_ME.skin,
    hairStyle:
      o.hairStyle === 'short' || o.hairStyle === 'bob' || o.hairStyle === 'long' || o.hairStyle === 'curly' || o.hairStyle === 'bun'
        ? o.hairStyle
        : DEFAULT_LITTLE_ME.hairStyle,
    hairColor: typeof o.hairColor === 'string' && /^#[0-9a-f]{6}$/i.test(o.hairColor) ? o.hairColor : DEFAULT_LITTLE_ME.hairColor,
    glasses: Boolean(o.glasses),
    headwear:
      o.headwear === 'scarf' || o.headwear === 'beanie' || o.headwear === 'bow' || o.headwear === 'none'
        ? o.headwear
        : 'none',
    outfitColor:
      typeof o.outfitColor === 'string' && /^#[0-9a-f]{6}$/i.test(o.outfitColor)
        ? o.outfitColor
        : DEFAULT_LITTLE_ME.outfitColor,
  }
}

export function LittleMe({
  config,
  size = 56,
  sleeping = false,
  umbrella = false,
  waving = false,
  label = 'Little character',
}: {
  config?: unknown
  size?: number
  sleeping?: boolean
  umbrella?: boolean
  waving?: boolean
  label?: string
}) {
  const c = parseLittleMe(config)

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={label}
      className="shrink-0"
    >
      {/* Back hair for long/bob */}
      {(c.hairStyle === 'long' || c.hairStyle === 'bob') && (
        <rect
          x="16"
          y="20"
          width="32"
          height={c.hairStyle === 'long' ? 30 : 20}
          rx="12"
          fill={c.hairColor}
        />
      )}
      {c.hairStyle === 'bun' && <circle cx="32" cy="11" r="7" fill={c.hairColor} />}
      {c.hairStyle === 'curly' && (
        <>
          <circle cx="19" cy="22" r="7" fill={c.hairColor} />
          <circle cx="45" cy="22" r="7" fill={c.hairColor} />
          <circle cx="32" cy="15" r="8" fill={c.hairColor} />
        </>
      )}

      {/* Outfit body */}
      <path d="M18 58 C18 44 46 44 46 58 Z" fill={c.outfitColor} stroke="#5B4466" strokeWidth="1.6" />
      {waving && (
        <path d="M44 48 L54 37" stroke={c.outfitColor} strokeWidth="6" strokeLinecap="round" />
      )}

      {/* Head */}
      <circle cx="32" cy="28" r="14" fill={c.skin} stroke="#5B4466" strokeWidth="1.6" />

      {/* Top hair bangs */}
      <path d="M18 26 C20 14 44 14 46 26 C40 20 24 20 18 26 Z" fill={c.hairColor} />

      {/* Headwear */}
      {c.headwear === 'scarf' && (
        <path d="M15 28 C15 12 49 12 49 28 L49 44 L44 44 L44 26 C38 20 26 20 20 26 L20 44 L15 44 Z" fill={c.outfitColor} opacity="0.92" stroke="#5B4466" strokeWidth="1.2" />
      )}
      {c.headwear === 'beanie' && (
        <path d="M17 24 C17 11 47 11 47 24 Z" fill={c.outfitColor} stroke="#5B4466" strokeWidth="1.4" />
      )}
      {c.headwear === 'bow' && (
        <g transform="translate(42, 16)">
          <ellipse cx="-4" cy="0" rx="5" ry="3.2" fill="#E8799A" />
          <ellipse cx="4" cy="0" rx="5" ry="3.2" fill="#E8799A" />
          <circle cx="0" cy="0" r="2" fill="#FFF1B8" />
        </g>
      )}

      {/* Eyes & smile */}
      {sleeping ? (
        <>
          <path d="M24 29 Q26.5 31.5 29 29" fill="none" stroke="#5B4466" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M35 29 Q37.5 31.5 40 29" fill="none" stroke="#5B4466" strokeWidth="1.8" strokeLinecap="round" />
          <text x="48" y="16" fontSize="9" fontWeight="700" fill="#8A7394">z</text>
        </>
      ) : (
        <>
          <circle cx="26.5" cy="29" r="2" fill="#5B4466" />
          <circle cx="37.5" cy="29" r="2" fill="#5B4466" />
        </>
      )}
      <circle cx="22.5" cy="33" r="2.2" fill="#F4A6BC" opacity="0.7" />
      <circle cx="41.5" cy="33" r="2.2" fill="#F4A6BC" opacity="0.7" />
      <path d="M28.5 35 Q32 38 35.5 35" fill="none" stroke="#5B4466" strokeWidth="1.6" strokeLinecap="round" />

      {c.glasses && (
        <>
          <circle cx="26.5" cy="29" r="4.5" fill="none" stroke="#5B4466" strokeWidth="1.4" />
          <circle cx="37.5" cy="29" r="4.5" fill="none" stroke="#5B4466" strokeWidth="1.4" />
          <line x1="31" y1="29" x2="33" y2="29" stroke="#5B4466" strokeWidth="1.4" />
        </>
      )}

      {umbrella && (
        <g transform="translate(0, -3)">
          <line x1="12" y1="14" x2="12" y2="48" stroke="#8A7394" strokeWidth="2" />
          <path d="M2 14 C8 2 24 2 30 14 Z" fill="#CFE8FF" stroke="#5B4466" strokeWidth="1.4" />
        </g>
      )}
    </svg>
  )
}
