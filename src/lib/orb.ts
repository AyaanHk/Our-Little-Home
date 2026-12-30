export type OrbShape = 'round' | 'cloud' | 'flower' | 'star' | 'heart'
export const ORB_SHAPES: OrbShape[] = ['round', 'cloud', 'flower', 'star', 'heart']

// Fixed hex (not theme variables) so the orb and its face stay readable in night mode too.
const NAMED: Record<string, string> = {
  blush: '#FFD6E0', rose: '#F4A6BC', berry: '#E8799A', lavender: '#E4D9FF',
  periwinkle: '#B9B4F5', butter: '#FFF1B8', peach: '#FFD9C0', mint: '#D4F1E4', sky: '#CFE8FF',
  flirty: '#F9B8CE', missing_you: '#C9C4F7', butterflies: '#FFE4A3', needy: '#F6CBE0',
}

/** A palette name or #RRGGBB becomes a fill colour. Anything else (or nothing) is null: "no mood shared yet". */
export function orbFill(color?: string | null): string | null {
  if (!color) return null
  const c = color.trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(NAMED, c)) return NAMED[c]
  return /^#[0-9a-f]{6}$/.test(c) ? c : null
}

export function orbShape(shape?: string | null): OrbShape {
  return (ORB_SHAPES as string[]).includes(shape ?? '') ? (shape as OrbShape) : 'round'
}
