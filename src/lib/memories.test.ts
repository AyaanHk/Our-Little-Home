import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CAPSULE_EDIT_WINDOW_MS,
  CORKBOARD_STICKERS,
  MAX_CORKBOARD_STICKERS,
  TIMELINE_EMOJIS,
  anniversaryBannerForDay,
  buildAnniversaries,
  canDeleteTimelineEvent,
  canEditTimelineEvent,
  canModifyCapsule,
  canUnsealCapsule,
  capsuleEditMinutesLeft,
  capsuleUnlockPresets,
  clampCorkboardCoords,
  clampCorkboardCoordsWithMargin,
  countdownLabel,
  defaultPinLayout,
  groupOnThisDay,
  isCapsuleOpenedBy,
  matchOnThisDay,
  nextUpcomingAnniversary,
  normalizeCorkboardStickers,
  type OnThisDayItem,
} from './memories'

const { fromMock, storageRemoveMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  storageRemoveMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: {
    from: fromMock,
    storage: {
      from: () => ({
        remove: storageRemoveMock,
      }),
    },
  },
}))

import {
  cancelMemoryHardDelete,
  clearAllPendingMemoryHardDeletes,
  flushPendingMemoryHardDeletes,
  hardDeleteCorkboardItem,
  hardDeleteTimelineEvent,
  scheduleMemoryHardDelete,
  sweepExpiredSoftDeletedMemories,
} from './memoryCleanup'

describe('memories pure helpers', () => {
  it('exposes curated timeline emojis and corkboard stickers without pushpin, and enforces max 2', () => {
    expect(TIMELINE_EMOJIS.length).toBeGreaterThanOrEqual(8)
    expect(CORKBOARD_STICKERS.length).toBeGreaterThanOrEqual(6)
    expect(CORKBOARD_STICKERS.every((s) => s.id && s.emoji && s.label)).toBe(true)
    expect(CORKBOARD_STICKERS.some((s) => s.id === 'pushpin')).toBe(false)
    expect(MAX_CORKBOARD_STICKERS).toBe(2)
    expect(normalizeCorkboardStickers(['pushpin', 'heart', 'heart', 'sparkle', 'star'])).toEqual(['heart', 'sparkle'])
    expect(normalizeCorkboardStickers('bad')).toEqual([])
  })

  it('enforces 30-day edit window (S-30) and 48h delete window for timeline milestones', () => {
    const now = new Date('2026-12-26T12:00:00Z')
    const fresh = { created_at: '2026-12-26T01:00:00Z', created_by: 'me', deleted_at: null }
    const thirtyHoursOld = { created_at: '2026-12-25T06:00:00Z', created_by: 'me', deleted_at: null }
    const thirtyOneDaysOld = { created_at: '2026-11-24T10:00:00Z', created_by: 'me', deleted_at: null }
    const fiftyHoursOld = { created_at: '2026-12-24T10:00:00Z', created_by: 'me', deleted_at: null }

    expect(canEditTimelineEvent(fresh, now)).toBe(true)
    expect(canEditTimelineEvent(thirtyHoursOld, now)).toBe(true)
    expect(canEditTimelineEvent(thirtyOneDaysOld, now)).toBe(false)
    expect(canEditTimelineEvent({ ...fresh, deleted_at: now.toISOString() }, now)).toBe(false)

    expect(canDeleteTimelineEvent(fresh, 'me', now)).toBe(true)
    expect(canDeleteTimelineEvent(thirtyHoursOld, 'me', now)).toBe(true)
    expect(canDeleteTimelineEvent(thirtyHoursOld, 'other', now)).toBe(false)
    expect(canDeleteTimelineEvent(fiftyHoursOld, 'me', now)).toBe(false)
  })

  it('builds 4 capsule unlock presets at 12:00 AM local time and clamps end-of-month dates', () => {
    const now = new Date('2026-01-31T08:00:00Z')
    const presets = capsuleUnlockPresets('UTC', now)
    expect(presets.map((p) => p.label)).toEqual(['Next month', 'In 3 months', 'In 6 months', 'In 1 year'])
    expect(presets[0].iso).toBe('2026-02-28T00:00:00.000Z')
    expect(presets[1].iso).toBe('2026-04-30T00:00:00.000Z')
    expect(presets[2].iso).toBe('2026-07-31T00:00:00.000Z')
    expect(presets[3].iso).toBe('2027-01-31T00:00:00.000Z')
    expect(presets[0].hint).toContain('12:00 AM')

    // Asia/Karachi (+05:00): 12:00 AM local on 15 Jul = 19:00 UTC on 14 Jul
    const karachi = capsuleUnlockPresets('Asia/Karachi', new Date('2026-06-15T10:00:00Z'))
    expect(karachi[0].iso).toBe('2026-07-14T19:00:00.000Z')
    expect(karachi[0].hint).toContain('12:00 AM')
  })

  it('enforces the 30-minute edit/delete window for newly sealed capsules', () => {
    const now = new Date('2026-12-20T12:00:00Z')
    const base = {
      author_id: 'me',
      created_at: new Date(now.getTime() - 10 * 60_000).toISOString(),
      unlock_at: new Date(now.getTime() + 86_400_000).toISOString(),
      opened_at: null,
    }
    expect(CAPSULE_EDIT_WINDOW_MS).toBe(30 * 60 * 1000)
    expect(canModifyCapsule(base, 'me', now)).toBe(true)
    expect(capsuleEditMinutesLeft(base.created_at, now)).toBe(20)
    expect(canModifyCapsule(base, 'other', now)).toBe(false)
    expect(canModifyCapsule({ ...base, opened_at: now.toISOString() }, 'me', now)).toBe(false)
    expect(canModifyCapsule({ ...base, unlock_at: new Date(now.getTime() - 1000).toISOString() }, 'me', now)).toBe(false)
    const expired = new Date(now.getTime() - 31 * 60_000).toISOString()
    expect(canModifyCapsule({ ...base, created_at: expired }, 'me', now)).toBe(false)
    expect(capsuleEditMinutesLeft(expired, now)).toBe(0)
  })

  it('formats capsule countdown labels for ready, minutes, hours, and days', () => {
    const now = new Date('2026-12-20T10:00:00Z')
    expect(countdownLabel('2026-12-20T09:59:00Z', now)).toBe('Ready to open ✨')
    expect(countdownLabel('2026-12-20T10:00:00Z', now)).toBe('Ready to open ✨')
    expect(countdownLabel('2026-12-20T10:25:00Z', now)).toBe('Unlocks in 25 minutes')
    expect(countdownLabel('2026-12-20T13:00:00Z', now)).toBe('Unlocks in 3 hours')
    expect(countdownLabel('2026-12-21T10:00:00Z', now)).toBe('Unlocks in 1 day')
    expect(countdownLabel('2027-01-03T10:00:00Z', now)).toBe('Unlocks in 14 days')
  })

  it('builds reached anniversaries from start_date and handles null/future dates', () => {
    expect(buildAnniversaries(null, '2026-12-20')).toEqual([])
    expect(buildAnniversaries(undefined, '2026-12-20')).toEqual([])
    expect(buildAnniversaries('2027-01-01', '2026-12-20')).toEqual([])

    const early = buildAnniversaries('2026-12-01', '2026-12-20')
    expect(early).toEqual([])

    const twoYears = buildAnniversaries('2024-06-10', '2026-12-20')
    expect(twoYears.map((m) => m.title)).toEqual([
      '2 years of us',
      '1 year of us',
      '6 months of us',
      '100 days of us',
      '1 month of us',
    ])
    expect(twoYears.every((m) => m.isAnniversary && m.event_date <= '2026-12-20')).toBe(true)
    expect(twoYears.find((m) => m.id === 'anniv-100d')?.event_date).toBe('2024-09-17')
  })

  it('clamps corkboard coordinates and scatters default pin layouts', () => {
    expect(clampCorkboardCoords(-12, 145, 99, 2500)).toEqual({ x: 0, y: 100, rotation: 45, z: 1000 })
    expect(clampCorkboardCoords(Number.NaN, 33.44, -60, -4)).toEqual({ x: 50, y: 33.4, rotation: -45, z: 0 })

    const p0 = defaultPinLayout(0)
    const p1 = defaultPinLayout(1)
    const p2 = defaultPinLayout(2)
    expect(p0).not.toEqual(p1)
    expect(p1).not.toEqual(p2)
    expect(p0.z).toBe(1)
    expect(p1.z).toBe(2)
    expect(p2.z).toBe(3)
    for (const p of [p0, p1, p2]) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(100)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(100)
      expect(p.rotation).toBeGreaterThanOrEqual(-45)
      expect(p.rotation).toBeLessThanOrEqual(45)
    }
  })

  it('matches On This Day for earlier months and earlier years only (strictly < target)', () => {
    expect(matchOnThisDay('2026-12-20', '2025-12-20')).toEqual({ kind: 'year', diff: 1, label: '1 year ago' })
    expect(matchOnThisDay('2026-12-20', '2024-12-20')).toEqual({ kind: 'year', diff: 2, label: '2 years ago' })
    expect(matchOnThisDay('2026-12-20', '2026-09-20')).toEqual({ kind: 'month', diff: 3, label: '3 months ago' })
    expect(matchOnThisDay('2026-12-20', '2026-11-20')).toEqual({ kind: 'month', diff: 1, label: '1 month ago' })
    expect(matchOnThisDay('2026-12-20', '2026-12-20')).toBeNull()
    expect(matchOnThisDay('2026-12-20', '2027-01-20')).toBeNull()
    expect(matchOnThisDay('2026-12-20', '2025-12-19')).toBeNull()
    expect(matchOnThisDay('bad', '2025-12-20')).toBeNull()
  })

  it('groups On This Day items with yearly anniversaries first, then months ascending', () => {
    const items: OnThisDayItem[] = [
      { id: 'm3', kind: 'note', date: '2026-09-20', match: matchOnThisDay('2026-12-20', '2026-09-20')! },
      { id: 'y2', kind: 'timeline', date: '2024-12-20', match: matchOnThisDay('2026-12-20', '2024-12-20')! },
      { id: 'y1a', kind: 'note', date: '2025-12-20', match: matchOnThisDay('2026-12-20', '2025-12-20')! },
      { id: 'y1b', kind: 'timeline', date: '2025-12-20', match: matchOnThisDay('2026-12-20', '2025-12-20')! },
      { id: 'm1', kind: 'note', date: '2026-11-20', match: matchOnThisDay('2026-12-20', '2026-11-20')! },
    ]
    const grouped = groupOnThisDay(items)
    expect(grouped.map((g) => g.label)).toEqual(['1 year ago', '2 years ago', '1 month ago', '3 months ago'])
    expect(grouped[0].items.map((i) => i.id)).toEqual(['y1a', 'y1b'])
  })

  it('supports recipient-only unsealing, per-person both opened state (C4/C5), next anniversary (#4), and margin clamping (S11)', () => {
    expect(canUnsealCapsule({ author_id: 'me', to: 'self' }, 'me', 'a')).toBe(true)
    expect(canUnsealCapsule({ author_id: 'me', to: 'self' }, 'other', 'b')).toBe(false)
    expect(canUnsealCapsule({ author_id: 'me', to: 'b' }, 'me', 'a')).toBe(false)
    expect(canUnsealCapsule({ author_id: 'me', to: 'b' }, 'other', 'b')).toBe(true)
    expect(canUnsealCapsule({ author_id: 'me', to: 'both' }, 'me', 'a')).toBe(true)

    const bothOpenedA = { to: 'both' as const, opened_at: null, opened_a_at: '2026-12-26T10:00:00Z', opened_b_at: null }
    expect(isCapsuleOpenedBy(bothOpenedA, 'a')).toBe(true)
    expect(isCapsuleOpenedBy(bothOpenedA, 'b')).toBe(false)

    expect(nextUpcomingAnniversary('2026-12-22', '2026-12-26')).toEqual({
      title: '1 month of us',
      event_date: '2027-01-22',
      sleepsLeft: 27,
    })
    expect(nextUpcomingAnniversary(null, '2026-12-26')).toBeNull()

    expect(clampCorkboardCoordsWithMargin(2, 98, 0, 1, 20, 18)).toEqual({
      x: 20,
      y: 82,
      rotation: 0,
      z: 1,
    })
  })

  it('S1: matches real calendar anniversaries across leap years and Feb 29 start dates', () => {
    // 2025-12-22 -> 2nd anniversary is 2027-12-22 (not 2027-12-21)
    expect(anniversaryBannerForDay('2025-12-22', '2027-12-21')).toBeNull()
    expect(anniversaryBannerForDay('2025-12-22', '2027-12-22')).toMatchObject({ kind: 'anniversary', years: 2 })
    // Leap year 2028: 3rd anniversary is 2028-12-22 (not 2028-12-21)
    expect(anniversaryBannerForDay('2025-12-22', '2028-12-21')).toBeNull()
    expect(anniversaryBannerForDay('2025-12-22', '2028-12-22')).toMatchObject({ kind: 'anniversary', years: 3 })
    // Feb 29 start date clamps to Feb 28 in non-leap year, Feb 29 in leap year
    expect(anniversaryBannerForDay('2024-02-29', '2025-02-28')).toMatchObject({ kind: 'anniversary', years: 1 })
    expect(anniversaryBannerForDay('2024-02-29', '2028-02-29')).toMatchObject({ kind: 'anniversary', years: 4 })
    // Day milestones still fire cleanly
    expect(anniversaryBannerForDay('2026-12-22', '2027-02-09')).toMatchObject({ kind: 'days', days: 50 })
    expect(anniversaryBannerForDay('2026-12-22', '2027-03-31')).toMatchObject({ kind: 'days', days: 100 })
  })
})

describe('memoryCleanup pending hard-delete queue and sweep', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fromMock.mockReset()
    storageRemoveMock.mockReset()
    storageRemoveMock.mockResolvedValue({ error: null })
    clearAllPendingMemoryHardDeletes()
  })

  afterEach(() => {
    clearAllPendingMemoryHardDeletes()
    vi.useRealTimers()
  })

  it('schedules and cancels a pending hard delete on Undo', async () => {
    const exec = vi.fn(async () => undefined)
    scheduleMemoryHardDelete('timeline', 't-1', exec, 10_000, 'timeline/me/pic.webp')
    expect(cancelMemoryHardDelete('timeline', 't-1')).toBe(true)

    await vi.advanceTimersByTimeAsync(11_000)
    expect(exec).not.toHaveBeenCalled()
  })

  it('flushes expired localStorage deletes immediately after a reload', async () => {
    window.localStorage.setItem(
      'olc:pending-memory-deletes',
      JSON.stringify([
        { kind: 'corkboard', id: 'cb-expired', photoPath: 'corkboard/me/old.webp', purgeAt: Date.now() - 1000 },
        { kind: 'timeline', id: 'tl-soon', photoPath: null, purgeAt: Date.now() + 5000 },
      ]),
    )
    const deleted: Array<[string, string, string | null]> = []
    await flushPendingMemoryHardDeletes(async (kind, id, photoPath) => {
      deleted.push([kind, id, photoPath])
    })

    expect(deleted).toEqual([['corkboard', 'cb-expired', 'corkboard/me/old.webp']])
    await vi.advanceTimersByTimeAsync(5100)
    expect(deleted).toEqual([
      ['corkboard', 'cb-expired', 'corkboard/me/old.webp'],
      ['timeline', 'tl-soon', null],
    ])
  })

  it('hard-deletes DB rows and removes photos from memories storage', async () => {
    const eqMock = vi.fn(async () => ({ error: null }))
    fromMock.mockReturnValue({ delete: () => ({ eq: eqMock }) })

    expect(await hardDeleteTimelineEvent('tl-1', 'timeline/me/a.webp')).toBe(true)
    expect(fromMock).toHaveBeenCalledWith('timeline_events')
    expect(eqMock).toHaveBeenCalledWith('id', 'tl-1')
    expect(storageRemoveMock).toHaveBeenCalledWith(['timeline/me/a.webp'])

    expect(await hardDeleteCorkboardItem('cb-1', 'corkboard/me/b.webp')).toBe(true)
    expect(fromMock).toHaveBeenCalledWith('corkboard_items')
    expect(eqMock).toHaveBeenCalledWith('id', 'cb-1')
    expect(storageRemoveMock).toHaveBeenCalledWith(['corkboard/me/b.webp'])
  })

  it('sweeps expired soft-deleted timeline and corkboard rows while leaving fresh Undo rows alone', async () => {
    const oldDeletedAt = new Date(Date.now() - 20_000).toISOString()
    const freshDeletedAt = new Date(Date.now() - 3_000).toISOString()
    const deletedRows: Array<{ table: string; id: string }> = []

    fromMock.mockImplementation((table: string) => ({
      select: () => ({
        eq: () => ({
          not: async () => ({
            data:
              table === 'timeline_events'
                ? [
                    { id: 'tl-old', photo_path: 'timeline/me/old.webp', deleted_at: oldDeletedAt },
                    { id: 'tl-fresh', photo_path: 'timeline/me/fresh.webp', deleted_at: freshDeletedAt },
                  ]
                : [{ id: 'cb-old', photo_path: 'corkboard/me/old.webp', deleted_at: oldDeletedAt }],
            error: null,
          }),
        }),
      }),
      delete: () => ({
        eq: async (_col: string, id: string) => {
          deletedRows.push({ table, id })
          return { error: null }
        },
      }),
    }))

    await sweepExpiredSoftDeletedMemories('me')
    expect(deletedRows).toEqual([
      { table: 'timeline_events', id: 'tl-old' },
      { table: 'corkboard_items', id: 'cb-old' },
    ])
    expect(storageRemoveMock).toHaveBeenCalledWith(['timeline/me/old.webp'])
    expect(storageRemoveMock).toHaveBeenCalledWith(['corkboard/me/old.webp'])
  })
})
