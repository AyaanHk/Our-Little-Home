import type { SupabaseClient } from '@supabase/supabase-js'
import {
  EXPORT_TABLES,
  MEMORIES_EXPORT_TABLES,
  buildStoreZip,
  collectMediaRefs,
  crc32,
  getLastExportedAt,
  getLastMemoriesExportedAt,
  isExportReminderDue,
  runFullExport,
  runMemoriesExport,
  sanitizeZipPath,
  setLastExportedAt,
  setLastMemoriesExportedAt,
} from './exportZip'

function parseZipEntries(bytes: Uint8Array): Array<{ name: string; data: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const td = new TextDecoder()
  const out: Array<{ name: string; data: Uint8Array }> = []
  let offset = 0
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const size = view.getUint32(offset + 18, true)
    const name = td.decode(bytes.subarray(offset + 30, offset + 30 + nameLen))
    const dataStart = offset + 30 + nameLen + extraLen
    const data = bytes.subarray(dataStart, dataStart + size)
    out.push({ name, data })
    offset = dataStart + size
  }
  return out
}

describe('exportZip', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('strictly excludes dropped puzzles, puzzle_messages, and push_subscriptions from EXPORT_TABLES', () => {
    const names = EXPORT_TABLES as readonly string[]
    expect(names).not.toContain('puzzles')
    expect(names).not.toContain('puzzle_messages')
    expect(names).not.toContain('push_subscriptions')
    expect(names).toContain('playlist_items')
    expect(names).toContain('daily_surprises')
    expect(names).toContain('badges_earned')
    expect(names).toContain('notes')
    expect(names).toContain('playlist_items')
  })

  it('computes standard CRC32 and sanitizes zip paths safely', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(sanitizeZipPath('../secrets\\a:b*c?.txt')).toBe('secrets/a_b_c_.txt')
    expect(sanitizeZipPath('/./../')).toBe('file')
  })

  it('builds a valid Store ZIP with local headers, central directory, and EOCD signature', () => {
    const bytes = buildStoreZip([
      { name: 'manifest.json', data: '{"ok":true}' },
      { name: 'media/memories/pic.bin', data: new Uint8Array([1, 2, 3, 4]) },
    ], new Date('2026-12-28T02:00:00Z'))

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50)

    const entries = parseZipEntries(bytes)
    expect(entries.map((e) => e.name)).toEqual(['manifest.json', 'media/memories/pic.bin'])
    expect(new TextDecoder().decode(entries[0].data)).toBe('{"ok":true}')
    expect(Array.from(entries[1].data)).toEqual([1, 2, 3, 4])
  })

  it('collects unique media references across all active buckets and tables including avatar photos', () => {
    const refs = collectMediaRefs({
      profiles: [{ avatar: 'avatars/a/pic.webp' }, { avatar: '🌸' }, { avatar: null }],
      notes: [{ photo_path: 'notes/a/1.webp' }, { photo_path: 'notes/a/1.webp' }, { photo_path: null }],
      selfies: [{ storage_path: 'a/2026-12-28/s.webp' }],
      capsules: [{ photo_path: 'capsules/a/p.webp', voice_path: 'capsules/a/v.webm' }],
      voice_notes: [{ storage_path: 'a/vn.webm' }],
    })
    expect(refs).toEqual([
      { bucket: 'selfies', path: 'a/2026-12-28/s.webp', table: 'selfies' },
      { bucket: 'memories', path: 'avatars/a/pic.webp', table: 'profiles' },
      { bucket: 'memories', path: 'notes/a/1.webp', table: 'notes' },
      { bucket: 'memories', path: 'capsules/a/p.webp', table: 'capsules' },
      { bucket: 'voice', path: 'capsules/a/v.webm', table: 'capsules' },
      { bucket: 'voice', path: 'a/vn.webm', table: 'voice_notes' },
    ])
  })

  it('paginates >1000 rows, strips push_subscriptions, downloads signed media, and records skipped files gracefully', async () => {
    const manyNotes = Array.from({ length: 1205 }, (_, i) => ({
      id: `n-${String(i).padStart(4, '0')}`,
      body: `note ${i}`,
      photo_path: i === 0 ? 'notes/a/ok.webp' : null,
    }))
    const mockClient = {
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: async (from: number, to: number) => {
              if (table === 'notes') {
                return { data: manyNotes.slice(from, to + 1), error: null }
              }
              if (table === 'profiles') {
                return {
                  data: [{ id: 'a', display_name: 'Sunny', push_subscriptions: [{ endpoint: 'secret' }] }],
                  error: null,
                }
              }
              if (table === 'selfies') {
                return { data: [{ id: 's-1', storage_path: 'a/expired.jpg' }], error: null }
              }
              return { data: [], error: null }
            },
          }),
        }),
      }),
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (path: string) => {
            if (bucket === 'selfies' && path === 'a/expired.jpg') {
              return { data: null, error: { message: 'Object not found' } }
            }
            return { data: { signedUrl: `https://mock.local/${bucket}/${path}` }, error: null }
          },
        }),
      },
    } as unknown as SupabaseClient

    const progressPhases = new Set<string>()
    const result = await runFullExport(
      mockClient,
      { id: 'a', role: 'a', displayName: 'Sunny' },
      {
        now: new Date('2026-12-28T02:00:00Z'),
        fetchImpl: async () => new Response(new Uint8Array([9, 8, 7]), { status: 200 }),
        onProgress: (p) => progressPhases.add(p.phase),
      },
    )

    expect(result.filename).toBe('our-little-home-backup-2026-12-28.zip')
    expect(result.manifest.tableCounts.notes).toBe(1205)
    expect(result.manifest.mediaCount).toBe(2)
    expect(result.manifest.mediaDownloaded).toBe(1)
    expect(result.manifest.skippedFiles).toEqual([
      { bucket: 'selfies', path: 'a/expired.jpg', reason: 'Object not found', expected: false },
    ])
    expect(result.manifest.failedMediaCount).toBe(1)
    expect(result.manifest.expectedExpiredCount).toBe(0)
    expect(progressPhases.has('tables')).toBe(true)
    expect(progressPhases.has('media')).toBe(true)
    expect(progressPhases.has('zip')).toBe(true)
    expect(progressPhases.has('done')).toBe(true)

    const zipBytes = new Uint8Array(await result.blob.arrayBuffer())
    const entries = parseZipEntries(zipBytes)
    const profilesEntry = entries.find((e) => e.name === 'data/profiles.json')!
    expect(new TextDecoder().decode(profilesEntry.data)).not.toContain('push_subscriptions')
    expect(entries.some((e) => e.name === 'media/memories/notes/a/ok.webp')).toBe(true)
  })

  it('tracks last exported timestamp and triggers gentle reminder after 30 days', () => {
    const now = new Date('2026-12-28T00:00:00Z')
    expect(getLastExportedAt('user-a')).toBeNull()
    expect(isExportReminderDue(null, now)).toBe(true)
    expect(isExportReminderDue('2026-12-10T00:00:00Z', now)).toBe(false)
    expect(isExportReminderDue('2026-11-20T00:00:00Z', now)).toBe(true)

    setLastExportedAt('user-a', '2026-12-28T00:00:00Z')
    expect(getLastExportedAt('user-a')).toBe('2026-12-28T00:00:00Z')
    expect(isExportReminderDue(getLastExportedAt('user-a'), now)).toBe(false)

    // Memories export timestamp stays independent from full backup timestamp
    expect(getLastMemoriesExportedAt('user-a')).toBeNull()
    setLastMemoriesExportedAt('user-a', '2026-12-29T00:00:00Z')
    expect(getLastMemoriesExportedAt('user-a')).toBe('2026-12-29T00:00:00Z')
    expect(getLastExportedAt('user-a')).toBe('2026-12-28T00:00:00Z')
  })

  it('strictly excludes website/system tables from MEMORIES_EXPORT_TABLES', () => {
    const names = MEMORIES_EXPORT_TABLES as readonly string[]
    expect(names).not.toContain('app_settings')
    expect(names).not.toContain('pet_state')
    expect(names).not.toContain('room_unlocks')
    expect(names).not.toContain('star_ledger')
    expect(names).not.toContain('events_feed')
    expect(names).not.toContain('daily_question_assignments')
    expect(names).not.toContain('badges_earned')
    expect(names).not.toContain('daily_surprises')
    expect(names).not.toContain('feelings')
    expect(names).not.toContain('profiles')
    expect(names).not.toContain('puzzles')
    expect(names).not.toContain('puzzle_messages')
    expect(names).not.toContain('push_subscriptions')
    expect(names).toContain('playlist_items')
  })

  it('builds a human-readable memories & media ZIP with zero JSON files and excludes soft-deleted items', async () => {
    const mockData: Record<string, Record<string, unknown>[]> = {
      profiles: [
        { id: 'uid-a', role: 'a', display_name: 'Sunny', nickname: 'Sunshine' },
        { id: 'uid-b', role: 'b', display_name: 'Moonie', nickname: null },
      ],
      notes: [
        {
          id: 'n1',
          author_id: 'uid-a',
          kind: 'sweet',
          body: 'Loved our coffee walk!',
          is_draft: false,
          photo_path: 'notes/uid-a/coffee.webp',
          deleted_at: null,
          created_at: '2026-12-27T09:00:00Z',
        },
        {
          id: 'n2',
          author_id: 'uid-b',
          kind: 'wish',
          body: 'Watch a meteor shower together',
          tag: 'medium',
          status: 'open',
          is_draft: false,
          photo_path: null,
          deleted_at: null,
          created_at: '2026-12-26T09:00:00Z',
        },
        {
          id: 'n3',
          author_id: 'uid-a',
          kind: 'sweet',
          body: 'Deleted secret draft',
          is_draft: false,
          photo_path: 'notes/uid-a/deleted.webp',
          deleted_at: '2026-12-27T10:00:00Z',
          created_at: '2026-12-25T09:00:00Z',
        },
      ],
      letters: [
        {
          id: 'l1',
          from_id: 'uid-b',
          to_id: 'uid-a',
          body: 'Dear Sunshine, always yours.',
          stationery: 'blush',
          deliver_at: '2026-12-28T00:00:00Z',
          opened_at: '2026-12-28T01:00:00Z',
          photo_path: null,
        },
      ],
      capsules: [
        {
          id: 'c1',
          author_id: 'uid-a',
          to: 'both',
          title: 'First Winter',
          body: 'Stay warm forever.',
          unlock_at: '2026-12-28T00:00:00Z',
          opened_at: '2026-12-28T01:00:00Z',
          photo_path: 'capsules/uid-a/snow.webp',
          voice_path: 'capsules/uid-a/hello.webm',
        },
      ],
      voice_notes: [
        {
          id: 'v1',
          from_id: 'uid-b',
          to_id: 'uid-a',
          storage_path: 'uid-b/goodnight.webm',
          duration_s: 14,
          caption: 'Goodnight message',
          favorited: true,
          created_at: '2026-12-27T22:00:00Z',
        },
      ],
      wishlist_items: [
        {
          id: 'w1',
          owner_id: 'uid-a',
          title: 'Cozy knitted scarf',
          occasion: 'Winter',
          note: 'Cream color',
          link: 'https://example.com/scarf',
          revealed: true,
          got_it: false,
          created_at: '2026-12-20T00:00:00Z',
        },
      ],
      timeline_events: [
        {
          id: 't1',
          title: 'Our first call',
          event_date: '2026-12-22',
          emoji: '📞',
          description: 'Talked for three hours!',
          photo_path: null,
          deleted_at: null,
        },
      ],
      selfies: [{ id: 's1', storage_path: 'uid-a/expired-selfie.jpg' }],
    }

    const mockClient = {
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: async (from: number, to: number) => ({
              data: (mockData[table] ?? []).slice(from, to + 1),
              error: null,
            }),
          }),
        }),
      }),
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (path: string) => {
            if (bucket === 'selfies' && path === 'uid-a/expired-selfie.jpg') {
              return { data: null, error: { message: 'Expired selfie' } }
            }
            return { data: { signedUrl: `https://mock.local/${bucket}/${path}` }, error: null }
          },
        }),
      },
    } as unknown as SupabaseClient

    const result = await runMemoriesExport(
      mockClient,
      { id: 'uid-a', role: 'a', displayName: 'Sunny' },
      {
        now: new Date('2026-12-28T02:00:00Z'),
        daysOfUs: 7,
        fetchImpl: async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      },
    )

    expect(result.filename).toBe('our-little-home-memories-2026-12-28.zip')
    expect(result.summary.sectionsCount).toBe(7)
    expect(result.summary.itemsCount).toBe(7)
    expect(result.summary.mediaCount).toBe(5)
    expect(result.summary.mediaDownloaded).toBe(4)
    expect(result.summary.skippedFiles).toEqual([
      { bucket: 'selfies', path: 'uid-a/expired-selfie.jpg', reason: 'Expired selfie', expected: false },
    ])
    expect(result.summary.failedMediaCount).toBe(1)
    expect(result.summary.expectedExpiredCount).toBe(0)

    const zipBytes = new Uint8Array(await result.blob.arrayBuffer())
    const entries = parseZipEntries(zipBytes)
    const entryNames = entries.map((e) => e.name)
    const readText = (name: string) => new TextDecoder().decode(entries.find((e) => e.name === name)!.data)

    // Strictly zero database JSON or manifest files
    expect(entryNames).toContain('README.txt')
    expect(entryNames).not.toContain('manifest.json')
    expect(entryNames.some((n) => n.startsWith('data/') || n.endsWith('.json'))).toBe(false)

    // Keepsake files exist with readable names & relative media links
    const sweetText = readText('memories/sweet-things.md')
    expect(sweetText).toContain('Sunshine')
    expect(sweetText).toContain('Loved our coffee walk!')
    expect(sweetText).toContain('../photos/notes/coffee.webp')
    expect(sweetText).not.toContain('uid-a')
    expect(sweetText).not.toContain('Deleted secret draft')

    expect(readText('memories/little-wishes.md')).toContain('Watch a meteor shower together')
    expect(readText('memories/letters.md')).toContain('From Moonie to Sunshine')
    expect(readText('memories/time-capsules.md')).toContain('../photos/capsules/snow.webp')
    expect(readText('memories/time-capsules.md')).toContain('../voice-notes/capsules/hello.webm')
    expect(readText('memories/voice-notes.md')).toContain('../voice-notes/drawer/goodnight.webm')
    expect(readText('memories/wishlist.md')).toContain('Cozy knitted scarf')
    expect(readText('memories/timeline-milestones.md')).toContain('Our first call')

    // Downloaded media paths exist; deleted note photo is excluded
    expect(entryNames).toContain('photos/notes/coffee.webp')
    expect(entryNames).not.toContain('photos/notes/deleted.webp')
    expect(entryNames).toContain('photos/capsules/snow.webp')
    expect(entryNames).toContain('voice-notes/capsules/hello.webm')
    expect(entryNames).toContain('voice-notes/drawer/goodnight.webm')

    // Expired selfie skip & Day milestone are documented in README.txt
    expect(readText('README.txt')).toContain('Expired selfie')
    expect(readText('README.txt')).toContain('Milestone: Day 7 of us')
  })

  it('C2: handles expected expired selfies, partial table failures, and total failures for both exports', async () => {
    const now = new Date('2026-12-28T12:00:00Z')
    const makeClient = (failTable: (t: string) => boolean, selfies: Record<string, unknown>[] = []) =>
      ({
        from: (table: string) => ({
          select: () => ({
            order: () => ({
              range: async () => {
                if (failTable(table)) return { data: null, error: { message: 'boom' } }
                if (table === 'selfies') return { data: selfies, error: null }
                return { data: [], error: null }
              },
            }),
          }),
        }),
        storage: {
          from: () => ({
            createSignedUrl: async () => ({ data: null, error: { message: 'expired' } }),
          }),
        },
      }) as unknown as SupabaseClient

    // Total failure throws ExportError
    await expect(
      runFullExport(makeClient(() => true), { id: 'a', role: 'a', displayName: 'Sunny' }, { now }),
    ).rejects.toThrow(/No backup file was downloaded/)
    await expect(
      runMemoriesExport(makeClient(() => true), { id: 'a', role: 'a', displayName: 'Sunny' }, { now }),
    ).rejects.toThrow(/No ZIP file was downloaded/)

    // Partial failure + expected expired selfie
    const expiredSelfie = { id: 's1', storage_path: 'a/old.jpg', image_expires_at: '2026-12-27T00:00:00Z' }
    const partialFull = await runFullExport(
      makeClient((t) => t === 'notes', [expiredSelfie]),
      { id: 'a', role: 'a', displayName: 'Sunny' },
      { now },
    )
    expect(partialFull.manifest.tableErrors).toEqual({ notes: 'boom' })
    expect(partialFull.manifest.expectedExpiredCount).toBe(1)
    expect(partialFull.manifest.failedMediaCount).toBe(0)

    const partialMem = await runMemoriesExport(
      makeClient((t) => t === 'letters', [expiredSelfie]),
      { id: 'a', role: 'a', displayName: 'Sunny' },
      { now },
    )
    expect(partialMem.summary.tableErrors).toEqual({ letters: 'boom' })
    expect(partialMem.summary.expectedExpiredCount).toBe(1)
    expect(partialMem.summary.failedMediaCount).toBe(0)
  })

  it('S3: formats ZIP filename dates and Markdown dates in the user local timezone instead of UTC', async () => {
    const lateNightUtc = new Date('2026-12-28T21:30:00Z') // 2026-12-29 02:30 in Asia/Karachi (UTC+5)
    const client = {
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: async () => ({
              data:
                table === 'notes'
                  ? [
                      {
                        id: 'n1',
                        author_id: 'a',
                        kind: 'sweet',
                        body: 'Midnight hug',
                        is_draft: false,
                        deleted_at: null,
                        created_at: '2026-12-28T21:30:00Z',
                      },
                    ]
                  : table === 'profiles'
                    ? [{ id: 'a', role: 'a', display_name: 'Sunny', timezone: 'Asia/Karachi' }]
                    : [],
              error: null,
            }),
          }),
        }),
      }),
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
    } as unknown as SupabaseClient

    const fullRes = await runFullExport(
      client,
      { id: 'a', role: 'a', displayName: 'Sunny' },
      { now: lateNightUtc, timeZone: 'Asia/Karachi' },
    )
    expect(fullRes.filename).toBe('our-little-home-backup-2026-12-29.zip')

    const memRes = await runMemoriesExport(
      client,
      { id: 'a', role: 'a', displayName: 'Sunny' },
      { now: lateNightUtc, timeZone: 'Asia/Karachi' },
    )
    expect(memRes.filename).toBe('our-little-home-memories-2026-12-29.zip')
    const rawZip = new TextDecoder().decode(await memRes.blob.arrayBuffer())
    expect(rawZip).toContain('## 2026-12-29 — Sunny')
  })
})
