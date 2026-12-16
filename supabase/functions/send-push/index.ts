// Optional Web Push sender for Our Little Home (Phase 5).
// JWT-verified: only one of the two members can call it, and it ONLY ever notifies the OTHER member.
// Respects the receiver's notification_prefs (per-type toggles + quiet hours in their timezone).
// Works with zero external dependencies beyond @supabase/supabase-js (pure Web Crypto VAPID + RFC 8291).
// If VAPID keys are not configured yet, returns { ok: true, skipped: 'unconfigured' } gracefully.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const DEFAULT_ITEM_BY_TYPE: Record<string, boolean> = {
  feelings: true,
  promises: true,
  letters: true,
  voiceNotes: true,
  selfies: true,
  streaks: true,
  notes: true,
  gratitude: true,
  questions: true,
  reviews: true,
  moodOrb: true,
  weather: true,
  battery: true,
  carePackages: true,
  mood: true,
  pet: true,
  room: true,
  capsules: false,
  timeline: false,
  corkboard: false,
  onThisDay: false,
  quiz: false,
  puzzles: false,
  thisOrThat: false,
  trivia: false,
  bucketList: false,
  adventureWheel: false,
  goalsGarden: false,
  wishlist: false,
  unlockables: false,
  surpriseBox: false,
  badges: false,
}
const DEFAULT_PUSH_BY_TYPE: Record<string, boolean> = {
  feelings: true,
  promises: true,
  letters: true,
  voiceNotes: true,
  selfies: true,
  streaks: true,
  notes: true,
  gratitude: true,
  questions: true,
  reviews: true,
  moodOrb: true,
  weather: true,
  battery: true,
  carePackages: true,
  mood: true,
  pet: false,
  room: false,
  capsules: false,
  timeline: false,
  corkboard: false,
  onThisDay: false,
  quiz: false,
  puzzles: false,
  thisOrThat: false,
  trivia: false,
  bucketList: false,
  adventureWheel: false,
  goalsGarden: false,
  wishlist: false,
  unlockables: false,
  surpriseBox: false,
  badges: false,
}
const ALLOWED_TYPES = new Set(Object.keys(DEFAULT_ITEM_BY_TYPE))
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const TAG_RE = /^(note|promise|voice)-[a-zA-Z0-9-]{1,64}$/

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const te = new TextEncoder()

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buf).set(bytes)
  return buf
}

function b64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function b64UrlDecode(str: string): Uint8Array {
  const pad = '='.repeat((4 - (str.length % 4)) % 4)
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, toArrayBuffer(data))
  return new Uint8Array(sig)
}

async function signVapidJwt(
  endpoint: string,
  vapidPublicB64: string,
  vapidPrivateB64: string,
  subject: string,
): Promise<string> {
  const pubRaw = b64UrlDecode(vapidPublicB64)
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('Invalid VAPID public key')
  }
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: b64UrlEncode(pubRaw.slice(1, 33)),
    y: b64UrlEncode(pubRaw.slice(33, 65)),
    d: vapidPrivateB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''),
  }
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const aud = new URL(endpoint).origin
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600
  const headerB64 = b64UrlEncode(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const payloadB64 = b64UrlEncode(te.encode(JSON.stringify({ aud, exp, sub: subject })))
  const unsigned = `${headerB64}.${payloadB64}`
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, toArrayBuffer(te.encode(unsigned))),
  )
  return `${unsigned}.${b64UrlEncode(sig)}`
}

async function encryptWebPushPayload(
  plaintext: Uint8Array,
  uaPublicB64: string,
  authB64: string,
): Promise<Uint8Array> {
  const uaPublicBytes = b64UrlDecode(uaPublicB64)
  const authBytes = b64UrlDecode(authB64)

  const uaKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(uaPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const asKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey))
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeyPair.privateKey, 256),
  )

  const salt = crypto.getRandomValues(new Uint8Array(16))
  const prkKey = await hmacSha256(authBytes, ecdhSecret)
  const keyInfo = concatBytes(te.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes, new Uint8Array([1]))
  const ikm = await hmacSha256(prkKey, keyInfo)
  const prk = await hmacSha256(salt, ikm)

  const cek = (await hmacSha256(prk, concatBytes(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmacSha256(prk, concatBytes(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)

  const aesKey = await crypto.subtle.importKey('raw', toArrayBuffer(cek), { name: 'AES-GCM' }, false, ['encrypt'])
  const record = concatBytes(plaintext, new Uint8Array([2]))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(nonce) }, aesKey, toArrayBuffer(record)),
  )

  const rs = new Uint8Array(4)
  new DataView(rs.buffer).setUint32(0, 4096, false)
  const header = concatBytes(salt, rs, new Uint8Array([asPublicBytes.length]), asPublicBytes)
  return concatBytes(header, ciphertext)
}

function clockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function isQuietNow(prefs: Record<string, unknown>, timeZone: string, now = new Date()): boolean {
  const qh = prefs.quietHours
  if (!qh || typeof qh !== 'object' || Array.isArray(qh)) return false
  const qhObj = qh as Record<string, unknown>
  if (qhObj.enabled !== true) return false
  const startStr = typeof qhObj.start === 'string' && HHMM.test(qhObj.start) ? qhObj.start : '22:30'
  const endStr = typeof qhObj.end === 'string' && HHMM.test(qhObj.end) ? qhObj.end : '07:30'
  const start = clockMinutes(startStr)
  const end = clockMinutes(endStr)
  if (start === end) return false

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  const current = hour * 60 + minute
  return start < end ? current >= start && current < end : current >= start || current < end
}

interface PushSubRecord {
  endpoint: string
  keys?: { p256dh?: string; auth?: string }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Please use POST.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(supabaseUrl, serviceKey)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'Please sign in again.' }, 401)

  const body = await req.json().catch(() => null)
  const isDismiss = body?.action === 'dismiss'
  const selfTest = !isDismiss && body?.selfTest === true
  const rawTag = typeof body?.tag === 'string' ? body.tag.trim() : ''
  const tag = TAG_RE.test(rawTag) ? rawTag : ''
  const type = typeof body?.type === 'string' ? body.type : ''
  const title = selfTest ? 'Our Little Home' : typeof body?.title === 'string' ? body.title.trim() : ''
  const text = selfTest
    ? 'Push notifications are working on this device! 🔔'
    : typeof body?.body === 'string'
      ? body.body.trim()
      : ''
  const rawUrl = selfTest ? '/settings/notifications' : typeof body?.url === 'string' ? body.url.trim() : '/'

  if (isDismiss) {
    if (!tag) return json({ error: 'Invalid dismiss tag.' }, 400)
  } else if (
    !selfTest &&
    (!ALLOWED_TYPES.has(type) || title.length < 1 || title.length > 100 || text.length < 1 || text.length > 200)
  ) {
    return json({ error: 'Invalid notification payload.' }, 400)
  }
  const url = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/'

  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('id, timezone, notification_prefs, push_subscriptions')
  if (profilesError) return json({ error: 'Something went wrong. Please try again.' }, 500)

  const list = (profiles ?? []) as Array<{
    id: string
    timezone?: string | null
    notification_prefs?: Record<string, unknown> | null
    push_subscriptions?: PushSubRecord[] | null
  }>
  const callerId = userData.user.id
  const caller = list.find((p) => p.id === callerId)
  const other = caller ? list.find((p) => p.id !== callerId) : undefined
  const target = selfTest ? caller : other
  if (!caller || !target) return json({ error: 'Only the two people in this corner can do this.' }, 403)

  const prefs =
    target.notification_prefs &&
    typeof target.notification_prefs === 'object' &&
    !Array.isArray(target.notification_prefs)
      ? target.notification_prefs
      : {}

  if (isDismiss) {
    if (prefs.keepDeletedNotifications === true) {
      console.log(`[send-push] skipped=keep_deleted tag=${tag}`)
      return json({ ok: true, skipped: 'keep_deleted' })
    }
  } else if (!selfTest) {
    const itemsMap =
      prefs.items && typeof prefs.items === 'object' && !Array.isArray(prefs.items)
        ? (prefs.items as Record<string, unknown>)
        : {}
    const pushMap =
      prefs.push && typeof prefs.push === 'object' && !Array.isArray(prefs.push)
        ? (prefs.push as Record<string, unknown>)
        : {}
    const itemAllowed =
      typeof itemsMap[type] === 'boolean'
        ? itemsMap[type]
        : typeof prefs[type] === 'boolean'
          ? prefs[type]
          : (DEFAULT_ITEM_BY_TYPE[type] ?? false)
    const pushAllowedForType =
      typeof pushMap[type] === 'boolean' ? pushMap[type] : (DEFAULT_PUSH_BY_TYPE[type] ?? false)

    if (prefs.enabled === false || prefs.pushEnabled === false || !itemAllowed || !pushAllowedForType) {
      console.log(`[send-push] skipped=disabled type=${type}`)
      return json({ ok: true, skipped: 'disabled' })
    }
    if (isQuietNow(prefs, target.timezone || 'UTC')) {
      console.log(`[send-push] skipped=quiet_hours type=${type}`)
      return json({ ok: true, skipped: 'quiet_hours' })
    }
  }

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim()
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim()
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? '').trim()
  if (!vapidPublic || !vapidPrivate || !vapidSubject) {
    console.log('[send-push] skipped=unconfigured')
    return json({ ok: true, skipped: 'unconfigured' })
  }

  const subs = Array.isArray(target.push_subscriptions)
    ? target.push_subscriptions.filter((s) => s && typeof s.endpoint === 'string' && s.endpoint.startsWith('https://'))
    : []
  if (subs.length === 0) {
    console.log(`[send-push] no_subscriptions selfTest=${selfTest} dismiss=${isDismiss} type=${type}`)
    return json({ ok: true, sent: 0, pruned: 0 })
  }

  const payloadObj = isDismiss
    ? { action: 'dismiss', tag }
    : { title, body: text, url, type: selfTest ? 'test' : type, ...(tag ? { tag } : {}) }
  const payloadBytes = te.encode(JSON.stringify(payloadObj))
  const expiredEndpoints = new Set<string>()
  let sent = 0
  let failedStatus: number | undefined
  let failedReason: string | undefined

  for (const sub of subs) {
    try {
      const jwt = await signVapidJwt(sub.endpoint, vapidPublic, vapidPrivate, vapidSubject)
      const headers: Record<string, string> = {
        TTL: isDismiss ? '3600' : '86400',
        Urgency: 'high',
        Authorization: `vapid t=${jwt}, k=${vapidPublic}`,
      }
      let reqBody: ArrayBuffer | undefined
      if (sub.keys?.p256dh && sub.keys?.auth) {
        const encrypted = await encryptWebPushPayload(payloadBytes, sub.keys.p256dh, sub.keys.auth)
        headers['Content-Encoding'] = 'aes128gcm'
        headers['Content-Type'] = 'application/octet-stream'
        reqBody = toArrayBuffer(encrypted)
      }
      const res = await fetch(sub.endpoint, { method: 'POST', headers, body: reqBody })
      if (res.status === 404 || res.status === 410) {
        expiredEndpoints.add(sub.endpoint)
      } else if (res.ok) {
        sent += 1
      } else {
        failedStatus = res.status
        const errText = (await res.text().catch(() => '')).trim().slice(0, 120)
        failedReason = errText || undefined
        console.error(`[send-push] endpoint status=${res.status} reason=${failedReason ?? 'unknown'}`)
      }
    } catch (err) {
      failedStatus = 0
      failedReason = err instanceof Error ? err.message.slice(0, 120) : 'request failed'
      console.error(`[send-push] endpoint error=${failedReason}`)
    }
  }

  if (expiredEndpoints.size > 0) {
    const remaining = subs.filter((s) => !expiredEndpoints.has(s.endpoint))
    await admin.from('profiles').update({ push_subscriptions: remaining }).eq('id', target.id)
  }

  console.log(
    `[send-push] done selfTest=${selfTest} dismiss=${isDismiss} tag=${tag} type=${type} subs=${subs.length} sent=${sent} pruned=${expiredEndpoints.size}`,
  )
  return json({
    ok: true,
    sent,
    pruned: expiredEndpoints.size,
    ...(failedStatus !== undefined ? { failedStatus } : {}),
    ...(failedReason ? { failedReason } : {}),
  })
})
