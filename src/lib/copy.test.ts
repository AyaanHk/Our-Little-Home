import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Section 3 of the spec: no words that scream "couple" or "dating" anywhere in the app's copy.
const BANNED = /\b(couples?|dating|date night|boyfriends?|girlfriends?|partners?|relationships?|romantic|lovers?|soulmates?)\b/i

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

describe('copy rules', () => {
  const files = [...walk('src'), ...walk('supabase/migrations'), 'index.html'].filter(
    (f) => /\.(tsx?|css|html|sql)$/.test(f) && !f.endsWith('copy.test.ts'),
  )
  it('has none of the banned words', () => {
    const offenders = files.filter((f) => BANNED.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
})
