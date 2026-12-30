import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Colours here come from CSS variables, so Tailwind cannot apply "/40" style opacity to them:
// the class silently does nothing (this once left a pop-up without its dark backdrop).
const BROKEN = /\b(?:bg|text|border|ring|from|via|to|shadow|fill|stroke)-(?:cream|blush|rose|berry|lavender|periwinkle|butter|peach|mint|sky|plum|plum-soft|bg|card2?|ink|ink-soft|primary|on-primary|line|done)\/\d+/

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

function resolveColor(tokens: Record<string, string>, key: string): string {
  const val = tokens[key]
  if (!val) throw new Error(`Missing token --${key}`)
  if (val.startsWith('#')) return val
  const m = /^var\(--([a-z0-9-]+)\)$/.exec(val)
  if (m) return resolveColor(tokens, m[1])
  throw new Error(`Unsupported token value for --${key}: ${val}`)
}

function parseTokenBlock(css: string, selectorStart: string): Record<string, string> {
  const idx = css.indexOf(selectorStart)
  if (idx < 0) return {}
  const braceStart = css.indexOf('{', idx)
  const braceEnd = css.indexOf('}', braceStart)
  if (braceStart < 0 || braceEnd < 0) return {}
  const body = css.slice(braceStart + 1, braceEnd)
  const out: Record<string, string> = {}
  const re = /--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6}|var\(--[a-z0-9-]+\))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    out[m[1]] = m[2]
  }
  return out
}

describe('styling rules', () => {
  it('never puts an opacity modifier on a theme colour', () => {
    const offenders = walk('src').filter((f) => /\.tsx?$/.test(f) && !f.endsWith('styles.test.ts') && BROKEN.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('UI-01: all 8 themes meet WCAG AA >= 4.5:1 on --paper and --paper-tint in Day & Night', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8')
    const baseDay = parseTokenBlock(css, ':root {')
    const baseNight = parseTokenBlock(css, ":root[data-theme='night'] {")
    const accents = [
      'lavender',
      'mint',
      'buttercup',
      'berry_milk',
      'rose_gold',
      'cotton_candy',
      'pet_paws',
      'new_year',
      'valentines',
      'spring_blossom',
      'summer_dusk',
      'cozy_winter',
    ]

    const combos: Array<{ name: string; tokens: Record<string, string> }> = [
      { name: 'blush/day', tokens: baseDay },
      { name: 'blush/night', tokens: baseNight },
      ...accents.map((a) => ({
        name: `${a}/day`,
        tokens: { ...baseDay, ...parseTokenBlock(css, `:root[data-accent='${a}'] {`) },
      })),
      ...accents.map((a) => ({
        name: `${a}/night`,
        tokens: { ...baseNight, ...parseTokenBlock(css, `:root[data-theme='night'][data-accent='${a}'] {`) },
      })),
    ]

    for (const c of combos) {
      const ink = resolveColor(c.tokens, 'ink')
      const inkSoft = resolveColor(c.tokens, 'ink-soft')
      const paper = resolveColor(c.tokens, 'paper')
      const paperTint = resolveColor(c.tokens, 'paper-tint')
      expect(contrastRatio(ink, paper), `${c.name} ink/paper`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(inkSoft, paper), `${c.name} ink-soft/paper`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(ink, paperTint), `${c.name} ink/paper-tint`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(inkSoft, paperTint), `${c.name} ink-soft/paper-tint`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
