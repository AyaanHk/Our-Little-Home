// Tests the REAL code of both edge functions, with a pretend database and a pretend Deno.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (req: Request) => Promise<Response>

const h = vi.hoisted(() => {
  const state = {
    user: { id: 'A' } as { id: string } | null,
    profileIds: ['A', 'B'],
    updatedPasswordFor: [] as Array<[string, string]>,
    expiredRows: [] as Array<{ id: string; storage_path: string; status: string }>,
    removeError: null as { message: string } | null,
    removed: [] as string[][],
    updates: [] as Array<{ patch: Record<string, unknown>; ids: string[] }>,
    dbTouched: 0,
  }
  const builder = (table: string) => {
    let patch: Record<string, unknown> | null = null
    const b: Record<string, unknown> = {}
    const chain = () => b
    b.select = chain; b.not = chain; b.lte = chain; b.limit = chain
    b.update = (p: Record<string, unknown>) => { patch = p; return b }
    b.in = (_c: string, ids: string[]) => { state.updates.push({ patch: patch!, ids }); return Promise.resolve({ error: null }) }
    b.then = (resolve: (v: unknown) => void) => {
      state.dbTouched++
      resolve(table === 'profiles' ? { data: state.profileIds.map((id) => ({ id })), error: null } : { data: state.expiredRows, error: null })
    }
    return b
  }
  const client = {
    auth: {
      getUser: async () => (state.user ? { data: { user: state.user }, error: null } : { data: { user: null }, error: { message: 'bad token' } }),
      admin: { updateUserById: async (id: string, a: { password: string }) => { state.updatedPasswordFor.push([id, a.password]); return { error: null } } },
    },
    from: (t: string) => builder(t),
    storage: { from: () => ({ remove: async (paths: string[]) => { state.removed.push(paths); return { error: state.removeError } } }) },
  }
  return { state, client }
})

vi.mock('@supabase/supabase-js', () => ({ createClient: () => h.client }))

let resetHandler: Handler
let cleanupHandler: Handler
const req = (init: RequestInit & { token?: string; secret?: string } = {}) =>
  new Request('http://fn', {
    method: init.method ?? 'POST',
    headers: { ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.secret ? { 'x-cleanup-secret': init.secret } : {}) },
    body: init.body,
  })

async function load(path: string): Promise<Handler> {
  let captured: Handler | undefined
  ;(globalThis as Record<string, unknown>).Deno = {
    serve: (fn: Handler) => { captured = fn },
    env: { get: (k: string) => ({ SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k', CLEANUP_SECRET: 'open-sesame' } as Record<string, string>)[k] },
  }
  await import(path)
  return captured!
}

beforeEach(async () => {
  Object.assign(h.state, { user: { id: 'A' }, profileIds: ['A', 'B'], updatedPasswordFor: [], expiredRows: [], removeError: null, removed: [], updates: [], dbTouched: 0 })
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
  it('sets the OTHER person\'s password, never the caller\'s', async () => {
    const res = await ask('temporary-pass')
    expect(res.status).toBe(200)
    expect(h.state.updatedPasswordFor).toEqual([['B', 'temporary-pass']])
  })
  it('works the other way round too', async () => {
    h.state.user = { id: 'B' }
    await ask('temporary-pass')
    expect(h.state.updatedPasswordFor).toEqual([['A', 'temporary-pass']])
  })
  it('refuses when not signed in', async () => {
    h.state.user = null
    expect((await ask('temporary-pass', '')).status).toBe(401)
    expect(h.state.updatedPasswordFor).toEqual([])
  })
  it('refuses strangers (signed in, but not one of the two)', async () => {
    h.state.user = { id: 'STRANGER' }
    expect((await ask('temporary-pass')).status).toBe(403)
    expect(h.state.updatedPasswordFor).toEqual([])
  })
  it('refuses short, long and missing passwords', async () => {
    expect((await ask('short')).status).toBe(400)
    expect((await ask('x'.repeat(73))).status).toBe(400)
    expect((await ask(undefined)).status).toBe(400)
    expect(h.state.updatedPasswordFor).toEqual([])
  })
})

describe('cleanup-selfies', () => {
  it('refuses a wrong or missing secret without touching the database', async () => {
    expect((await cleanupHandler(req({ secret: 'nope' }))).status).toBe(401)
    expect((await cleanupHandler(req())).status).toBe(401)
    expect(h.state.dbTouched).toBe(0)
  })
  it('does nothing when no photo has expired', async () => {
    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({ deleted: 0 })
    expect(h.state.removed).toEqual([])
  })
  it('deletes expired files, clears the paths, and turns unconfirmed ones into "retry"', async () => {
    h.state.expiredRows = [
      { id: '1', storage_path: 'A/d/a.jpg', status: 'pending' },
      { id: '2', storage_path: 'B/d/b.jpg', status: 'confirmed' },
    ]
    const res = await cleanupHandler(req({ secret: 'open-sesame' }))
    expect(await res.json()).toEqual({ deleted: 2 })
    expect(h.state.removed).toEqual([['A/d/a.jpg', 'B/d/b.jpg']])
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
})
