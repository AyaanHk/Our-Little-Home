// Tests the REAL code of both edge functions, with a pretend database and a pretend Deno.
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
    userEmails: { A: 'a@example.test', B: 'b@example.test' } as Record<string, string>,
    updatedPasswordFor: [] as Array<[string, string]>,
    signedOutCalls: [] as Array<[string, string]>,
    insertedEvents: [] as Array<Record<string, unknown>>,
    recentResetCount: 0,
    rpcCalls: [] as string[],
    expiredRows: [] as Array<{ id: string; storage_path: string; status: string }>,
    activeSelfiePaths: [] as string[],
    activeNotePaths: [] as string[],
    bucketTree: {} as Record<string, Record<string, MockStorageEntry[]>>,
    removeError: null as { message: string } | null,
    removed: [] as Array<{ bucket: string; paths: string[] }>,
    updates: [] as Array<{ patch: Record<string, unknown>; ids: string[] }>,
    dbTouched: 0,
  }
  const builder = (table: string) => {
    let patch: Record<string, unknown> | null = null
    let isRangeQuery = false
    const b: Record<string, unknown> = {}
    const chain = () => b
    b.select = chain
    b.eq = chain
    b.gte = chain
    b.not = chain
    b.lte = chain
    b.limit = chain
    b.range = () => {
      isRangeQuery = true
      return b
    }
    b.insert = (row: Record<string, unknown>) => {
      state.dbTouched++
      if (table === 'events_feed') state.insertedEvents.push(row)
      return Promise.resolve({ error: null })
    }
    b.update = (p: Record<string, unknown>) => {
      patch = p
      return b
    }
    b.in = (_c: string, ids: string[]) => {
      state.updates.push({ patch: patch!, ids })
      return Promise.resolve({ error: null })
    }
    b.then = (resolve: (v: unknown) => void) => {
      state.dbTouched++
      if (table === 'profiles') {
        resolve({ data: state.profileIds.map((id) => ({ id })), error: null })
      } else if (table === 'events_feed') {
        resolve({
          data: Array.from({ length: state.recentResetCount }, (_, i) => ({ id: `r-${i}` })),
          error: null,
        })
      } else if (table === 'selfies' && isRangeQuery) {
        resolve({ data: state.activeSelfiePaths.map((storage_path) => ({ storage_path })), error: null })
      } else if (table === 'notes' && isRangeQuery) {
        resolve({ data: state.activeNotePaths.map((photo_path) => ({ photo_path })), error: null })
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
        ({ SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k', CLEANUP_SECRET: 'open-sesame' } as Record<
          string,
          string
        >)[k],
    },
  }
  await import(path)
  return captured!
}

beforeEach(async () => {
  Object.assign(h.state, {
    user: { id: 'A' },
    profileIds: ['A', 'B'],
    updatedPasswordFor: [],
    signedOutCalls: [],
    insertedEvents: [],
    recentResetCount: 0,
    rpcCalls: [],
    expiredRows: [],
    activeSelfiePaths: [],
    activeNotePaths: [],
    bucketTree: {},
    removeError: null,
    removed: [],
    updates: [],
    dbTouched: 0,
  })
  resetHandler ??= await load('../reset-other-password/index.ts')
  cleanupHandler ??= await load('../cleanup-selfies/index.ts')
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
    expect(await res.json()).toEqual({ deleted: 0, orphanedSelfies: 0, orphanedNotePhotos: 0 })
    expect(h.state.removed).toEqual([])
    expect(h.state.rpcCalls).toContain('purge_deleted_notes')
  })
  it('deletes expired files, clears the paths, and turns unconfirmed ones into "retry"', async () => {
    h.state.expiredRows = [
      { id: '1', storage_path: 'A/d/a.jpg', status: 'pending' },
      { id: '2', storage_path: 'B/d/b.jpg', status: 'confirmed' },
    ]
    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({ deleted: 2, orphanedSelfies: 0, orphanedNotePhotos: 0 })
    expect(h.state.removed).toEqual([{ bucket: 'selfies', paths: ['A/d/a.jpg', 'B/d/b.jpg'] }])
    const pending = h.state.updates.find((u) => u.ids.includes('1'))!
    const confirmed = h.state.updates.find((u) => u.ids.includes('2'))!
    expect(pending.patch).toMatchObject({ storage_path: null, status: 'retry' })
    expect(confirmed.patch).toMatchObject({ storage_path: null })
    expect(confirmed.patch).not.toHaveProperty('status')
  })
  it('leaves the rows alone if the files could not be removed (it retries next hour)', async () => {
    h.state.expiredRows = [{ id: '1', storage_path: 'A/d/a.jpg', status: 'pending' }]
    h.state.removeError = { message: 'boom' }
    expect((await cleanupHandler(req({ secret: 'open-sesame' }))).status).toBe(500)
    expect(h.state.updates).toEqual([])
  })
  it('sweeps orphaned selfie objects >24h and orphaned note photos in memories/notes/ >24h while keeping recent and referenced files', async () => {
    const oldIso = new Date(Date.now() - 30 * 3_600_000).toISOString()
    const freshIso = new Date(Date.now() - 2 * 3_600_000).toISOString()

    h.state.activeSelfiePaths = ['A/2026-12-10/kept.jpg']
    h.state.activeNotePaths = ['notes/A/kept-note.webp']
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
      },
    }

    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({ deleted: 0, orphanedSelfies: 1, orphanedNotePhotos: 1 })
    expect(h.state.removed).toEqual([
      { bucket: 'selfies', paths: ['A/2026-12-10/orphan-old.jpg'] },
      { bucket: 'memories', paths: ['notes/A/purged-note.webp'] },
    ])
  })
})
