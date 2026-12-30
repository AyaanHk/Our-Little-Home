// Scheduled due-time push notifier for delayed letters and Phase 6 time capsules.
// Self-contained single file for Supabase Dashboard ("Via Editor") or CLI deploy.
// Runs every 5 minutes via pg_cron (see supabase/cron.sql), protected by x-cleanup-secret.
// Respects recipient notification_prefs + timezone quiet hours:
// - If in quiet hours, leaves notified_at NULL so it retries once morning arrives.
// - Otherwise sends a spoiler-free push and stamps notified_at = now().
import { createClient } from 'jsr:@supabase/supabase-js@2'

const DEFAULT_ITEM_BY_TYPE: Record<string, boolean> = {
  feelings: true,
  promises: true,
  letters: true,
  voiceNotes: true,
  selfies: true,
  notes: true,
  gratitude: true,
  questions: true,
  reviews: true,
  moodOrb: true,
  weather: true,
  battery: true,
  carePackages: true,
  pet: true,
  playlist: true,
  dates: true,
  capsules: true,
  timeline: true,
  corkboard: true,
  onThisDay: true,
  quiz: true,
  thisOrThat: true,
  bucketList: true,
  adventureWheel: true,
  goalsGarden: true,
  wishlist: true,
  surpriseBox: true,
}

const DEFAULT_PUSH_BY_TYPE: Record<string, boolean> = {
  feelings: true,
  promises: true,
  letters: true,
  voiceNotes: true,
  selfies: true,
  notes: true,
  gratitude: true,
  questions: true,
  reviews: true,
  moodOrb: true,
  weather: true,
  battery: true,
  carePackages: true,
  pet: false,
  playlist: true,
  dates: true,
  capsules: true,
  timeline: true,
  corkboard: true,
  onThisDay: true,
  quiz: true,
  thisOrThat: false,
  bucketList: true,
  adventureWheel: false,
  goalsGarden: true,
  wishlist: true,
  surpriseBox: false,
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
  on_this_day_notified_day?: string | null
  evening_nudge_notified_day?: string | null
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
  notified_a_at?: string | null
  notified_b_at?: string | null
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

function localDayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function localHourIn(timeZone: string, now = new Date()): number {
  return (
    Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZone || 'UTC',
        hour: '2-digit',
        hour12: false,
      }).format(now),
    ) % 24
  )
}

function isOnThisDayMatch(targetDay: string, candidateDay: string | null | undefined): boolean {
  if (!candidateDay || !/^\d{4}-\d{2}-\d{2}$/.test(candidateDay)) return false
  if (candidateDay >= targetDay) return false
  return candidateDay.slice(8, 10) === targetDay.slice(8, 10)
}

const QUIET_SUMMARY_LABELS: Record<string, [string, string]> = {
  feelings: ['hug', 'hugs'],
  promises: ['promise', 'promises'],
  letters: ['letter', 'letters'],
  voiceNotes: ['voice note', 'voice notes'],
  selfies: ['selfie', 'selfies'],
  notes: ['note', 'notes'],
  gratitude: ['jar note', 'jar notes'],
  questions: ['question', 'questions'],
  reviews: ['review', 'reviews'],
  moodOrb: ['mood check-in', 'mood check-ins'],
  weather: ['weather update', 'weather updates'],
  battery: ['battery check-in', 'battery check-ins'],
  carePackages: ['care package', 'care packages'],
  pet: ['pet moment', 'pet moments'],
  capsules: ['capsule', 'capsules'],
  timeline: ['memory', 'memories'],
  corkboard: ['corkboard pin', 'corkboard pins'],
  onThisDay: ['memory', 'memories'],
  quiz: ['quiz play', 'quiz plays'],
  thisOrThat: ['This or That pick', 'This or That picks'],
  bucketList: ['bucket list update', 'bucket list updates'],
  adventureWheel: ['adventure spin', 'adventure spins'],
  goalsGarden: ['garden update', 'garden updates'],
  wishlist: ['wishlist update', 'wishlist updates'],
  surpriseBox: ['surprise', 'surprises'],
}

function formatQuietSummaryBody(types: string[]): string {
  const counts = new Map<string, number>()
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1)
  const parts: string[] = []
  for (const [t, n] of counts.entries()) {
    const [sing, plur] = QUIET_SUMMARY_LABELS[t] ?? ['update', 'updates']
    parts.push(`${n} ${n === 1 ? sing : plur}`)
  }
  if (parts.length === 0) return 'Sweet little moments are waiting in our home.'
  if (parts.length === 1) return `While you slept: ${parts[0]}.`
  if (parts.length === 2) return `While you slept: ${parts[0]} and ${parts[1]}.`
  return `While you slept: ${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}.`
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) {
    return new Response('Not allowed', { status: 401 })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const nowDate = new Date()
  const nowIso = nowDate.toISOString()

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim()
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim()
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? '').trim()
  const vapidConfigured = Boolean(vapidPublic && vapidPrivate && vapidSubject)

  let hasOnThisDayCol = true
  let hasEveningNudgeCol = true
  let profRes = await admin
    .from('profiles')
    .select('id, role, display_name, nickname, timezone, notification_prefs, on_this_day_notified_day, evening_nudge_notified_day')
  if (profRes.error) {
    hasEveningNudgeCol = false
    profRes = await admin
      .from('profiles')
      .select('id, role, display_name, nickname, timezone, notification_prefs, on_this_day_notified_day')
  }
  if (profRes.error) {
    hasOnThisDayCol = false
    profRes = await admin
      .from('profiles')
      .select('id, role, display_name, nickname, timezone, notification_prefs')
  }
  if (profRes.error) return new Response(`Profile lookup failed: ${profRes.error.message}`, { status: 500 })

  const profiles = (profRes.data ?? []) as ProfileRow[]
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
  let onThisDayNotified = 0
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

  // 2. Due capsules (C3: per-recipient notified_a_at / notified_b_at stops quiet-hour repeat spam)
  let hasPerRoleNotified = true
  let dueCapsules: DueCapsule[] = []
  const firstCapRes = await admin
    .from('capsules')
    .select('id, author_id, to, unlock_at, notified_a_at, notified_b_at')
    .lte('unlock_at', nowIso)
    .is('notified_at', null)
    .is('opened_at', null)
    .limit(50)
  if (!firstCapRes.error) {
    dueCapsules = (firstCapRes.data ?? []) as DueCapsule[]
  } else {
    hasPerRoleNotified = false
    const legacyCapRes = await admin
      .from('capsules')
      .select('id, author_id, to, unlock_at')
      .lte('unlock_at', nowIso)
      .is('notified_at', null)
      .is('opened_at', null)
      .limit(50)
    dueCapsules = (legacyCapRes.data ?? []) as DueCapsule[]
  }

  for (const cap of dueCapsules) {
    const recipients: ProfileRow[] =
      cap.to === 'self'
        ? ([byId.get(cap.author_id)].filter(Boolean) as ProfileRow[])
        : cap.to === 'both'
          ? profiles
          : ([byRole.get(cap.to)].filter(Boolean) as ProfileRow[])

    const patch: Record<string, string> = {}
    let anyQuiet = false

    if (hasPerRoleNotified) {
      // Per-recipient tracking: awake recipient is pushed ONCE and stamped immediately,
      // while a sleeping recipient waits without spamming the awake person.
      for (const recipient of recipients) {
        const alreadyStamp = recipient.role === 'a' ? cap.notified_a_at : cap.notified_b_at
        if (alreadyStamp) continue
        const prefs =
          recipient.notification_prefs &&
          typeof recipient.notification_prefs === 'object' &&
          !Array.isArray(recipient.notification_prefs)
            ? recipient.notification_prefs
            : {}
        const allowed = isPushAllowedForType(prefs, 'capsules')
        if (allowed && isQuietNow(prefs, recipient.timezone || 'UTC', nowDate)) {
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
              url: '/memories/capsule-vault',
              type: 'capsules',
              tag: `capsule-${cap.id}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
        }
        patch[recipient.role === 'a' ? 'notified_a_at' : 'notified_b_at'] = nowIso
      }
      if (anyQuiet) deferredQuiet += 1
      else patch.notified_at = nowIso

      if (Object.keys(patch).length > 0) {
        await admin.from('capsules').update(patch).eq('id', cap.id)
        if (patch.notified_at) capsulesNotified += 1
      }
    } else {
      // Legacy fallback before 0022: check all recipients FIRST so nobody is pushed repeatedly during quiet hours.
      for (const recipient of recipients) {
        const prefs =
          recipient.notification_prefs &&
          typeof recipient.notification_prefs === 'object' &&
          !Array.isArray(recipient.notification_prefs)
            ? recipient.notification_prefs
            : {}
        if (isPushAllowedForType(prefs, 'capsules') && isQuietNow(prefs, recipient.timezone || 'UTC', nowDate)) {
          anyQuiet = true
        }
      }
      if (anyQuiet) {
        deferredQuiet += 1
        continue
      }
      for (const recipient of recipients) {
        const prefs =
          recipient.notification_prefs &&
          typeof recipient.notification_prefs === 'object' &&
          !Array.isArray(recipient.notification_prefs)
            ? recipient.notification_prefs
            : {}
        const allowed = isPushAllowedForType(prefs, 'capsules')
        const subs = subsByUser.get(recipient.id) ?? []
        if (vapidConfigured && allowed && subs.length > 0) {
          const res = await deliverWebPush(
            subs,
            {
              title: '🔮 A time capsule just unlocked',
              body: 'Open Memories to peek inside together.',
              url: '/memories/capsule-vault',
              type: 'capsules',
              tag: `capsule-${cap.id}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
        }
      }
      await admin.from('capsules').update({ notified_at: nowIso }).eq('id', cap.id)
      capsulesNotified += 1
    }
  }

  // 3. Once-per-local-day "On This Day" push notification (S1: DB RPC, S16: wait until 9:00 AM local)
  if (hasOnThisDayCol) {
    const dueForOtd = profiles.filter((p) => {
      const prefs =
        p.notification_prefs &&
        typeof p.notification_prefs === 'object' &&
        !Array.isArray(p.notification_prefs)
          ? p.notification_prefs
          : {}
      if (!isPushAllowedForType(prefs, 'onThisDay')) return false
      const tz = p.timezone || 'UTC'
      const todayStr = localDayIn(tz, nowDate)
      if (p.on_this_day_notified_day === todayStr) return false
      return localHourIn(tz, nowDate) >= 9
    })

    if (dueForOtd.length > 0) {
      let useFallback = false
      let noteStamps: string[] = []
      let timelineDays: string[] = []

      for (const recipient of dueForOtd) {
        const tz = recipient.timezone || 'UTC'
        const todayStr = localDayIn(tz, nowDate)
        const prefs =
          recipient.notification_prefs &&
          typeof recipient.notification_prefs === 'object' &&
          !Array.isArray(recipient.notification_prefs)
            ? recipient.notification_prefs
            : {}

        let count = 0
        if (!useFallback) {
          const rpcRes = await admin.rpc('on_this_day_count', { p_day: todayStr, p_tz: tz })
          if (!rpcRes.error && typeof rpcRes.data === 'number') {
            count = rpcRes.data
          } else {
            useFallback = true
            const [notesRes, timelineRes] = await Promise.all([
              admin.from('notes').select('created_at').eq('is_draft', false).is('deleted_at', null).limit(400),
              admin.from('timeline_events').select('event_date').is('deleted_at', null).limit(400),
            ])
            noteStamps = ((notesRes.data ?? []) as Array<{ created_at?: string | null }>)
              .map((r) => r.created_at)
              .filter((s): s is string => typeof s === 'string')
            timelineDays = ((timelineRes.data ?? []) as Array<{ event_date?: string | null }>)
              .map((r) => r.event_date)
              .filter((d): d is string => typeof d === 'string')
          }
        }
        if (useFallback) {
          for (const d of timelineDays) if (isOnThisDayMatch(todayStr, d)) count += 1
          for (const ts of noteStamps) {
            const ms = Date.parse(ts)
            if (Number.isFinite(ms) && isOnThisDayMatch(todayStr, localDayIn(tz, new Date(ms)))) count += 1
          }
        }

        if (count === 0) continue

        if (isQuietNow(prefs, tz, nowDate)) {
          deferredQuiet += 1
          continue
        }

        const subs = subsByUser.get(recipient.id) ?? []
        if (vapidConfigured && subs.length > 0) {
          const res = await deliverWebPush(
            subs,
            {
              title: '🌅 On This Day in Our Little Home',
              body:
                count === 1
                  ? '1 memory from an earlier month or year is waiting to peek at.'
                  : `${count} memories from earlier months or years are waiting to peek at.`,
              url: '/memories/on-this-day',
              type: 'onThisDay',
              tag: `onthisday-${todayStr}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
          if (res.sent > 0) {
            await admin.from('profiles').update({ on_this_day_notified_day: todayStr }).eq('id', recipient.id)
            onThisDayNotified += 1
          }
        }
      }
    }
  }

  // 4. (S11) Flush quiet_push_queue into ONE gentle morning summary per user
  let quietSummariesSent = 0
  try {
    const cutoff24h = new Date(nowDate.getTime() - 24 * 60 * 60 * 1000).toISOString()
    const { data: pendingQueue, error: queueErr } = await admin
      .from('quiet_push_queue')
      .select('id, recipient_id, notif_type')
      .is('flushed_at', null)
      .gte('created_at', cutoff24h)
      .limit(200)

    if (!queueErr && pendingQueue && pendingQueue.length > 0) {
      const grouped = new Map<string, Array<{ id: string; notif_type: string }>>()
      for (const row of pendingQueue as Array<{ id: string; recipient_id: string; notif_type: string }>) {
        const list = grouped.get(row.recipient_id) ?? []
        list.push({ id: row.id, notif_type: row.notif_type })
        grouped.set(row.recipient_id, list)
      }

      for (const [recipientId, items] of grouped.entries()) {
        const recipient = byId.get(recipientId)
        if (!recipient) continue
        const prefs =
          recipient.notification_prefs &&
          typeof recipient.notification_prefs === 'object' &&
          !Array.isArray(recipient.notification_prefs)
            ? recipient.notification_prefs
            : {}
        if (isQuietNow(prefs, recipient.timezone || 'UTC', nowDate)) {
          continue
        }

        // Atomically claim pending rows BEFORE sending so overlapping runs never double-send.
        const claimRes = await admin
          .from('quiet_push_queue')
          .update({ flushed_at: nowIso })
          .eq('recipient_id', recipientId)
          .is('flushed_at', null)
          .in(
            'id',
            items.map((x) => x.id),
          )
        if (claimRes.error) continue

        const allowedTypes = items
          .map((x) => x.notif_type)
          .filter((t) => isPushAllowedForType(prefs, t))
        const subs = subsByUser.get(recipientId) ?? []
        if (vapidConfigured && allowedTypes.length > 0 && subs.length > 0) {
          const res = await deliverWebPush(
            subs,
            {
              title: 'Good morning ☀️',
              body: formatQuietSummaryBody(allowedTypes),
              url: '/',
              type: 'quietSummary',
              tag: 'quiet-summary',
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
          if (res.sent > 0) quietSummariesSent += 1
        }
      }
    }
  } catch {
    // Safe if 0034 has not been applied yet.
  }

  // 5. Optional gentle evening "thinking of you" nudge (opt-in default OFF, max 1/local day)
  let eveningNudgesSent = 0
  if (hasEveningNudgeCol && vapidConfigured) {
    for (const recipient of profiles) {
      const prefs =
        recipient.notification_prefs &&
        typeof recipient.notification_prefs === 'object' &&
        !Array.isArray(recipient.notification_prefs)
          ? recipient.notification_prefs
          : {}
      if (prefs.enabled === false || prefs.pushEnabled === false) continue
      const en = prefs.eveningNudge
      if (!en || typeof en !== 'object' || Array.isArray(en)) continue
      const enObj = en as Record<string, unknown>
      if (enObj.enabled !== true) continue

      const tz = recipient.timezone || 'UTC'
      const todayStr = localDayIn(tz, nowDate)
      if (recipient.evening_nudge_notified_day === todayStr) continue
      if (isQuietNow(prefs, tz, nowDate)) continue

      const targetStr = typeof enObj.time === 'string' && HHMM.test(enObj.time) ? enObj.time : '20:30'
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(nowDate)
      const localMin =
        (Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24) * 60 +
        Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
      if (localMin < clockMinutes(targetStr)) continue

      const subs = subsByUser.get(recipient.id) ?? []
      if (subs.length === 0) continue

      const res = await deliverWebPush(
        subs,
        {
          title: 'Thinking of your love? 🌙',
          body: 'Take a tiny evening moment to say hi in Our Little Home 💗',
          url: '/reach-out/send-a-feeling',
          type: 'eveningNudge',
          tag: `evening-nudge-${todayStr}`,
        },
        { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
      )
      res.expiredIds.forEach((id) => expiredSubIds.add(id))
      if (res.sent > 0) {
        await admin.from('profiles').update({ evening_nudge_notified_day: todayStr }).eq('id', recipient.id)
        eveningNudgesSent += 1
      }
    }
  }

  // 6. S-16: 18:00 local reminder if partner posted a selfie still awaiting confirmation
  let selfiesReminded = 0
  if (vapidConfigured) {
    try {
      const eveningProfiles = profiles.filter((p) => {
        const tz = p.timezone || 'UTC'
        const prefs =
          p.notification_prefs && typeof p.notification_prefs === 'object' && !Array.isArray(p.notification_prefs)
            ? p.notification_prefs
            : {}
        if (!isPushAllowedForType(prefs, 'selfies') || isQuietNow(prefs, tz, nowDate)) return false
        const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).formatToParts(nowDate)
        const localHour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0) % 24
        return localHour >= 18
      })
      if (eveningProfiles.length > 0) {
        const { data: pendingSelfies } = await admin
          .from('selfies')
          .select('id, author_id, day, status, reminded_at')
          .eq('status', 'pending')
          .is('reminded_at', null)
          .limit(20)
        for (const sf of (pendingSelfies ?? []) as Array<{ id: string; author_id: string; day: string }>) {
          const recipient = eveningProfiles.find((p) => p.id !== sf.author_id)
          if (!recipient) continue
          const subs = subsByUser.get(recipient.id) ?? []
          if (subs.length === 0) continue
          const res = await deliverWebPush(
            subs,
            {
              title: 'A selfie is waiting for you 📸',
              body: 'Tap to say "I see you" before it floats away.',
              url: '/show-up/todays-booth',
              type: 'selfies',
              tag: `selfie-rem-${sf.id}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
          if (res.sent > 0) {
            await admin.from('selfies').update({ reminded_at: nowIso }).eq('id', sf.id)
            selfiesReminded += 1
          }
        }
      }
    } catch {
      // Safe if 0042 has not been applied yet.
    }
  }

  // 7. S-04: Gentle 7-day reminder for unfulfilled redeemed promises
  let promisesReminded = 0
  if (vapidConfigured) {
    try {
      const weekAgoIso = new Date(nowDate.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
      const { data: overduePromises } = await admin
        .from('promises')
        .select('id, from_id, to_id, title, redeemed_at, fulfilled_at, reminded_at, is_request')
        .not('redeemed_at', 'is', null)
        .is('fulfilled_at', null)
        .is('reminded_at', null)
        .eq('is_request', false)
        .lte('redeemed_at', weekAgoIso)
        .limit(20)
      for (const pr of (overduePromises ?? []) as Array<{ id: string; from_id: string; title: string }>) {
        const giver = byId.get(pr.from_id)
        if (!giver) continue
        const tz = giver.timezone || 'UTC'
        const prefs =
          giver.notification_prefs && typeof giver.notification_prefs === 'object' && !Array.isArray(giver.notification_prefs)
            ? giver.notification_prefs
            : {}
        if (!isPushAllowedForType(prefs, 'promises') || isQuietNow(prefs, tz, nowDate)) continue
        const subs = subsByUser.get(giver.id) ?? []
        if (subs.length === 0) continue
        const res = await deliverWebPush(
          subs,
          {
            title: 'A little promise reminder 🎟️',
            body: `Your love asked for "${pr.title}" a week ago.`,
            url: '/reach-out/little-promises',
            type: 'promises',
            tag: `promise-rem-${pr.id}`,
          },
          { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
        )
        res.expiredIds.forEach((id) => expiredSubIds.add(id))
        if (res.sent > 0) {
          await admin.from('promises').update({ reminded_at: nowIso }).eq('id', pr.id)
          promisesReminded += 1
        }
      }
    } catch {
      // Safe if 0042 has not been applied yet.
    }
  }

  // 8. N-01: 09:00 local reminder for special_dates (birthdays go only to the partner!)
  let specialDatesReminded = 0
  if (vapidConfigured) {
    try {
      const { data: sDates } = await admin
        .from('special_dates')
        .select('id, title, kind, month, day, reminded, for_user_id')
        .limit(100)
      for (const sd of (sDates ?? []) as Array<{
        id: string
        title: string
        kind: string
        month: number
        day: number
        reminded: Record<string, string> | null
        for_user_id: string | null
      }>) {
        const currentYear = String(nowDate.getUTCFullYear())
        const remindedMap = sd.reminded && typeof sd.reminded === 'object' ? sd.reminded : {}
        let changed = false
        for (const p of profiles) {
          if (sd.kind === 'birthday' && sd.for_user_id && p.id === sd.for_user_id) continue
          const tz = p.timezone || 'UTC'
          const todayLocal = localDayIn(tz, nowDate)
          const [y, m, d] = todayLocal.split('-').map(Number)
          if (m !== sd.month || d !== sd.day) continue
          const localHour = localHourIn(tz, nowDate)
          if (localHour < 9) continue
          const stampKey = `${y}:${p.id}`
          if (remindedMap[stampKey] || remindedMap[currentYear] === todayLocal) continue
          const prefs =
            p.notification_prefs && typeof p.notification_prefs === 'object' && !Array.isArray(p.notification_prefs)
              ? p.notification_prefs
              : {}
          if (!isPushAllowedForType(prefs, 'dates') || isQuietNow(prefs, tz, nowDate)) continue
          const subs = subsByUser.get(p.id) ?? []
          if (subs.length === 0) continue
          const res = await deliverWebPush(
            subs,
            {
              title: sd.kind === 'birthday' ? `🎂 Today is ${sd.title}!` : `💖 ${sd.title} is today!`,
              body: 'Open Our Little Home to celebrate together.',
              url: '/',
              type: 'dates',
              tag: `special-date-${sd.id}-${todayLocal}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
          if (res.sent > 0) {
            remindedMap[stampKey] = todayLocal
            changed = true
            specialDatesReminded += 1
          }
        }
        if (changed) {
          await admin.from('special_dates').update({ reminded: remindedMap }).eq('id', sd.id)
        }
      }
    } catch {
      // Safe if 0041 has not been applied yet.
    }
  }

  // 9. N-03: 3-hour-before reminder for confirmed date_plans
  let datePlansReminded = 0
  if (vapidConfigured) {
    try {
      const soonIso = new Date(nowDate.getTime() + 3 * 60 * 60 * 1000).toISOString()
      const { data: duePlans } = await admin
        .from('date_plans')
        .select('id, title, starts_at, reminded_at')
        .lte('starts_at', soonIso)
        .gt('starts_at', nowIso)
        .is('reminded_at', null)
        .limit(20)
      for (const dp of (duePlans ?? []) as Array<{ id: string; title: string; starts_at: string }>) {
        let sentAny = false
        for (const p of profiles) {
          const tz = p.timezone || 'UTC'
          const prefs =
            p.notification_prefs && typeof p.notification_prefs === 'object' && !Array.isArray(p.notification_prefs)
              ? p.notification_prefs
              : {}
          if (!isPushAllowedForType(prefs, 'dates') || isQuietNow(prefs, tz, nowDate)) continue
          const subs = subsByUser.get(p.id) ?? []
          if (subs.length === 0) continue
          const res = await deliverWebPush(
            subs,
            {
              title: 'Date reminder 💕',
              body: `"${dp.title}" starts soon!`,
              url: '/adventures/date-planner',
              type: 'dates',
              tag: `date-plan-${dp.id}`,
            },
            { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject },
          )
          res.expiredIds.forEach((id) => expiredSubIds.add(id))
          if (res.sent > 0) sentAny = true
        }
        if (sentAny) {
          await admin.from('date_plans').update({ reminded_at: nowIso }).eq('id', dp.id)
          datePlansReminded += 1
        }
      }
    } catch {
      // Safe if 0043 has not been applied yet.
    }
  }

  if (expiredSubIds.size > 0) {
    await admin.from('push_subscriptions').delete().in('id', [...expiredSubIds])
  }

  return Response.json({
    ok: true,
    lettersNotified,
    capsulesNotified,
    onThisDayNotified,
    quietSummariesSent,
    eveningNudgesSent,
    selfiesReminded,
    promisesReminded,
    specialDatesReminded,
    datePlansReminded,
    deferredQuiet,
    pruned: expiredSubIds.size,
  })
})
