export type OrbShape = 'round' | 'star' | 'heart' | 'cloud'
export const ORB_SHAPES: OrbShape[] = ['round', 'star', 'heart', 'cloud']

const NAMED: Record<string, string> = {
  blush: 'var(--blush)', rose: 'var(--rose)', berry: 'var(--berry)', lavender: 'var(--lavender)',
  periwinkle: 'var(--periwinkle)', butter: 'var(--butter)', peach: 'var(--peach)', mint: 'var(--mint)', sky: 'var(--sky)',
}

/** A palette name or #RRGGBB becomes a fill colour. Anything else (or nothing) is null: "no mood shared yet". */
export function orbFill(color?: string | null): string | null {
  if (!color) return null
  const c = color.trim().toLowerCase()
  if (c in NAMED) return NAMED[c]
  return /^#[0-9a-f]{6}$/.test(c) ? c : null
}

export function orbShape(shape?: string | null): OrbShape {
  return (ORB_SHAPES as string[]).includes(shape ?? '') ? (shape as OrbShape) : 'round'
}
