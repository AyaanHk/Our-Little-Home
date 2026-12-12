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

describe('styling rules', () => {
  it('never puts an opacity modifier on a theme colour', () => {
    const offenders = walk('src').filter((f) => /\.tsx?$/.test(f) && !f.endsWith('styles.test.ts') && BROKEN.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
})
