import {
  BATTERY_DEFAULT,
  BATTERY_LOW_MAX,
  BATTERY_MID_MAX,
  BATTERY_STEP,
  MOODS,
  SHAPE_CHOICES,
  WEATHER,
  batteryInfo,
  buildHistory,
  forecastFor,
  moodFor,
  orbAriaLabel,
  weatherFor,
} from './moods'
import { ORB_SHAPES, orbFill } from './orb'
import {
  NO_FILTERS,
  activeFilterCount,
  filterNotes,
  jarItems,
  jarLevel,
  pickMemory,
  sortNotes,
  type GratitudeRow,
  type Note,
} from './notes'
import { reviewWeek, weekStartFor } from './review'
import { todayIn, weekLabel } from './time'

const ME = 'user-me'
const OTHER = 'user-other'

function makeNote(over: Partial<Note> = {}): Note {
  return {
    id: 'n1',
    created_at: '2026-12-10T10:00:00Z',
    author_id: ME,
    kind: 'sweet',
    body: 'Made warm tea',
    tag: null,
    status: null,
    is_draft: false,
    photo_path: null,
    resolved_at: null,
    deleted_at: null,
    ...over,
  }
}

describe('moods and shapes', () => {
  it('defines 8 unique moods with known orb colours and all 5 shapes', () => {
    expect(MOODS).toHaveLength(12)
    const colors = new Set(MOODS.map((m) => m.color))
    expect(colors.size).toBe(MOODS.length)
    for (const m of MOODS) {
      expect(orbFill(m.color)).toMatch(/^#[0-9A-F]{6}$/)
      expect(moodFor(m.color)).toEqual(m)
      expect(moodFor(` ${m.color.toUpperCase()} `)).toEqual(m)
    }
    expect(moodFor('unknown')).toBeNull()
    expect(moodFor(null)).toBeNull()
    expect(SHAPE_CHOICES.map((s) => s.id)).toEqual(ORB_SHAPES)
  })
})

describe('weather and forecast', () => {
  it('is symmetric and non-empty for all 49 weather pairs', () => {
    expect(WEATHER).toHaveLength(7)
    for (const a of WEATHER) {
      expect(weatherFor(a.id)).toEqual(a)
      for (const b of WEATHER) {
        const ab = forecastFor(a.id, b.id)
        const ba = forecastFor(b.id, a.id)
        expect(ab.length).toBeGreaterThan(0)
        expect(ab).toBe(ba)
      }
    }
  })

  it('handles missing weather, rainbows, and the classic sunny pair', () => {
    expect(forecastFor(null, null)).toBe('The sky is waiting for you both ☁️')
    expect(forecastFor('sunny', null)).toBe('One sky is still a surprise. Waiting for the other one…')
    expect(forecastFor(null, 'rainy')).toBe('One sky is still a surprise. Waiting for the other one…')
    expect(forecastFor('sunny', 'sunny')).toBe('Sunny with a chance of cuddles')
    expect(forecastFor('rainbow', 'rainbow')).toBe('Double rainbow, all the way')
    expect(forecastFor('rainbow', 'rainy')).toBe('A rainbow is on its way')
    expect(forecastFor('stormy', 'rainbow')).toBe('A rainbow is on its way')
  })

  it('builds an 8x7 Monday-first weather history grid with future flags', () => {
    // 2026-12-10 is a Thursday (Mon=2026-12-07, Sun=2026-12-13)
    const grid = buildHistory(
      [
        { author_id: ME, day: '2026-12-10', weather: 'sunny' },
        { author_id: OTHER, day: '2026-12-10', weather: 'rainy' },
        { author_id: ME, day: '2026-12-07', weather: 'cloudy' },
        { author_id: ME, day: '2026-12-09', weather: null },
      ],
      ME,
      '2026-12-10',
      8,
    )
    expect(grid).toHaveLength(8)
    for (const row of grid) expect(row).toHaveLength(7)
    const lastWeek = grid[7]
    expect(lastWeek[0].day).toBe('2026-12-07')
    expect(lastWeek[0].mine).toBe('cloudy')
    expect(lastWeek[0].future).toBe(false)
    expect(lastWeek[3]).toEqual({ day: '2026-12-10', mine: 'sunny', theirs: 'rainy', future: false })
    expect(lastWeek[4]).toEqual({ day: '2026-12-11', mine: null, theirs: null, future: true })
    expect(lastWeek[6].day).toBe('2026-12-13')
    expect(lastWeek[6].future).toBe(true)
    // Oldest week Monday is 7 weeks before 2026-12-07 = 2026-10-19
    expect(grid[0][0].day).toBe('2026-10-19')
  })
})

describe('batteryInfo', () => {
  it('classifies low, mid, and high battery ranges consistently with slider defaults', () => {
    expect(BATTERY_LOW_MAX).toBe(30)
    expect(BATTERY_MID_MAX).toBe(65)
    expect(BATTERY_DEFAULT).toBe(50)
    expect(BATTERY_STEP).toBe(1)
    expect(batteryInfo(0)).toEqual({ label: 'Running low', level: 'low' })
    expect(batteryInfo(25)).toEqual({ label: 'Running low', level: 'low' })
    expect(batteryInfo(30)).toEqual({ label: 'Running low', level: 'low' })
    expect(batteryInfo(31)).toEqual({ label: 'Half charged', level: 'mid' })
    expect(batteryInfo(65)).toEqual({ label: 'Half charged', level: 'mid' })
    expect(batteryInfo(66)).toEqual({ label: 'Plenty of energy', level: 'high' })
    expect(batteryInfo(100)).toEqual({ label: 'Plenty of energy', level: 'high' })
  })
})

describe('orbAriaLabel', () => {
  it('announces the mood word when set and reports unset for weather-only rows', () => {
    expect(orbAriaLabel('Sunny', 'sky')).toBe("Sunny's mood today: Calm")
    expect(orbAriaLabel('Sunny', 'butter')).toBe("Sunny's mood today: Sunny")
    expect(orbAriaLabel('Sunny', '#FFAA00')).toBe("Sunny's mood today")
    expect(orbAriaLabel('Sunny', null)).toBe("Sunny hasn't set a mood today")
    expect(orbAriaLabel('Sunny', undefined)).toBe("Sunny hasn't set a mood today")
    expect(orbAriaLabel('Sunny', 'not-a-color')).toBe("Sunny hasn't set a mood today")
  })
})

describe('notes filtering and sorting', () => {
  const sample: Note[] = [
    makeNote({ id: 'a', created_at: '2026-12-10T20:00:00Z', author_id: ME, kind: 'sweet' }), // 2026-12-11 in Asia/Karachi (+5)
    makeNote({ id: 'b', created_at: '2026-12-10T10:00:00Z', author_id: OTHER, kind: 'wish', tag: 'lets_talk', status: 'open' }),
    makeNote({ id: 'c', created_at: '2026-12-09T10:00:00Z', author_id: ME, kind: 'wish', tag: 'tiny', status: 'resolved' }),
    makeNote({ id: 'd', created_at: '2026-12-08T10:00:00Z', author_id: OTHER, kind: 'wish', tag: 'medium', status: 'talked_about' }),
    makeNote({ id: 'del', created_at: '2026-12-10T11:00:00Z', author_id: ME, kind: 'sweet', deleted_at: '2026-12-10T12:00:00Z' }),
  ]

  it('drops deleted notes and filters by author, kind, tag, and status', () => {
    expect(filterNotes(sample, NO_FILTERS, ME, 'UTC').map((n) => n.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(filterNotes(sample, { ...NO_FILTERS, author: 'me' }, ME, 'UTC').map((n) => n.id)).toEqual(['a', 'c'])
    expect(filterNotes(sample, { ...NO_FILTERS, author: 'them' }, ME, 'UTC').map((n) => n.id)).toEqual(['b', 'd'])
    expect(filterNotes(sample, { ...NO_FILTERS, kind: 'wish' }, ME, 'UTC').map((n) => n.id)).toEqual(['b', 'c', 'd'])
    expect(filterNotes(sample, { ...NO_FILTERS, tag: 'lets_talk' }, ME, 'UTC').map((n) => n.id)).toEqual(['b'])
    expect(filterNotes(sample, { ...NO_FILTERS, status: 'resolved' }, ME, 'UTC').map((n) => n.id)).toEqual(['c'])
  })

  it('filters date ranges using the local time zone day rollover', () => {
    // 'a' is 2026-12-10T20:00:00Z -> 2026-12-10 in UTC, but 2026-12-11 in Asia/Karachi
    expect(filterNotes(sample, { ...NO_FILTERS, from: '2026-12-11' }, ME, 'UTC').map((n) => n.id)).toEqual([])
    expect(filterNotes(sample, { ...NO_FILTERS, from: '2026-12-11' }, ME, 'Asia/Karachi').map((n) => n.id)).toEqual(['a'])
    expect(filterNotes(sample, { ...NO_FILTERS, from: '2026-12-09', to: '2026-12-10' }, ME, 'Asia/Karachi').map((n) => n.id)).toEqual(['b', 'c'])
  })

  it('counts active filters accurately', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0)
    expect(activeFilterCount({ ...NO_FILTERS, author: 'me', kind: 'wish', from: '2026-12-01' })).toBe(3)
    expect(activeFilterCount({ author: 'them', kind: 'wish', tag: 'tiny', status: 'open', from: '2026-12-01', to: '2026-12-10' })).toBe(6)
  })

  it('sorts notes by date, author, kind, tag, and status without mutating the input', () => {
    const active = filterNotes(sample, NO_FILTERS, ME, 'UTC')
    const names = { [ME]: 'Sunny', [OTHER]: 'Moonie' }
    const byStatus = sortNotes(active, 'status', 'asc', names)
    expect(byStatus.map((n) => n.id)).toEqual(['b', 'd', 'c', 'a']) // open, talked_about, resolved, null
    expect(active.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']) // original untouched
    expect(sortNotes(active, 'author', 'asc', names).map((n) => n.id)).toEqual(['b', 'd', 'a', 'c']) // Moonie newest-first, then Sunny newest-first
    expect(sortNotes(active, 'date', 'asc', names).map((n) => n.id)).toEqual(['d', 'c', 'b', 'a'])
    expect(sortNotes(active, 'date', 'desc', names).map((n) => n.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('sorts notes by kind and tag with newest-first tie breaking', () => {
    const active = filterNotes(sample, NO_FILTERS, ME, 'UTC')
    const names = { [ME]: 'Sunny', [OTHER]: 'Moonie' }
    expect(sortNotes(active, 'kind', 'asc', names).map((n) => n.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(sortNotes(active, 'kind', 'desc', names).map((n) => n.id)).toEqual(['b', 'c', 'd', 'a'])
    expect(sortNotes(active, 'tag', 'asc', names).map((n) => n.id)).toEqual(['a', 'b', 'd', 'c']) // '', "let's talk", 'medium', 'tiny'
  })
})

describe('gratitude jar', () => {
  const notes: Note[] = [
    makeNote({ id: 'n-sweet', created_at: '2026-12-05T10:00:00Z', kind: 'sweet', body: 'Sweet note' }),
    makeNote({ id: 'n-wish', created_at: '2026-12-06T10:00:00Z', kind: 'wish', body: 'A wish' }),
    makeNote({ id: 'n-del', created_at: '2026-12-07T10:00:00Z', kind: 'sweet', body: 'Deleted', deleted_at: '2026-12-07T11:00:00Z' }),
  ]
  const thanks: GratitudeRow[] = [
    { id: 't1', created_at: '2026-12-09T10:00:00Z', author_id: ME, body: 'Thanks for coffee', kind: 'gratitude', source_note_id: null },
    { id: 't2', created_at: '2026-12-08T10:00:00Z', author_id: OTHER, body: 'Linked copy', kind: 'gratitude', source_note_id: 'n-sweet' },
    { id: 'l1', created_at: '2026-12-10T10:00:00Z', author_id: OTHER, body: 'Being my safe space', kind: 'love', source_note_id: null },
  ]

  it('combines non-deleted sweet notes, thank-yous, and love notes newest first', () => {
    const items = jarItems(notes, thanks)
    expect(items.map((i) => `${i.id}:${i.kind}`)).toEqual(['l1:love', 't1:thanks', 'n-sweet:sweet'])
  })

  it('caps jarLevel between 0 and 1 (full at 50 items)', () => {
    expect(jarLevel(0)).toBe(0)
    expect(jarLevel(25)).toBe(0.5)
    expect(jarLevel(50)).toBe(1)
    expect(jarLevel(120)).toBe(1)
  })

  it('picks purely at random with no age preference, avoids excluded ids until cycling, and handles empty or single lists', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(pickMemory([], now)).toBeNull()

    const items = [
      { id: 'fresh', created_at: '2026-12-10T10:00:00Z', author_id: ME, body: 'Fresh', kind: 'thanks' as const },
      { id: 'old1', created_at: '2026-12-08T10:00:00Z', author_id: ME, body: 'Old 1', kind: 'sweet' as const },
      { id: 'old2', created_at: '2026-12-07T10:00:00Z', author_id: OTHER, body: 'Old 2', kind: 'sweet' as const },
    ]
    // Equal chance across fresh and old items: rng selects directly from the full unseen list
    expect(pickMemory(items, now, () => 0)?.id).toBe('fresh')
    expect(pickMemory(items, now, () => 0.4)?.id).toBe('old1')
    expect(pickMemory(items, now, () => 0.9)?.id).toBe('old2')

    // Avoids already-seen ids until all items are seen, then avoids repeating the last-seen item
    expect(pickMemory(items, now, () => 0, 'fresh')?.id).toBe('old1')
    expect(pickMemory(items, now, () => 0, ['fresh', 'old1'])?.id).toBe('old2')
    expect(pickMemory(items, now, () => 0, ['fresh', 'old1', 'old2'])?.id).toBe('fresh')

    // Single-item list still returns the only item
    const onlyFresh = [items[0]]
    expect(pickMemory(onlyFresh, now, () => 0, 'fresh')?.id).toBe('fresh')
  })
})

describe('weekly review window', () => {
  it('computes Monday weekStartFor any day of the week', () => {
    expect(weekStartFor('2026-12-07')).toBe('2026-12-07') // Mon
    expect(weekStartFor('2026-12-10')).toBe('2026-12-07') // Thu
    expect(weekStartFor('2026-12-13')).toBe('2026-12-07') // Sun
    expect(weekStartFor('2026-12-14')).toBe('2026-12-14') // next Mon
  })

  it('opens on Sunday and stays open to catch up Monday through Saturday', () => {
    expect(reviewWeek('2026-12-13')).toEqual({ weekStart: '2026-12-07', sunday: '2026-12-13', isSunday: true })
    expect(reviewWeek('2026-12-14')).toEqual({ weekStart: '2026-12-07', sunday: '2026-12-13', isSunday: false })
    expect(reviewWeek('2026-12-19')).toEqual({ weekStart: '2026-12-07', sunday: '2026-12-13', isSunday: false })
    expect(reviewWeek('2026-12-20')).toEqual({ weekStart: '2026-12-14', sunday: '2026-12-20', isSunday: true })
  })

  it('opens on Sunday at local midnight across timezones (e.g. Saturday night UTC vs Sunday morning Asia/Karachi)', () => {
    // 2026-12-12T20:30:00Z is Saturday 20:30 in UTC, but already Sunday 2026-12-13 01:30 in Asia/Karachi (+5).
    const instant = new Date('2026-12-12T20:30:00Z')
    expect(reviewWeek(todayIn('UTC', instant))).toEqual({
      weekStart: '2026-11-30',
      sunday: '2026-12-06',
      isSunday: false,
    })
    expect(reviewWeek(todayIn('Asia/Karachi', instant))).toEqual({
      weekStart: '2026-12-07',
      sunday: '2026-12-13',
      isSunday: true,
    })
  })

  it('formats weekLabel in friendly en-GB form', () => {
    expect(weekLabel('2026-12-07')).toBe('7 Dec to 13 Dec')
    expect(weekLabel('2026-11-30')).toBe('30 Nov to 6 Dec')
  })
})
