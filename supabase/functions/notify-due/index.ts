// Scheduled due-time push notifier for delayed letters and Phase 6 time capsules.
// Self-contained single file for Supabase Dashboard ("Via Editor") or CLI deploy.
// Runs every 5 minutes via pg_cron (see supabase/cron.sql), protected by x-cleanup-secret.
// Respects recipient notification_prefs + timezone quiet hours:
// - If in quiet hours, leaves notified_at NULL so it retries once morning arrives.
// - Otherwise sends a spoiler-free push and stamps notified_at = now().
import { createClient } from 'jsr:@supabase/supabase-js@2'

const DEFAULT_ITEM_BY_TYPE: Record<string, boolean> = {
  letters: true,
  capsules: false,
}

const DEFAULT_PUSH_BY_TYPE: Record<string, boolean> = {
  letters: true,
  capsules: false,
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const ALLOWED_PUSH_HOST_RE =
  /^(fcm\.googleapis\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i

const te = new TextEncoder()

interface StoredPushSubscription {
  id: string
  endpoint: string
  p256dh: string
  auth_key: string
}

interface ProfileRow {
  id: string
  role: 'a' | 'b'
  display_name: string
  nickname: string | null
  timezone: string | null
  notification_prefs: Record<string, unknown> | null
}

interface DueLetter {
  id: string
  from_id: string
  to_id: string
  deliver_at: string
}

interface DueCapsule {
  id: string
  author_id: string
  to: 'a' | 'b' | 'both' | 'self'
  unlock_at: string
}

function isAllowedPushEndpoint(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return false
    if (u.port && u.port !== '443') return false
    return ALLOWED_PUSH_HOST_RE.test(u.hostname)
  } catch {
    return false
  }
}

function isPushAllowedForType(prefs: Record<string, unknown>, type: string): boolean {
  if (prefs.enabled === false || prefs.pushEnabled === false) return false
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
  return Boolean(itemAllowed && pushAllowedForType)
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

async function deliverWebPush(
  subs: StoredPushSubscription[],
  payloadObj: Record<string, unknown>,
  vapid: { publicKey: string; privateKey: string; subject: string },
): Promise<{ sent: number; expiredIds: string[] }> {
  const payloadBytes = te.encode(JSON.stringify(payloadObj))
  const expiredIds: string[] = []
  let sent = 0

  for (const sub of subs) {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      expiredIds.push(sub.id)
      continue
    }
    try {
      const jwt = await signVapidJwt(sub.endpoint, vapid.publicKey, vapid.privateKey, vapid.subject)
      const headers: Record<string, string> = {
        TTL: '86400',
        Urgency: 'high',
        Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      }
      let reqBody: ArrayBuffer | undefined
      if (sub.p256dh && sub.auth_key) {
        const encrypted = await encryptWebPushPayload(payloadBytes, sub.p256dh, sub.auth_key)
        headers['Content-Encoding'] = 'aes128gcm'
        headers['Content-Type'] = 'application/octet-stream'
        reqBody = toArrayBuffer(encrypted)
      }
      const res = await fetch(sub.endpoint, { method: 'POST', headers, body: reqBody })
      if (res.status === 404 || res.status === 410) {
        expiredIds.push(sub.id)
      } else if (res.ok) {
        sent += 1
      }
    } catch {
      // Best-effort delivery; skip transient network errors.
    }
  }

  return { sent, expiredIds }
}

function senderLabel(p: ProfileRow | undefined): string {
  const nick = p?.nickname?.trim()
  if (nick) return nick
  const name = p?.display_name?.trim()
  return name || 'Someone'
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) {
    return new Response('Not allowed', { status: 401 })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const nowIso = new Date().toISOString()

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim()
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim()
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? '').trim()
  const vapidConfigured = Boolean(vapidPublic && vapidPrivate && vapidSubject)

  const { data: profilesData, error: profErr } = await admin
    .from('profiles')
    .select('id, role, display_name, nickname, timezone, notification_prefs')
  if (profErr) return new Response(`Profile lookup failed: ${profErr.message}`, { status: 500 })

  const profiles = (profilesData ?? []) as ProfileRow[]
  const byId = new Map(profiles.map((p) => [p.id, p]))
  const byRole = new Map(profiles.map((p) => [p.role, p]))

  const { data: allSubsData } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth_key')
  const subsByUser = new Map<string, StoredPushSubscription[]>()
  for (const row of (allSubsData ?? []) as Array<StoredPushSubscription & { user_id: string }>) {
    if (!isAllowedPushEndpoint(row.endpoint)) continue
    const list = subsByUser.get(row.user_id) ?? []
    list.push({ id: row.id, endpoint: row.endpoint, p256dh: row.p256dh, auth_key: row.auth_key })
    subsByUser.set(row.user_id, list)
  }

  const expiredSubIds = new Set<string>()
  let lettersNotified = 0
  let capsulesNotified = 0
  let deferredQuiet = 0

  // 1. Due letters
  const { data: dueLetters } = await admin
    .from('letters')
    .select('id, from_id, to_id, deliver_at')
    .lte('deliver_at', nowIso)
    .is('notified_at', null)
    .is('opened_at', null)
    .limit(50)

  for (const letter of (dueLetters ?? []) as DueLetter[]) {
    const recipient = byId.get(letter.to_id)
    if (!recipient) continue
    const prefs =
      recipient.notification_prefs &&
      typeof recipient.notification_prefs === 'object' &&
      !Array.isArray(recipient.notification_prefs)
        ? recipient.notification_prefs
        : {}

    const allowed = isPushAllowedForType(prefs, 'letters')
    if (allowed && isQuietNow(prefs, recipient.timezone || 'UTC')) {
      deferredQuiet += 1
      continue
    }

    const subs = subsByUser.get(recipient.id) ?? []
    if (vapidConfigured && allowed && subs.length > 0) {
      const fromName = senderLabel(byId.get(letter.from_id))
      const res = await deliverWebPush(
        subs,
        {
          title: `💌 ${fromName} has a letter waiting for you`,
          body: 'Open Mailbox to break the seal.',
          url: '/reach-out/mailbox',
          type: 'letters',
          tag: `letter-${letter.id}`,
        },
        { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
      )
      res.expiredIds.forEach((id) => expiredSubIds.add(id))
    }

    await admin.from('letters').update({ notified_at: nowIso }).eq('id', letter.id)
    lettersNotified += 1
  }

  // 2. Due capsules (Phase 6 ready)
  const { data: dueCapsules } = await admin
    .from('capsules')
    .select('id, author_id, to, unlock_at')
    .lte('unlock_at', nowIso)
    .is('notified_at', null)
    .is('opened_at', null)
    .limit(50)

  for (const cap of (dueCapsules ?? []) as DueCapsule[]) {
    const recipients: ProfileRow[] =
      cap.to === 'self'
        ? ([byId.get(cap.author_id)].filter(Boolean) as ProfileRow[])
        : cap.to === 'both'
          ? profiles
          : ([byRole.get(cap.to)].filter(Boolean) as ProfileRow[])

    let anyQuiet = false
    for (const recipient of recipients) {
      const prefs =
        recipient.notification_prefs &&
        typeof recipient.notification_prefs === 'object' &&
        !Array.isArray(recipient.notification_prefs)
          ? recipient.notification_prefs
          : {}
      const allowed = isPushAllowedForType(prefs, 'capsules')
      if (allowed && isQuietNow(prefs, recipient.timezone || 'UTC')) {
        anyQuiet = true
        continue
      }
      const subs = subsByUser.get(recipient.id) ?? []
      if (vapidConfigured && allowed && subs.length > 0) {
        const res = await deliverWebPush(
          subs,
          {
            title: '🔮 A time capsule just unlocked',
            body: 'Open Memories to peek inside together.',
            url: '/memories',
            type: 'capsules',
            tag: `capsule-${cap.id}`,
          },
          { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
        )
        res.expiredIds.forEach((id) => expiredSubIds.add(id))
      }
    }

    if (anyQuiet) {
      deferredQuiet += 1
      continue
    }

    await admin.from('capsules').update({ notified_at: nowIso }).eq('id', cap.id)
    capsulesNotified += 1
  }

  if (expiredSubIds.size > 0) {
    await admin.from('push_subscriptions').delete().in('id', [...expiredSubIds])
  }

  return Response.json({
    ok: true,
    lettersNotified,
    capsulesNotified,
    deferredQuiet,
    pruned: expiredSubIds.size,
  })
})
