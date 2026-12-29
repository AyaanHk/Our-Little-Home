import type { SupabaseClient } from '@supabase/supabase-js'
import {
  EXPORT_TABLES,
  buildStoreZip,
  collectMediaRefs,
  crc32,
  getLastExportedAt,
  isExportReminderDue,
  runFullExport,
  sanitizeZipPath,
  setLastExportedAt,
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
    expect(names).toContain('daily_surprises')
    expect(names).toContain('badges_earned')
    expect(names).toContain('notes')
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
      { bucket: 'selfies', path: 'a/expired.jpg', reason: 'Object not found' },
    ])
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
  })
})
