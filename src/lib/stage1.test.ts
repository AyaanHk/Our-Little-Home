import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseOnThisDayRows, pickHomeOnThisDayPreview } from './memories'
import { STAR_REASON_LABELS } from './surprises'
import { DEFAULT_PET_NAME, resolvePetName } from './usePetName'

describe('Stage 1 quick wins & critical fixes', () => {
  it('C-11: parses on_this_day_memories row array and prefers sweet note then timeline', () => {
    const rows = [
      {
        id: 't1',
        kind: 'timeline',
        note_kind: null,
        memory_date: '2026-11-30',
        author_id: 'a',
        title: 'First rainy walk',
        body: 'Shared one umbrella and laughed the whole way.',
        emoji: '☔',
        photo_path: 'timeline/a/walk.webp',
      },
      {
        id: 'n1',
        kind: 'note',
        note_kind: 'sweet',
        memory_date: '2026-11-30',
        author_id: 'b',
        title: null,
        body: 'You make ordinary mornings feel like warm sunlight.\nAnd I love your laugh.',
        emoji: null,
        photo_path: null,
      },
    ]

    const parsed = parseOnThisDayRows(rows, '2026-12-30')
    expect(parsed).toHaveLength(2)
    const preview = pickHomeOnThisDayPreview(parsed)
    expect(preview.snippet).toBe('You make ordinary mornings feel like warm sunlight.')

    const onlyTimeline = parseOnThisDayRows([rows[0]], '2026-12-30')
    const tlPreview = pickHomeOnThisDayPreview(onlyTimeline)
    expect(tlPreview.snippet).toBe('Shared one umbrella and laughed the whole way.')
    expect(tlPreview.photoPath).toBe('timeline/a/walk.webp')
  })

  it('S-23: every star reason used in migrations has a label in STAR_REASON_LABELS', () => {
    const migDir = join(process.cwd(), 'supabase', 'migrations')
    const files = readdirSync(migDir).filter((f) => f.endsWith('.sql'))
    const reasonRe = /award_stars(?:_capped)?\([^,]+,\s*\d+\s*,\s*'([a-z0-9_]+)'/g
    const found = new Set<string>()
    for (const file of files) {
      const sql = readFileSync(join(migDir, file), 'utf8')
      let m: RegExpExecArray | null
      while ((m = reasonRe.exec(sql)) !== null) {
        found.add(m[1])
      }
    }
    expect(found.size).toBeGreaterThan(10)
    const missing = [...found].filter((r) => !(r in STAR_REASON_LABELS))
    expect(missing).toEqual([])
  })

  it('K-04: resolvePetName uses the single canonical DEFAULT_PET_NAME', () => {
    expect(DEFAULT_PET_NAME).toBe('Biscuit')
    expect(resolvePetName(null)).toBe('Biscuit')
    expect(resolvePetName('   ')).toBe('Biscuit')
    expect(resolvePetName('Junie')).toBe('Junie')
  })
})
