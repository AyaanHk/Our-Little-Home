import type { CornerData } from './cornerData'
import { PATHS } from './paths'
import { feelingMetaFor, formatDuration } from './reachOut'
import { supabase } from './supabase'
import { whenPhrase } from './time'
import { roomItemFor } from './world'

export type NotificationType =
  | 'feelings'
  | 'selfies'
  | 'letters'
  | 'promises'
  | 'voiceNotes'
  | 'notes'
  | 'questions'
  | 'mood'
  | 'pet'

export interface QuietHoursPref {
  enabled: boolean
  start: string // HH:MM
  end: string // HH:MM
}

export interface NotificationPrefs {
  enabled: boolean
  pushEnabled: boolean
  feelings: boolean
  selfies: boolean
  letters: boolean
  promises: boolean
  voiceNotes: boolean
  notes: boolean
  questions: boolean
  mood: boolean
  pet: boolean
  push: Record<NotificationType, boolean>
  quietHours: QuietHoursPref
}

export const DEFAULT_PUSH_PREFS: Record<NotificationType, boolean> = {
  feelings: true,
  selfies: true,
  letters: true,
  promises: true,
  voiceNotes: true,
  notes: true,
  questions: true,
  mood: true,
  pet: false,
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  enabled: true,
  pushEnabled: true,
  feelings: true,
  selfies: true,
  letters: true,
  promises: true,
  voiceNotes: true,
  notes: true,
  questions: true,
  mood: true,
  pet: true,
  push: { ...DEFAULT_PUSH_PREFS },
  quietHours: {
    enabled: false,
    start: '22:30',
    end: '07:30',
  },
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function validClock(value: unknown, fallback: string): string {
  return typeof value === 'string' && HHMM.test(value) ? value : fallback
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

export function parseNotificationPrefs(raw: unknown): NotificationPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_NOTIFICATION_PREFS,
      push: { ...DEFAULT_PUSH_PREFS },
      quietHours: { ...DEFAULT_NOTIFICATION_PREFS.quietHours },
    }
  }
  const obj = raw as Record<string, unknown>
  const qh = obj.quietHours && typeof obj.quietHours === 'object' && !Array.isArray(obj.quietHours)
    ? (obj.quietHours as Record<string, unknown>)
    : {}
  const pushRaw = obj.push && typeof obj.push === 'object' && !Array.isArray(obj.push)
    ? (obj.push as Record<string, unknown>)
    : {}

  return {
    enabled: boolOr(obj.enabled, DEFAULT_NOTIFICATION_PREFS.enabled),
    pushEnabled: boolOr(obj.pushEnabled, DEFAULT_NOTIFICATION_PREFS.pushEnabled),
    feelings: boolOr(obj.feelings, DEFAULT_NOTIFICATION_PREFS.feelings),
    selfies: boolOr(obj.selfies, DEFAULT_NOTIFICATION_PREFS.selfies),
    letters: boolOr(obj.letters, DEFAULT_NOTIFICATION_PREFS.letters),
    promises: boolOr(obj.promises, DEFAULT_NOTIFICATION_PREFS.promises),
    voiceNotes: boolOr(obj.voiceNotes, DEFAULT_NOTIFICATION_PREFS.voiceNotes),
    notes: boolOr(obj.notes, DEFAULT_NOTIFICATION_PREFS.notes),
    questions: boolOr(obj.questions, DEFAULT_NOTIFICATION_PREFS.questions),
    mood: boolOr(obj.mood, DEFAULT_NOTIFICATION_PREFS.mood),
    pet: boolOr(obj.pet, DEFAULT_NOTIFICATION_PREFS.pet),
    push: {
      feelings: boolOr(pushRaw.feelings, DEFAULT_PUSH_PREFS.feelings),
      selfies: boolOr(pushRaw.selfies, DEFAULT_PUSH_PREFS.selfies),
      letters: boolOr(pushRaw.letters, DEFAULT_PUSH_PREFS.letters),
      promises: boolOr(pushRaw.promises, DEFAULT_PUSH_PREFS.promises),
      voiceNotes: boolOr(pushRaw.voiceNotes, DEFAULT_PUSH_PREFS.voiceNotes),
      notes: boolOr(pushRaw.notes, DEFAULT_PUSH_PREFS.notes),
      questions: boolOr(pushRaw.questions, DEFAULT_PUSH_PREFS.questions),
      mood: boolOr(pushRaw.mood, DEFAULT_PUSH_PREFS.mood),
      pet: boolOr(pushRaw.pet, DEFAULT_PUSH_PREFS.pet),
    },
    quietHours: {
      enabled: boolOr(qh.enabled, DEFAULT_NOTIFICATION_PREFS.quietHours.enabled),
      start: validClock(qh.start, DEFAULT_NOTIFICATION_PREFS.quietHours.start),
      end: validClock(qh.end, DEFAULT_NOTIFICATION_PREFS.quietHours.end),
    },
  }
}

function clockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** Returns true if `now` falls inside the configured quiet hours in `timeZone` (supports overnight ranges like 22:30 -> 07:30). */
export function isWithinQuietHours(
  prefs: NotificationPrefs,
  timeZone: string,
  now: Date = new Date(),
): boolean {
  if (!prefs.quietHours.enabled) return false
  const start = clockMinutes(validClock(prefs.quietHours.start, DEFAULT_NOTIFICATION_PREFS.quietHours.start))
  const end = clockMinutes(validClock(prefs.quietHours.end, DEFAULT_NOTIFICATION_PREFS.quietHours.end))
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

  if (start < end) {
    return current >= start && current < end
  }
  // Overnight wrap (e.g. 22:30 -> 07:30)
  return current >= start || current < end
}

export interface AppNotification {
  key: string
  emoji: string
  title: string
  subtitle: string
  to: string
  unread: boolean
  createdAt?: string
}

export function buildNotifications(
  corner: CornerData | null,
  names: Record<string, string>,
  meId: string,
  timeZone: string,
  now: Date = new Date(),
  prefs: NotificationPrefs = DEFAULT_NOTIFICATION_PREFS,
): AppNotification[] {
  if (!corner || !prefs.enabled) return []
  const items: AppNotification[] = []

  // 1. Unseen feelings and care packages
  if (prefs.feelings) {
    for (const f of corner.recentFeelings) {
      if (f.seen_at) continue
      const who = names[f.from_id] ?? 'Someone'
      if (f.type === 'care-package') {
        items.push({
          key: `notif-feeling-${f.id}`,
          emoji: '🎁',
          title: `${who} sent you a care package`,
          subtitle: f.item?.trim() || 'Open Comfort Menu to see it',
          to: PATHS.comfort,
          unread: true,
          createdAt: f.created_at,
        })
        continue
      }
      const meta = feelingMetaFor(f.type)
      if (!meta) continue
      items.push({
        key: `notif-feeling-${f.id}`,
        emoji: meta.emoji,
        title: `${who} ${meta.receivedPhrase}`,
        subtitle: 'Tap to see in Reach Out',
        to: PATHS.sendFeeling,
        unread: true,
        createdAt: f.created_at,
      })
    }
  }

  // 2. Selfie check-in needing attention + gentle evening streak reminder
  if (prefs.selfies) {
    const otherPendingSelfie = corner.selfies.find((s) => s.author_id !== meId && s.status === 'pending')
    if (otherPendingSelfie) {
      const who = names[otherPendingSelfie.author_id] ?? 'Someone'
      items.push({
        key: `notif-selfie-pending-${corner.day}`,
        emoji: '📸',
        title: `${who} posted today's selfie`,
        subtitle: 'Tap to check in and confirm',
        to: PATHS.selfie,
        unread: true,
      })
    }
    const myRetrySelfie = corner.selfies.find((s) => s.author_id === meId && s.status === 'retry')
    if (myRetrySelfie) {
      items.push({
        key: `notif-selfie-retry-${corner.day}`,
        emoji: '↻',
        title: 'A fresh selfie was requested',
        subtitle: "Open Today's Booth to retake",
        to: PATHS.selfie,
        unread: true,
      })
    }

    const streakCount = corner.streakSummary?.current ?? 0
    const mySelfie = corner.selfies.find((s) => s.author_id === meId)
    const bothConfirmedToday =
      mySelfie?.status === 'confirmed' &&
      corner.selfies.some((s) => s.author_id !== meId && s.status === 'confirmed')
    if (streakCount > 0 && !bothConfirmedToday && !mySelfie) {
      const localHour =
        Number(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: timeZone || 'UTC',
            hour: '2-digit',
            hour12: false,
          }).format(now),
        ) % 24
      if (localHour >= 18) {
        items.push({
          key: `notif-streak-risk-${corner.day}`,
          emoji: '🌱',
          title: `Keep your ${streakCount}-day streak glowing`,
          subtitle: "Post today's selfie before midnight so the streak stays warm",
          to: PATHS.selfie,
          unread: true,
        })
      }
    }
  }

  // 3. Delivered unopened letters
  if (prefs.letters) {
    for (const l of corner.deliveredLettersWaiting ?? []) {
      const who = names[l.from_id] ?? 'Someone'
      items.push({
        key: `notif-letter-${l.id}`,
        emoji: '💌',
        title: `A letter from ${who} has arrived!`,
        subtitle: 'Tap to break the seal in Mailbox',
        to: PATHS.mailbox,
        unread: true,
        createdAt: l.deliver_at,
      })
    }
  }

  // 4. Active unredeemed promises for me
  if (prefs.promises) {
    for (const p of corner.activePromisesForMe ?? []) {
      const who = names[p.from_id] ?? 'Someone'
      items.push({
        key: `notif-promise-${p.id}`,
        emoji: '🎟️',
        title: `${who} gave you a promise`,
        subtitle: p.title,
        to: PATHS.promises,
        unread: true,
        createdAt: p.created_at,
      })
    }
  }

  // 5. Recent voice notes received in last 24h
  if (prefs.voiceNotes) {
    for (const v of corner.recentVoiceNotes ?? []) {
      const who = names[v.from_id] ?? 'Someone'
      items.push({
        key: `notif-voice-${v.id}`,
        emoji: '🎙️',
        title: `${who} left a voice note (${formatDuration(v.duration_s)})`,
        subtitle: v.caption?.trim() || 'Tap to listen in Voice Note Drawer',
        to: PATHS.voiceNotes,
        unread: true,
        createdAt: v.created_at,
      })
    }
  }

  // 6. Recent daily notes from the other person (last 24h)
  if (prefs.notes && corner.recentNotes > 0) {
    items.push({
      key: `notif-notes-${corner.day}-${corner.recentNotes}`,
      emoji: '🌸',
      title:
        corner.recentNotes === 1
          ? 'A new daily note is waiting'
          : `${corner.recentNotes} new daily notes are waiting`,
      subtitle: 'Open Sweet Things & Little Wishes',
      to: PATHS.addNote,
      unread: true,
    })
  }

  // 7. Sealed letters on the way (non-unread info)
  if (prefs.letters) {
    for (const u of corner.upcomingLetters) {
      const who = names[u.from_id] ?? 'Someone'
      items.push({
        key: `notif-upcoming-letter-${u.id}`,
        emoji: '✉️',
        title: `A sealed letter from ${who} is on the way`,
        subtitle: `Arrives ${whenPhrase(u.deliver_at, timeZone, now)}`,
        to: PATHS.mailbox,
        unread: false,
        createdAt: u.deliver_at,
      })
    }
  }

  // 8. Recent notable feed events (non-unread)
  for (const e of corner.events) {
    const who = (e.actor_id && names[e.actor_id]) || 'Someone'
    if (e.type === 'selfie_confirmed' && e.actor_id !== meId && prefs.selfies) {
      items.push({
        key: `notif-event-${e.id}`,
        emoji: '📸',
        title: `${who} confirmed your selfie`,
        subtitle: 'Nice showing up today!',
        to: PATHS.selfie,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'promise_redeemed' && e.actor_id !== meId && prefs.promises) {
      const title = typeof e.payload?.title === 'string' ? e.payload.title : 'a promise'
      items.push({
        key: `notif-event-${e.id}`,
        emoji: '✨',
        title: `${who} redeemed "${title}"`,
        subtitle: 'Open Little Promises',
        to: PATHS.promises,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'room_unlock' && prefs.pet) {
      const itemKey = typeof e.payload?.item_key === 'string' ? e.payload.item_key : ''
      if (!itemKey) continue
      const label = roomItemFor(itemKey)?.label ?? itemKey.replace(/_/g, ' ')
      items.push({
        key: `notif-event-${e.id}`,
        emoji: '✨',
        title: `Unlocked ${label} for the room!`,
        subtitle: 'Visit Our Little World',
        to: '/our-little-world/the-room',
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'password_reset' && e.actor_id !== meId) {
      items.push({
        key: `notif-event-${e.id}`,
        emoji: '🔑',
        title: `${who} set a temporary password for you`,
        subtitle: 'You can change it in Settings',
        to: '/settings/security',
        unread: false,
        createdAt: e.created_at,
      })
    }
  }

  return items
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false
  const mediaStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  return mediaStandalone || iosStandalone
}

export interface WebPushSupportInfo {
  supported: boolean
  reason: 'ok' | 'no-sw' | 'no-push' | 'no-notification' | 'ios-needs-install'
  permission: NotificationPermission | 'unsupported'
}

export function webPushSupport(): WebPushSupportInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'no-sw', permission: 'unsupported' }
  }
  const ua = navigator.userAgent || ''
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)
  if (isIos && !isStandalonePwa()) {
    return {
      supported: false,
      reason: 'ios-needs-install',
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
    }
  }
  if (!('serviceWorker' in navigator)) {
    return { supported: false, reason: 'no-sw', permission: 'unsupported' }
  }
  if (!('PushManager' in window)) {
    return {
      supported: false,
      reason: 'no-push',
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
    }
  }
  if (!('Notification' in window)) {
    return { supported: false, reason: 'no-notification', permission: 'unsupported' }
  }
  return { supported: true, reason: 'ok', permission: Notification.permission }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const out = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i += 1) {
    out[i] = rawData.charCodeAt(i)
  }
  return out
}

/** Best-effort Web Push trigger via send-push Edge Function. Never throws if push is unconfigured. */
export async function sendPushNotice(payload: {
  type: NotificationType
  title: string
  body: string
  url?: string
}): Promise<void> {
  try {
    if (!supabase.functions || typeof supabase.functions.invoke !== 'function') return
    await supabase.functions.invoke('send-push', { body: payload })
  } catch {
    // Push is optional; in-app bell and Realtime remain active.
  }
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
const installListeners = new Set<() => void>()
let installInitialized = false

function notifyInstallListeners() {
  for (const fn of installListeners) fn()
}

/** Captures the browser's native install prompt (Chrome, Samsung Internet, Edge) for one-tap app install. */
export function initInstallPrompt(): void {
  if (installInitialized || typeof window === 'undefined') return
  installInitialized = true
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    notifyInstallListeners()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notifyInstallListeners()
  })
}

export function canPromptInstall(): boolean {
  return deferredPrompt !== null
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  installListeners.add(listener)
  return () => {
    installListeners.delete(listener)
  }
}

export async function triggerInstallPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const ev = deferredPrompt
  deferredPrompt = null
  notifyInstallListeners()
  await ev.prompt()
  const { outcome } = await ev.userChoice
  return outcome
}
