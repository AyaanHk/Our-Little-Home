// Tests the REAL code of all four Edge Functions, with a pretend database and a pretend Deno.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (req: Request) => Promise<Response>

interface MockStorageEntry {
  id: string | null
  name: string
  created_at?: string
}

const h = vi.hoisted(() => {
  const state = {
    user: { id: 'A' } as { id: string } | null,
    profileIds: ['A', 'B'],
    profileRows: null as Array<Record<string, unknown>> | null,
    pushSubs: [] as Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth_key: string }>,
    dueLetters: [] as Array<{ id: string; from_id: string; to_id: string; deliver_at: string }>,
    dueCapsules: [] as Array<{ id: string; author_id: string; to: 'a' | 'b' | 'both' | 'self'; unlock_at: string }>,
    envExtra: {} as Record<string, string>,
    deletedSubIds: [] as string[],
    letterUpdates: [] as Array<{ patch: Record<string, unknown>; id: string }>,
    capsuleUpdates: [] as Array<{ patch: Record<string, unknown>; id: string }>,
    userEmails: { A: 'a@example.test', B: 'b@example.test' } as Record<string, string>,
    updatedPasswordFor: [] as Array<[string, string]>,
    signedOutCalls: [] as Array<[string, string]>,
    insertedEvents: [] as Array<Record<string, unknown>>,
    recentResetCount: 0,
    rpcCalls: [] as string[],
    expiredRows: [] as Array<{ id: string; storage_path: string; status: string }>,
    activeSelfiePaths: [] as string[],
    activeNotePaths: [] as string[],
    activeVoicePaths: [] as string[],
    activeLetterPaths: [] as string[],
    activeTimelinePaths: [] as string[],
    activeCorkboardPaths: [] as string[],
    activeBucketPaths: [] as string[],
    activeAdventurePaths: [] as string[],
    activeAvatarPaths: [] as string[],
    activeCapsulePhotoPaths: [] as string[],
    activeCapsuleVoicePaths: [] as string[],
    failCapsuleLookup: false,
    quietQueueRows: [] as Array<{ id: string; recipient_id: string; notif_type: string; flushed_at: string | null }>,
    orderCalls: [] as Array<{ table: string; col: string; ascending: boolean }>,
    otdNotes: [] as Array<{ created_at: string }>,
    otdTimeline: [] as Array<{ event_date: string }>,
    otdRpcCount: undefined as number | undefined,
    queriedTables: [] as string[],
    bucketTree: {} as Record<string, Record<string, MockStorageEntry[]>>,
    removeError: null as { message: string } | null,
    removed: [] as Array<{ bucket: string; paths: string[] }>,
    updates: [] as Array<{ patch: Record<string, unknown>; ids: string[] }>,
    dbTouched: 0,
  }
  const builder = (table: string) => {
    let patch: Record<string, unknown> | null = null
    let isDelete = false
    let isRangeQuery = false
    let eqCol: string | null = null
    let eqVal: string | null = null
    let lastSelectCol = ''
    const b: Record<string, unknown> = {}
    const chain = () => b
    b.select = (col?: string) => {
      if (typeof col === 'string') lastSelectCol = col
      return b
    }
    b.eq = (col: string, val: string) => {
      eqCol = col
      eqVal = val
      if (table === 'letters' && patch && col === 'id') {
        state.letterUpdates.push({ patch, id: val })
      } else if (table === 'capsules' && patch && col === 'id') {
        state.capsuleUpdates.push({ patch, id: val })
      }
      return b
    }
    b.gte = chain
    b.is = chain
    b.not = chain
    b.lte = chain
    b.limit = chain
    b.order = (col: string, opts?: { ascending?: boolean }) => {
      state.orderCalls.push({ table, col, ascending: opts?.ascending !== false })
      return b
    }
    b.range = () => {
      isRangeQuery = true
      return b
    }
    b.insert = (row: Record<string, unknown>) => {
      state.dbTouched++
      if (table === 'events_feed') state.insertedEvents.push(row)
      if (table === 'quiet_push_queue') {
        state.quietQueueRows.push({
          id: `qq-${state.quietQueueRows.length + 1}`,
          recipient_id: String(row.recipient_id ?? ''),
          notif_type: String(row.notif_type ?? ''),
          flushed_at: null,
        })
      }
      return Promise.resolve({ error: null })
    }
    b.update = (p: Record<string, unknown>) => {
      patch = p
      return b
    }
    b.delete = () => {
      isDelete = true
      return b
    }
    b.in = (_c: string, ids: string[]) => {
      if (isDelete && table === 'push_subscriptions') {
        state.deletedSubIds.push(...ids)
      } else if (table === 'quiet_push_queue' && patch) {
        for (const r of state.quietQueueRows) {
          if (ids.includes(r.id) && r.flushed_at === null) {
            r.flushed_at = String(patch.flushed_at ?? 'now')
          }
        }
      } else if (patch) {
        state.updates.push({ patch, ids })
      }
      return Promise.resolve({ error: null })
    }
    b.then = (resolve: (v: unknown) => void) => {
      state.dbTouched++
      state.queriedTables.push(table)
      if (table === 'profiles') {
        resolve({
          data: state.profileRows ?? state.profileIds.map((id) => ({ id, avatar: state.activeAvatarPaths[0] ?? null })),
          error: null,
        })
      } else if (table === 'push_subscriptions') {
        const filtered =
          eqCol === 'user_id' && eqVal
            ? state.pushSubs.filter((s) => s.user_id === eqVal)
            : state.pushSubs
        resolve({ data: filtered, error: null })
      } else if (table === 'events_feed') {
        resolve({
          data: Array.from({ length: state.recentResetCount }, (_, i) => ({ id: `r-${i}` })),
          error: null,
        })
      } else if (table === 'selfies' && isRangeQuery) {
        resolve({ data: state.activeSelfiePaths.map((storage_path) => ({ storage_path })), error: null })
      } else if (table === 'notes' && isRangeQuery) {
        resolve({ data: state.activeNotePaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'notes' && !patch) {
        resolve({ data: state.otdNotes, error: null })
      } else if (table === 'voice_notes' && isRangeQuery) {
        resolve({ data: state.activeVoicePaths.map((storage_path) => ({ storage_path })), error: null })
      } else if (table === 'letters' && isRangeQuery) {
        resolve({ data: state.activeLetterPaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'timeline_events' && isRangeQuery) {
        resolve({ data: state.activeTimelinePaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'timeline_events' && !patch) {
        resolve({ data: state.otdTimeline, error: null })
      } else if (table === 'corkboard_items' && isRangeQuery) {
        resolve({ data: state.activeCorkboardPaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'bucket_places' && isRangeQuery) {
        resolve({ data: state.activeBucketPaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'adventure_ideas' && isRangeQuery) {
        resolve({ data: state.activeAdventurePaths.map((photo_path) => ({ photo_path })), error: null })
      } else if (table === 'capsules' && isRangeQuery) {
        if (state.failCapsuleLookup) {
          resolve({ data: null, error: { message: 'db unavailable' } })
        } else {
          const rows =
            lastSelectCol === 'photo_path'
              ? state.activeCapsulePhotoPaths.map((photo_path) => ({ photo_path }))
              : state.activeCapsuleVoicePaths.map((voice_path) => ({ voice_path }))
          resolve({ data: rows, error: null })
        }
      } else if (table === 'letters') {
        resolve({ data: patch ? null : state.dueLetters, error: null })
      } else if (table === 'capsules') {
        resolve({ data: patch ? null : state.dueCapsules, error: null })
      } else if (table === 'quiet_push_queue') {
        resolve({ data: state.quietQueueRows.filter((r) => r.flushed_at === null), error: null })
      } else {
        resolve({ data: state.expiredRows, error: null })
      }
    }
    return b
  }
  const client = {
    auth: {
      getUser: async () =>
        state.user
          ? { data: { user: state.user }, error: null }
          : { data: { user: null }, error: { message: 'bad token' } },
      signInWithPassword: async ({ email }: { email: string; password: string }) => ({
        data: { session: { access_token: `jwt-for-${email}` } },
        error: null,
      }),
      admin: {
        updateUserById: async (id: string, a: { password: string }) => {
          state.updatedPasswordFor.push([id, a.password])
          return { data: { user: { id, email: state.userEmails[id] } }, error: null }
        },
        getUserById: async (id: string) => ({
          data: { user: { id, email: state.userEmails[id] } },
          error: null,
        }),
        signOut: async (jwt: string, scope = 'global') => {
          state.signedOutCalls.push([jwt, scope])
          return { error: null }
        },
      },
    },
    rpc: async (name: string) => {
      state.rpcCalls.push(name)
      if (name === 'on_this_day_count') {
        return state.otdRpcCount !== undefined
          ? { data: state.otdRpcCount, error: null }
          : { data: null, error: { code: 'PGRST202', message: 'not deployed' } }
      }
      return { data: 0, error: null }
    },
    from: (t: string) => builder(t),
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string) => ({
          data: state.bucketTree[bucket]?.[prefix] ?? [],
          error: null,
        }),
        remove: async (paths: string[]) => {
          state.removed.push({ bucket, paths })
          return { error: state.removeError }
        },
      }),
    },
  }
  return { state, client }
})

vi.mock('@supabase/supabase-js', () => ({ createClient: () => h.client }))

let resetHandler: Handler
let cleanupHandler: Handler
let pushHandler: Handler
let notifyDueHandler: Handler

const req = (init: RequestInit & { token?: string; secret?: string } = {}) =>
  new Request('http://fn', {
    method: init.method ?? 'POST',
    headers: {
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      ...(init.secret ? { 'x-cleanup-secret': init.secret } : {}),
    },
    body: init.body,
  })

async function load(path: string): Promise<Handler> {
  let captured: Handler | undefined
  ;(globalThis as Record<string, unknown>).Deno = {
    serve: (fn: Handler) => {
      captured = fn
    },
    env: {
      get: (k: string) =>
        ({
          SUPABASE_URL: 'http://x',
          SUPABASE_SERVICE_ROLE_KEY: 'k',
          CLEANUP_SECRET: 'open-sesame',
          ...h.state.envExtra,
        } as Record<string, string>)[k],
    },
  }
  await import(path)
  return captured!
}

async function generateVapidAndUaKeys() {
  const b64u = (buf: ArrayBuffer) =>
    Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  const vapidPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const vapidPubRaw = await crypto.subtle.exportKey('raw', vapidPair.publicKey)
  const vapidPrivJwk = await crypto.subtle.exportKey('jwk', vapidPair.privateKey)
  const uaPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const uaPubRaw = await crypto.subtle.exportKey('raw', uaPair.publicKey)
  const authSecret = crypto.getRandomValues(new Uint8Array(16))
  return {
    vapidEnv: {
      VAPID_PUBLIC_KEY: b64u(vapidPubRaw),
      VAPID_PRIVATE_KEY: vapidPrivJwk.d!,
      VAPID_SUBJECT: 'mailto:test@example.com',
    },
    p256dh: b64u(uaPubRaw),
    auth_key: b64u(authSecret.buffer),
  }
}

beforeEach(async () => {
  Object.assign(h.state, {
    user: { id: 'A' },
    profileIds: ['A', 'B'],
    profileRows: null,
    pushSubs: [],
    dueLetters: [],
    dueCapsules: [],
    envExtra: {},
    deletedSubIds: [],
    letterUpdates: [],
    capsuleUpdates: [],
    updatedPasswordFor: [],
    signedOutCalls: [],
    insertedEvents: [],
    recentResetCount: 0,
    rpcCalls: [],
    expiredRows: [],
    activeSelfiePaths: [],
    activeNotePaths: [],
    activeVoicePaths: [],
    activeLetterPaths: [],
    activeTimelinePaths: [],
    activeCorkboardPaths: [],
    activeBucketPaths: [],
    activeAdventurePaths: [],
    activeAvatarPaths: [],
    activeCapsulePhotoPaths: [],
    activeCapsuleVoicePaths: [],
    failCapsuleLookup: false,
    quietQueueRows: [],
    orderCalls: [],
    otdNotes: [],
    otdTimeline: [],
    otdRpcCount: undefined,
    queriedTables: [],
    bucketTree: {},
    removeError: null,
    removed: [],
    updates: [],
    dbTouched: 0,
  })
  resetHandler ??= await load('../reset-other-password/index.ts')
  cleanupHandler ??= await load('../cleanup-selfies/index.ts')
  pushHandler ??= await load('../send-push/index.ts')
  notifyDueHandler ??= await load('../notify-due/index.ts')
})

describe('reset-other-password', () => {
  const ask = (password: unknown, token = 'jwt') => resetHandler(req({ token, body: JSON.stringify({ password }) }))

  it('answers the browser preflight', async () => {
    const res = await resetHandler(req({ method: 'OPTIONS' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
  it("sets the OTHER person's password, invalidates their sessions, and logs a feed event", async () => {
    const res = await ask('temporary-pass')
    expect(res.status).toBe(200)
    expect(h.state.updatedPasswordFor).toEqual([['B', 'temporary-pass']])
    expect(h.state.signedOutCalls).toEqual([['jwt-for-b@example.test', 'global']])
    expect(h.state.insertedEvents).toEqual([
      { type: 'password_reset', actor_id: 'A', payload: { target_id: 'B' } },
    ])
  })
  it('works the other way round too', async () => {
    h.state.user = { id: 'B' }
    await ask('temporary-pass')
    expect(h.state.updatedPasswordFor).toEqual([['A', 'temporary-pass']])
    expect(h.state.signedOutCalls).toEqual([['jwt-for-a@example.test', 'global']])
    expect(h.state.insertedEvents).toEqual([
      { type: 'password_reset', actor_id: 'B', payload: { target_id: 'A' } },
    ])
  })
  it('refuses when not signed in', async () => {
    h.state.user = null
    expect((await ask('temporary-pass', '')).status).toBe(401)
    expect(h.state.updatedPasswordFor).toEqual([])
    expect(h.state.insertedEvents).toEqual([])
  })
  it('refuses strangers (signed in, but not one of the two)', async () => {
    h.state.user = { id: 'STRANGER' }
    expect((await ask('temporary-pass')).status).toBe(403)
    expect(h.state.updatedPasswordFor).toEqual([])
    expect(h.state.insertedEvents).toEqual([])
  })
  it('refuses short, long and missing passwords', async () => {
    expect((await ask('short')).status).toBe(400)
    expect((await ask('x'.repeat(73))).status).toBe(400)
    expect((await ask(undefined)).status).toBe(400)
    expect(h.state.updatedPasswordFor).toEqual([])
  })
  it('rate-limits password resets to 3 per 15 minutes', async () => {
    h.state.recentResetCount = 3
    const res = await ask('temporary-pass')
    expect(res.status).toBe(429)
    expect(h.state.updatedPasswordFor).toEqual([])
  })
})

describe('cleanup-selfies', () => {
  it('refuses a wrong or missing secret without touching the database', async () => {
    expect((await cleanupHandler(req({ secret: 'nope' }))).status).toBe(401)
    expect((await cleanupHandler(req())).status).toBe(401)
    expect(h.state.dbTouched).toBe(0)
  })
  it('does nothing when no photo has expired and no orphans exist', async () => {
    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({
      deleted: 0,
      orphanedSelfies: 0,
      orphanedNotePhotos: 0,
      orphanedVoiceNotes: 0,
      orphanedCapsulePhotos: 0,
      orphanedLetterPhotos: 0,
      orphanedTimelinePhotos: 0,
      orphanedCorkboardPhotos: 0,
      orphanedBucketPhotos: 0,
      orphanedAdventurePhotos: 0,
      orphanedAvatarPhotos: 0,
      orphanedStripPhotos: 0,
      orphanedSurprisePhotos: 0,
      orphanedDoodlePhotos: 0,
    })
    expect(h.state.removed).toEqual([])
    expect(h.state.rpcCalls).toContain('purge_deleted_notes')
    expect(h.state.rpcCalls).toContain('purge_expired_soft_deleted_memories')
  })
  it('deletes expired files, clears the paths, and turns unconfirmed ones into "retry"', async () => {
    h.state.expiredRows = [
      { id: '1', storage_path: 'A/d/a.jpg', status: 'pending' },
      { id: '2', storage_path: 'B/d/b.jpg', status: 'confirmed' },
    ]
    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({
      deleted: 2,
      orphanedSelfies: 0,
      orphanedNotePhotos: 0,
      orphanedVoiceNotes: 0,
      orphanedCapsulePhotos: 0,
      orphanedLetterPhotos: 0,
      orphanedTimelinePhotos: 0,
      orphanedCorkboardPhotos: 0,
      orphanedBucketPhotos: 0,
      orphanedAdventurePhotos: 0,
      orphanedAvatarPhotos: 0,
      orphanedStripPhotos: 0,
      orphanedSurprisePhotos: 0,
      orphanedDoodlePhotos: 0,
    })
    expect(h.state.removed).toEqual([{ bucket: 'selfies', paths: ['A/d/a.jpg', 'B/d/b.jpg'] }])
    const pending = h.state.updates.find((u) => u.ids.includes('1'))!
    const confirmed = h.state.updates.find((u) => u.ids.includes('2'))!
    // S-16: pending selfies stay 'pending' for 24h after photo expires so partner can still confirm.
    expect(pending.patch).toMatchObject({ storage_path: null })
    expect(pending.patch).not.toHaveProperty('status')
    expect(confirmed.patch).toMatchObject({ storage_path: null })
    expect(confirmed.patch).not.toHaveProperty('status')
  })
  it('leaves the rows alone if the files could not be removed (it retries next hour)', async () => {
    h.state.expiredRows = [{ id: '1', storage_path: 'A/d/a.jpg', status: 'pending' }]
    h.state.removeError = { message: 'boom' }
    expect((await cleanupHandler(req({ secret: 'open-sesame' }))).status).toBe(500)
    expect(h.state.updates).toEqual([])
  })
  it('C1: preserves sealed capsule voice notes & photos >24h, removes real capsule orphans, and skips sweep on lookup error', async () => {
    const oldIso = new Date(Date.now() - 48 * 3_600_000).toISOString()

    h.state.activeVoicePaths = ['A/kept-voice.webm']
    h.state.activeCapsuleVoicePaths = ['capsules/A/sealed-voice.webm']
    h.state.activeCapsulePhotoPaths = ['capsules/A/sealed-photo.webp']
    h.state.bucketTree = {
      voice: {
        '': [
          { id: null, name: 'A' },
          { id: null, name: 'capsules' },
        ],
        A: [{ id: 'v1', name: 'kept-voice.webm', created_at: oldIso }],
        capsules: [{ id: null, name: 'A' }],
        'capsules/A': [
          { id: 'cv1', name: 'sealed-voice.webm', created_at: oldIso },
          { id: 'cv2', name: 'orphan-cap-voice.webm', created_at: oldIso },
        ],
      },
      memories: {
        capsules: [{ id: null, name: 'A' }],
        'capsules/A': [
          { id: 'cp1', name: 'sealed-photo.webp', created_at: oldIso },
          { id: 'cp2', name: 'orphan-cap-photo.webp', created_at: oldIso },
        ],
      },
    }

    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({
      deleted: 0,
      orphanedSelfies: 0,
      orphanedNotePhotos: 0,
      orphanedVoiceNotes: 1,
      orphanedCapsulePhotos: 1,
      orphanedLetterPhotos: 0,
      orphanedTimelinePhotos: 0,
      orphanedCorkboardPhotos: 0,
      orphanedBucketPhotos: 0,
      orphanedAdventurePhotos: 0,
      orphanedAvatarPhotos: 0,
      orphanedStripPhotos: 0,
      orphanedSurprisePhotos: 0,
      orphanedDoodlePhotos: 0,
    })
    expect(h.state.removed).toEqual([
      { bucket: 'voice', paths: ['capsules/A/orphan-cap-voice.webm'] },
      { bucket: 'memories', paths: ['capsules/A/orphan-cap-photo.webp'] },
    ])

    // If capsules lookup fails, ALL orphan sweeps must be aborted safely (no partial deletes)
    h.state.removed = []
    h.state.orderCalls = []
    h.state.failCapsuleLookup = true
    const safeRes = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(safeRes.status).toBe(200)
    expect(await safeRes.json()).toMatchObject({ skippedOrphanSweep: true })
    expect(h.state.removed).toEqual([])
    expect(h.state.orderCalls.some((c) => c.table === 'selfies' && c.col === 'id' && c.ascending)).toBe(true)
    expect(h.state.orderCalls.some((c) => c.table === 'notes' && c.col === 'id' && c.ascending)).toBe(true)
  })

  it('sweeps orphaned selfies, note photos, voice clips, letter, timeline, and corkboard photos >24h while keeping recent and referenced files', async () => {
    const oldIso = new Date(Date.now() - 30 * 3_600_000).toISOString()
    const freshIso = new Date(Date.now() - 2 * 3_600_000).toISOString()

    h.state.activeSelfiePaths = ['A/2026-12-10/kept.jpg']
    h.state.activeNotePaths = ['notes/A/kept-note.webp']
    h.state.activeVoicePaths = ['A/kept-voice.webm']
    h.state.activeLetterPaths = ['letters/A/kept-letter.webp']
    h.state.activeTimelinePaths = ['timeline/A/kept-trip.webp']
    h.state.activeCorkboardPaths = ['corkboard/A/kept-pin.webp']
    h.state.activeBucketPaths = ['bucket/A/kept-place.webp']
    h.state.activeAdventurePaths = ['adventures/A/kept-adv.webp']
    h.state.activeAvatarPaths = ['avatars/A/kept-av.webp']
    h.state.bucketTree = {
      selfies: {
        '': [{ id: null, name: 'A' }],
        A: [{ id: null, name: '2026-12-10' }],
        'A/2026-12-10': [
          { id: 'f1', name: 'kept.jpg', created_at: oldIso },
          { id: 'f2', name: 'orphan-old.jpg', created_at: oldIso },
          { id: 'f3', name: 'orphan-fresh.jpg', created_at: freshIso },
        ],
      },
      memories: {
        notes: [{ id: null, name: 'A' }],
        'notes/A': [
          { id: 'n1', name: 'kept-note.webp', created_at: oldIso },
          { id: 'n2', name: 'purged-note.webp', created_at: oldIso },
          { id: 'n3', name: 'fresh-upload.webp', created_at: freshIso },
        ],
        letters: [{ id: null, name: 'A' }],
        'letters/A': [
          { id: 'l1', name: 'kept-letter.webp', created_at: oldIso },
          { id: 'l2', name: 'orphan-letter.webp', created_at: oldIso },
        ],
        timeline: [{ id: null, name: 'A' }],
        'timeline/A': [
          { id: 't1', name: 'kept-trip.webp', created_at: oldIso },
          { id: 't2', name: 'orphan-trip.webp', created_at: oldIso },
          { id: 't3', name: 'fresh-trip.webp', created_at: freshIso },
        ],
        corkboard: [{ id: null, name: 'A' }],
        'corkboard/A': [
          { id: 'c1', name: 'kept-pin.webp', created_at: oldIso },
          { id: 'c2', name: 'orphan-pin.webp', created_at: oldIso },
          { id: 'c3', name: 'fresh-pin.webp', created_at: freshIso },
        ],
        bucket: [{ id: null, name: 'A' }],
        'bucket/A': [
          { id: 'b1', name: 'kept-place.webp', created_at: oldIso },
          { id: 'b2', name: 'orphan-place.webp', created_at: oldIso },
          { id: 'b3', name: 'fresh-place.webp', created_at: freshIso },
        ],
        adventures: [{ id: null, name: 'A' }],
        'adventures/A': [
          { id: 'a1', name: 'kept-adv.webp', created_at: oldIso },
          { id: 'a2', name: 'orphan-adv.webp', created_at: oldIso },
          { id: 'a3', name: 'fresh-adv.webp', created_at: freshIso },
        ],
        avatars: [{ id: null, name: 'A' }],
        'avatars/A': [
          { id: 'av1', name: 'kept-av.webp', created_at: oldIso },
          { id: 'av2', name: 'orphan-av.webp', created_at: oldIso },
          { id: 'av3', name: 'fresh-av.webp', created_at: freshIso },
        ],
      },
      voice: {
        '': [{ id: null, name: 'A' }],
        A: [
          { id: 'v1', name: 'kept-voice.webm', created_at: oldIso },
          { id: 'v2', name: 'orphan-voice.webm', created_at: oldIso },
        ],
      },
    }

    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({
      deleted: 0,
      orphanedSelfies: 1,
      orphanedNotePhotos: 1,
      orphanedVoiceNotes: 1,
      orphanedCapsulePhotos: 0,
      orphanedLetterPhotos: 1,
      orphanedTimelinePhotos: 1,
      orphanedCorkboardPhotos: 1,
      orphanedBucketPhotos: 1,
      orphanedAdventurePhotos: 1,
      orphanedAvatarPhotos: 1,
      orphanedStripPhotos: 0,
      orphanedSurprisePhotos: 0,
      orphanedDoodlePhotos: 0,
    })
    expect(h.state.removed).toEqual([
      { bucket: 'selfies', paths: ['A/2026-12-10/orphan-old.jpg'] },
      { bucket: 'memories', paths: ['notes/A/purged-note.webp'] },
      { bucket: 'voice', paths: ['A/orphan-voice.webm'] },
      { bucket: 'memories', paths: ['letters/A/orphan-letter.webp'] },
      { bucket: 'memories', paths: ['timeline/A/orphan-trip.webp'] },
      { bucket: 'memories', paths: ['corkboard/A/orphan-pin.webp'] },
      { bucket: 'memories', paths: ['bucket/A/orphan-place.webp'] },
      { bucket: 'memories', paths: ['adventures/A/orphan-adv.webp'] },
      { bucket: 'memories', paths: ['avatars/A/orphan-av.webp'] },
    ])
  })
})

describe('send-push', () => {
  const send = (body: unknown, token = 'jwt') => pushHandler(req({ token, body: JSON.stringify(body) }))
  const samplePayload = { type: 'feelings', title: 'Sunny sent you a hug', body: 'Open Reach Out', url: '/reach-out/send-a-feeling' }

  it('answers CORS preflight and refuses unauthenticated or stranger callers', async () => {
    expect((await pushHandler(req({ method: 'OPTIONS' }))).status).toBe(200)
    h.state.user = null
    expect((await send(samplePayload, '')).status).toBe(401)
    h.state.user = { id: 'STRANGER' }
    expect((await send(samplePayload)).status).toBe(403)
  })

  it('validates payload, rejects silent dismiss and stray mood type, and skips when disabled or quiet', async () => {
    expect((await send({ type: 'invalid', title: 'hi', body: 'ok' })).status).toBe(400)
    expect((await send({ type: 'mood', title: 'hi', body: 'ok' })).status).toBe(400)
    expect((await send({ action: 'dismiss', tag: 'note-123' })).status).toBe(400)

    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: { enabled: true, feelings: false } },
    ]
    expect(await (await send(samplePayload)).json()).toEqual({ ok: true, skipped: 'disabled' })

    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      {
        id: 'B',
        timezone: 'UTC',
        notification_prefs: { enabled: true, feelings: true, quietHours: { enabled: true, start: '00:00', end: '23:59' } },
      },
    ]
    const nowMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes()
    if (nowMin < 23 * 60 + 59) {
      expect(await (await send(samplePayload)).json()).toEqual({ ok: true, skipped: 'quiet_hours', queued: true })
      expect(h.state.quietQueueRows).toHaveLength(1)
      expect(h.state.quietQueueRows[0]).toMatchObject({ recipient_id: 'B', notif_type: 'feelings', flushed_at: null })
    }

    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: { enabled: true, feelings: true } },
    ]
    expect(await (await send(samplePayload)).json()).toEqual({ ok: true, skipped: 'unconfigured' })
  })

  it('respects pushEnabled master toggle, legacy group fallbacks, and per-item push defaults', async () => {
    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: { enabled: true, pushEnabled: false } },
    ]
    expect(await (await send(samplePayload)).json()).toEqual({ ok: true, skipped: 'disabled' })

    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: {} },
    ]
    expect(await (await send({ type: 'pet', title: 'Biscuit', body: 'Snack time' })).json()).toEqual({
      ok: true,
      skipped: 'disabled',
    })
    expect(await (await send({ type: 'notes', title: 'Sweet note', body: 'Added a note' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })
    expect(await (await send({ type: 'moodOrb', title: 'Mood orb', body: 'Feeling sunny' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })
    expect(await (await send({ type: 'capsules', title: 'Capsule', body: 'Unlocked!' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })
    expect(await (await send({ type: 'timeline', title: 'Timeline', body: 'Added!' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })
    expect(await (await send({ type: 'corkboard', title: 'Corkboard', body: 'Pinned!' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })
    expect(await (await send({ type: 'onThisDay', title: 'On This Day', body: 'Look back!' })).json()).toEqual({
      ok: true,
      skipped: 'unconfigured',
    })

    // Legacy group fallback: mood: false disables moodOrb
    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: { mood: false } },
    ]
    expect(await (await send({ type: 'moodOrb', title: 'Mood orb', body: 'Feeling sunny' })).json()).toEqual({
      ok: true,
      skipped: 'disabled',
    })
  })

  it('sends encrypted push to allow-listed hosts, blocks disallowed hosts, and prunes 410 rows from push_subscriptions', async () => {
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv

    h.state.profileRows = [
      { id: 'A', timezone: 'UTC', notification_prefs: {} },
      { id: 'B', timezone: 'UTC', notification_prefs: { enabled: true, feelings: true } },
    ]
    h.state.pushSubs = [
      { id: 'sub-good', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/good', p256dh, auth_key },
      { id: 'sub-gone', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/gone', p256dh, auth_key },
      { id: 'sub-evil', user_id: 'B', endpoint: 'https://evil.example/ssrf', p256dh, auth_key },
      { id: 'sub-self', user_id: 'A', endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/self', p256dh, auth_key },
    ]

    const fetchedUrls: string[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      fetchedUrls.push(url)
      if (url.endsWith('/gone')) return new Response('Gone', { status: 410 })
      return new Response('Created', { status: 201 })
    })

    try {
      const res = await send(samplePayload)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, sent: 1, pruned: 1 })
      expect(fetchedUrls.some((u) => u.includes('evil.example'))).toBe(false)
      expect(h.state.deletedSubIds).toEqual(['sub-gone'])

      // selfTest targets caller's own subscriptions even if enabled: false
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: { enabled: false } },
        { id: 'B', timezone: 'UTC', notification_prefs: {} },
      ]
      const selfRes = await send({ selfTest: true })
      expect(selfRes.status).toBe(200)
      expect(await selfRes.json()).toEqual({ ok: true, sent: 1, pruned: 0 })

      // keepDeletedSkip requires a specific item tag (so it can only override that single notification)
      expect((await send({ type: 'promises', title: 'Our Little Home', body: 'A little promise was taken back.', keepDeletedSkip: true })).status).toBe(400)

      // Skips "taken back" override when receiver has keepDeletedNotifications: true
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        { id: 'B', timezone: 'UTC', notification_prefs: { keepDeletedNotifications: true } },
      ]
      const keepRes = await send({
        type: 'promises',
        tag: 'promise-p-1',
        title: 'Our Little Home',
        body: 'A little promise was taken back.',
        renotify: false,
        keepDeletedSkip: true,
      })
      expect(keepRes.status).toBe(200)
      expect(await keepRes.json()).toEqual({ ok: true, skipped: 'keep_deleted' })

      // Sends visible "taken back" override for that specific tag when keepDeletedNotifications is false
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        { id: 'B', timezone: 'UTC', notification_prefs: { keepDeletedNotifications: false } },
      ]
      const takenBackRes = await send({
        type: 'promises',
        tag: 'promise-p-1',
        title: 'Our Little Home',
        body: 'A little promise was taken back.',
        renotify: false,
        keepDeletedSkip: true,
      })
      expect(takenBackRes.status).toBe(200)
      expect(await takenBackRes.json()).toEqual({ ok: true, sent: 1, pruned: 1 })

      // Accepts Phase 6 dismiss/replace tags (capsule-, timeline-, corkboard-)
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        {
          id: 'B',
          timezone: 'UTC',
          notification_prefs: {
            keepDeletedNotifications: false,
            items: { capsules: true, timeline: true, corkboard: true },
            push: { capsules: true, timeline: true, corkboard: true },
          },
        },
      ]
      for (const [type, tag] of [
        ['capsules', 'capsule-c-1'],
        ['timeline', 'timeline-t-1'],
        ['corkboard', 'corkboard-cb-1'],
      ] as const) {
        const phase6Res = await send({
          type,
          tag,
          title: 'Our Little Home',
          body: 'An item was removed.',
          renotify: false,
          keepDeletedSkip: true,
        })
        expect(phase6Res.status).toBe(200)
      }

      // Accepts Phase 7 TAG_RE prefixes: quiz, goalsGarden, bucketList, wishlist default ON;
      // thisOrThat and adventureWheel stay opt-in (disabled) by default.
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        { id: 'B', timezone: 'UTC', notification_prefs: {} },
      ]
      for (const [type, tag, expectDefaultSent] of [
        ['quiz', 'quiz-q-1', true],
        ['thisOrThat', 'tot-t-1', false],
        ['goalsGarden', 'goal-g-1', true],
        ['bucketList', 'bucket-b-1', true],
        ['adventureWheel', 'adventure-a-1', false],
        ['wishlist', 'wishlist-w-1', true],
      ] as const) {
        const p7DefaultRes = await send({
          type,
          tag,
          title: 'Our Little Home',
          body: 'Phase 7 update.',
        })
        expect(p7DefaultRes.status).toBe(200)
        if (expectDefaultSent) {
          expect(await p7DefaultRes.json()).toMatchObject({ ok: true, sent: 1 })
        } else {
          expect(await p7DefaultRes.json()).toEqual({ ok: true, skipped: 'disabled' })
        }
      }
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        {
          id: 'B',
          timezone: 'UTC',
          notification_prefs: {
            keepDeletedNotifications: false,
            items: { quiz: true, thisOrThat: true, goalsGarden: true, bucketList: true, adventureWheel: true, wishlist: true },
            push: { quiz: true, thisOrThat: true, goalsGarden: true, bucketList: true, adventureWheel: true, wishlist: true },
          },
        },
      ]
      for (const [type, tag] of [
        ['quiz', 'quiz-q-1'],
        ['thisOrThat', 'tot-t-1'],
        ['goalsGarden', 'goal-g-1'],
        ['bucketList', 'bucket-b-1'],
        ['adventureWheel', 'adventure-a-1'],
        ['wishlist', 'wishlist-w-1'],
      ] as const) {
        const p7Res = await send({
          type,
          tag,
          title: 'Our Little Home',
          body: 'Phase 7 update.',
          renotify: false,
          keepDeletedSkip: true,
        })
        expect(p7Res.status).toBe(200)
        expect(await p7Res.json()).toMatchObject({ ok: true, sent: 1 })
      }
      const removedTypeRes = await send({
        type: 'puzzles',
        tag: 'puzzle-p-1',
        title: 'Our Little Home',
        body: 'Should be rejected.',
      })
      expect(removedTypeRes.status).toBe(400)

      // Accepts Phase 8 TAG_RE prefixes (surprise-, badge-, unlock-) with default push OFF (S11)
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        { id: 'B', timezone: 'UTC', notification_prefs: {} },
      ]
      for (const [type, tag] of [
        ['surpriseBox', 'surprise-s-1'],
        ['badges', 'badge-b-1'],
        ['unlockables', 'unlock-u-1'],
      ] as const) {
        const p8DefaultRes = await send({
          type,
          tag,
          title: 'Our Little Home',
          body: 'Phase 8 update.',
        })
        expect(p8DefaultRes.status).toBe(200)
        expect(await p8DefaultRes.json()).toEqual({ ok: true, skipped: 'disabled' })
      }
      h.state.profileRows = [
        { id: 'A', timezone: 'UTC', notification_prefs: {} },
        {
          id: 'B',
          timezone: 'UTC',
          notification_prefs: {
            keepDeletedNotifications: false,
            items: { surpriseBox: true, badges: true, unlockables: true },
            push: { surpriseBox: true, badges: true, unlockables: true },
          },
        },
      ]
      for (const [type, tag] of [
        ['surpriseBox', 'surprise-s-1'],
        ['badges', 'badge-b-1'],
        ['unlockables', 'unlock-u-1'],
      ] as const) {
        const p8Res = await send({
          type,
          tag,
          title: 'Our Little Home',
          body: 'Phase 8 update.',
          renotify: false,
          keepDeletedSkip: true,
        })
        expect(p8Res.status).toBe(200)
        expect(await p8Res.json()).toMatchObject({ ok: true, sent: 1 })
      }
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe('notify-due', () => {
  it('refuses wrong or missing secret', async () => {
    expect((await notifyDueHandler(req({ secret: 'wrong' }))).status).toBe(401)
    expect((await notifyDueHandler(req())).status).toBe(401)
  })

  it('sends spoiler-free push for due letters & capsules, stamps notified_at, and defers during quiet hours', async () => {
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv
    h.state.profileRows = [
      { id: 'A', role: 'a', display_name: 'Sunny', nickname: null, timezone: 'UTC', notification_prefs: {} },
      { id: 'B', role: 'b', display_name: 'Moonie', nickname: null, timezone: 'UTC', notification_prefs: { items: { capsules: true }, push: { capsules: true } } },
    ]
    h.state.pushSubs = [
      { id: 'sub-b', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/b', p256dh, auth_key },
    ]
    h.state.dueLetters = [
      { id: 'l-1', from_id: 'A', to_id: 'B', deliver_at: '2026-12-10T09:00:00Z' },
    ]
    h.state.dueCapsules = [
      { id: 'c-1', author_id: 'A', to: 'b', unlock_at: '2026-12-10T09:00:00Z' },
    ]

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Created', { status: 201 }))
    try {
      const res = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        ok: true,
        lettersNotified: 1,
        capsulesNotified: 1,
        onThisDayNotified: 0,
        quietSummariesSent: 0,
        eveningNudgesSent: 0,
        selfiesReminded: 0,
        promisesReminded: 0,
        specialDatesReminded: 0,
        datePlansReminded: 0,
        deferredQuiet: 0,
        pruned: 0,
      })
      expect(h.state.letterUpdates).toHaveLength(1)
      expect(h.state.letterUpdates[0].id).toBe('l-1')
      expect(h.state.capsuleUpdates).toHaveLength(1)
      expect(h.state.capsuleUpdates[0].id).toBe('c-1')

      // Quiet hours defers without stamping notified_at
      h.state.letterUpdates = []
      h.state.capsuleUpdates = []
      h.state.dueCapsules = []
      h.state.profileRows = [
        { id: 'A', role: 'a', display_name: 'Sunny', nickname: null, timezone: 'UTC', notification_prefs: {} },
        {
          id: 'B',
          role: 'b',
          display_name: 'Moonie',
          nickname: null,
          timezone: 'UTC',
          notification_prefs: { quietHours: { enabled: true, start: '00:00', end: '23:59' } },
        },
      ]
      const nowMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes()
      if (nowMin < 23 * 60 + 59) {
        const qRes = await notifyDueHandler(req({ secret: 'open-sesame' }))
        expect(await qRes.json()).toEqual({
          ok: true,
          lettersNotified: 0,
          capsulesNotified: 0,
          onThisDayNotified: 0,
          quietSummariesSent: 0,
          eveningNudgesSent: 0,
          selfiesReminded: 0,
          promisesReminded: 0,
          specialDatesReminded: 0,
          datePlansReminded: 0,
          deferredQuiet: 1,
          pruned: 0,
        })
        expect(h.state.letterUpdates).toHaveLength(0)
      }
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('sends On This Day push after 9 AM local using only published notes and timeline events (S16)', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'))
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv
    h.state.dueLetters = []
    h.state.dueCapsules = []
    h.state.queriedTables = []
    const oneYearAgo = new Date('2025-12-26T12:00:00Z')
    h.state.otdNotes = [{ created_at: oneYearAgo.toISOString() }]
    h.state.otdTimeline = [{ event_date: '2025-12-26' }]
    h.state.profileRows = [
      {
        id: 'B',
        role: 'b',
        display_name: 'Moonie',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: {
          quietHours: { enabled: false, start: '22:30', end: '07:30' },
          items: { onThisDay: true },
          push: { onThisDay: true },
        },
        on_this_day_notified_day: null,
      },
    ]
    h.state.pushSubs = [
      { id: 'sub-b', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/b', p256dh, auth_key },
    ]

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Created', { status: 201 }))
    try {
      const res = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        ok: true,
        lettersNotified: 0,
        capsulesNotified: 0,
        onThisDayNotified: 1,
        quietSummariesSent: 0,
        eveningNudgesSent: 0,
        selfiesReminded: 0,
        promisesReminded: 0,
        specialDatesReminded: 0,
        datePlansReminded: 0,
        deferredQuiet: 0,
        pruned: 0,
      })
      expect(h.state.queriedTables).toContain('notes')
      expect(h.state.queriedTables).toContain('timeline_events')
      expect(h.state.queriedTables).not.toContain('selfies')
      expect(h.state.queriedTables).not.toContain('question_answers')

      // S16: Before 9:00 AM local -> skipped
      fetchSpy.mockClear()
      vi.setSystemTime(new Date('2026-12-26T06:00:00Z'))
      const earlyRes = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect((await earlyRes.json()).onThisDayNotified).toBe(0)
      expect(fetchSpy).not.toHaveBeenCalled()

      // S1: When on_this_day_count RPC is deployed, notify-due uses it with zero fallback table queries
      h.state.queriedTables = []
      h.state.rpcCalls = []
      h.state.otdRpcCount = 2
      vi.setSystemTime(new Date('2026-12-26T11:00:00Z'))
      const rpcRes = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect((await rpcRes.json()).onThisDayNotified).toBe(1)
      expect(h.state.rpcCalls).toContain('on_this_day_count')
      expect(h.state.queriedTables).not.toContain('notes')
      expect(h.state.queriedTables).not.toContain('timeline_events')
    } finally {
      fetchSpy.mockRestore()
      vi.useRealTimers()
    }
  })

  it('C3: does not re-push awake recipient every 5m when the other person is in quiet hours', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T12:00:00Z'))
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv
    h.state.dueLetters = []
    h.state.profileRows = [
      {
        id: 'A',
        role: 'a',
        display_name: 'Sunny',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: { quietHours: { enabled: true, start: '00:00', end: '23:59' } },
      },
      {
        id: 'B',
        role: 'b',
        display_name: 'Moonie',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: { quietHours: { enabled: false } },
      },
    ]
    h.state.pushSubs = [
      { id: 'sub-a', user_id: 'A', endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh, auth_key },
      { id: 'sub-b', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/b', p256dh, auth_key },
    ]
    h.state.dueCapsules = [
      { id: 'c-both', author_id: 'A', to: 'both', unlock_at: '2026-12-26T11:55:00Z', notified_a_at: null, notified_b_at: null },
    ]

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Created', { status: 201 }))
    try {
      // Run 1: B is awake -> pushed once & stamped notified_b_at; A stays deferred
      const r1 = await (await notifyDueHandler(req({ secret: 'open-sesame' }))).json()
      expect(r1.deferredQuiet).toBe(1)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(h.state.capsuleUpdates[0].patch).toHaveProperty('notified_b_at')
      expect(h.state.capsuleUpdates[0].patch).not.toHaveProperty('notified_at')

      // Run 2 (5 minutes later): B already has notified_b_at -> ZERO repeat pushes to B
      fetchSpy.mockClear()
      h.state.dueCapsules[0] = {
        ...h.state.dueCapsules[0],
        notified_b_at: h.state.capsuleUpdates[0].patch.notified_b_at as string,
      } as never
      const r2 = await (await notifyDueHandler(req({ secret: 'open-sesame' }))).json()
      expect(r2.deferredQuiet).toBe(1)
      expect(fetchSpy).toHaveBeenCalledTimes(0)
    } finally {
      fetchSpy.mockRestore()
      vi.useRealTimers()
    }
  })

  it('keeps shared webpush helpers in parity across _shared/webpush.ts, send-push, and notify-due', async () => {
    const fs = await import('node:fs')
    const shared = fs.readFileSync('supabase/functions/_shared/webpush.ts', 'utf8')
    const sendPush = fs.readFileSync('supabase/functions/send-push/index.ts', 'utf8')
    const notifyDue = fs.readFileSync('supabase/functions/notify-due/index.ts', 'utf8')

    const hostReMatch = (src: string) => src.match(/ALLOWED_PUSH_HOST_RE\s*=\s*(\/[^\n]+\/i)/)?.[1]
    expect(hostReMatch(sendPush)).toBe(hostReMatch(shared))
    expect(hostReMatch(notifyDue)).toBe(hostReMatch(shared))

    for (const key of ['capsules: true', 'timeline: true', 'corkboard: true', 'onThisDay: true']) {
      expect(shared).toContain(key)
      expect(sendPush).toContain(key)
    }
    for (const key of [
      'quiz: true',
      'thisOrThat: true',
      'playlist: true',
      'bucketList: true',
      'adventureWheel: true',
      'goalsGarden: true',
      'wishlist: true',
      'unlockables: true',
      'surpriseBox: true',
      'badges: true',
    ]) {
      expect(shared).toContain(key)
      expect(sendPush).toContain(key)
    }
    const tagReMatch = (src: string) => src.match(/TAG_RE\s*=\s*\n?\s*(\/[^\n]+\/)/)?.[1]
    expect(tagReMatch(sendPush)).toBe(tagReMatch(shared))
    expect(tagReMatch(shared)).toContain('surprise|badge|unlock')
    const parseMap = (src: string, name: string): Record<string, boolean> => {
      const m = src.match(new RegExp(`${name}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\}`))
      expect(m, `${name} not found`).toBeTruthy()
      const entries = Array.from(m![1].matchAll(/([a-zA-Z0-9_]+)\s*:\s*(true|false)/g))
      return Object.fromEntries(entries.map((e) => [e[1], e[2] === 'true']))
    }
    const sharedItems = parseMap(shared, 'DEFAULT_ITEM_BY_TYPE')
    const sendPushItems = parseMap(sendPush, 'DEFAULT_ITEM_BY_TYPE')
    const sharedPush = parseMap(shared, 'DEFAULT_PUSH_BY_TYPE')
    const sendPushPush = parseMap(sendPush, 'DEFAULT_PUSH_BY_TYPE')
    expect(Object.keys(sharedItems)).toHaveLength(31)
    expect(sendPushItems).toEqual(sharedItems)
    expect(sendPushPush).toEqual(sharedPush)

    expect(shared).toContain('export function isQuietNow')
    expect(sharedPush.unlockables).toBe(false)
    expect(sharedPush.surpriseBox).toBe(false)
    expect(sharedPush.badges).toBe(false)
    expect(sendPush).toContain('function isQuietNow')
    expect(notifyDue).toContain('function isQuietNow')
    expect(shared).toContain('export function isAllowedPushEndpoint')
    expect(sendPush).toContain('function isAllowedPushEndpoint')
    expect(notifyDue).toContain('function isAllowedPushEndpoint')

    expect(notifyDue).toContain('capsules: true')
    expect(notifyDue).toContain('onThisDay: true')
    expect(notifyDue).toContain('letters: true')
  })

  it('notify-due flushes quiet_push_queue once into a single gentle morning summary without double-sending', async () => {
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv
    h.state.dueLetters = []
    h.state.dueCapsules = []
    h.state.profileRows = [
      { id: 'A', role: 'a', display_name: 'One', nickname: null, timezone: 'UTC', notification_prefs: {} },
      {
        id: 'B',
        role: 'b',
        display_name: 'Two',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: { quietHours: { enabled: false, start: '22:30', end: '07:30' } },
      },
    ]
    h.state.pushSubs = [
      {
        id: 'sub-q',
        user_id: 'B',
        endpoint: 'https://fcm.googleapis.com/fcm/send/q1',
        p256dh,
        auth_key,
      },
    ]
    h.state.quietQueueRows = [
      { id: 'q1', recipient_id: 'B', notif_type: 'feelings', flushed_at: null },
      { id: 'q2', recipient_id: 'B', notif_type: 'feelings', flushed_at: null },
      { id: 'q3', recipient_id: 'B', notif_type: 'notes', flushed_at: null },
    ]
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 201 }))
    try {
      const res1 = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(res1.status).toBe(200)
      expect(await res1.json()).toMatchObject({ ok: true, quietSummariesSent: 1 })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(h.state.quietQueueRows.every((r) => r.flushed_at !== null)).toBe(true)

      // Second run must NOT double-send
      const res2 = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(res2.status).toBe(200)
      expect(await res2.json()).toMatchObject({ ok: true, quietSummariesSent: 0 })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('notify-due sends optional evening nudge once after configured time and respects opt-out/quiet hours', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-30T20:45:00Z'))
    const { vapidEnv, p256dh, auth_key } = await generateVapidAndUaKeys()
    h.state.envExtra = vapidEnv
    h.state.dueLetters = []
    h.state.dueCapsules = []
    h.state.quietQueueRows = []
    h.state.profileRows = [
      {
        id: 'A',
        role: 'a',
        display_name: 'Sunny',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: { eveningNudge: { enabled: false, time: '20:30' } },
        evening_nudge_notified_day: null,
      },
      {
        id: 'B',
        role: 'b',
        display_name: 'Moonie',
        nickname: null,
        timezone: 'UTC',
        notification_prefs: {
          quietHours: { enabled: false, start: '22:30', end: '07:30' },
          eveningNudge: { enabled: true, time: '20:30' },
        },
        evening_nudge_notified_day: null,
      },
    ]
    h.state.pushSubs = [
      { id: 'sub-a', user_id: 'A', endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh, auth_key },
      { id: 'sub-b', user_id: 'B', endpoint: 'https://fcm.googleapis.com/fcm/send/b', p256dh, auth_key },
    ]
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 201 }))
    try {
      const res = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ ok: true, eveningNudgesSent: 1 })
      expect(fetchSpy).toHaveBeenCalledTimes(1)

      // Before configured evening time -> 0 sent
      fetchSpy.mockClear()
      vi.setSystemTime(new Date('2026-12-30T19:00:00Z'))
      const earlyRes = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(await earlyRes.json()).toMatchObject({ ok: true, eveningNudgesSent: 0 })
      expect(fetchSpy).not.toHaveBeenCalled()

      // Inside quiet hours -> 0 sent
      vi.setSystemTime(new Date('2026-12-30T23:00:00Z'))
      h.state.profileRows[1].notification_prefs = {
        quietHours: { enabled: true, start: '22:30', end: '07:30' },
        eveningNudge: { enabled: true, time: '20:30' },
      }
      const quietRes = await notifyDueHandler(req({ secret: 'open-sesame' }))
      expect(await quietRes.json()).toMatchObject({ ok: true, eveningNudgesSent: 0 })
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
      vi.useRealTimers()
    }
  })
})
