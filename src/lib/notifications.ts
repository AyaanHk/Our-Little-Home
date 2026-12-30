import type { CornerData } from './cornerData'
import { PATHS } from './paths'
import { feelingMetaFor, flowerOptionFor, formatDuration, isBigHug } from './reachOut'
import { supabase } from './supabase'
import { badgeFor, isSurpriseOpenedBy, unlockableMetaFor } from './surprises'
import { formatShortDateWithYearIfDifferent, whenPhrase } from './time'
import { roomItemFor } from './world'

export type NotificationModuleId =
  | 'reachOut'
  | 'showUp'
  | 'dailyNotes'
  | 'moodWeather'
  | 'world'
  | 'memories'
  | 'playTogether'
  | 'adventures'
  | 'surprises'

export type NotificationType =
  | 'feelings'
  | 'promises'
  | 'letters'
  | 'voiceNotes'
  | 'selfies'
  | 'streaks'
  | 'notes'
  | 'gratitude'
  | 'questions'
  | 'reviews'
  | 'moodOrb'
  | 'weather'
  | 'battery'
  | 'carePackages'
  | 'pet'
  | 'room'
  | 'playlist'
  | 'dates'
  | 'capsules'
  | 'timeline'
  | 'corkboard'
  | 'onThisDay'
  | 'quiz'
  | 'thisOrThat'
  | 'trivia'
  | 'bucketList'
  | 'adventureWheel'
  | 'goalsGarden'
  | 'wishlist'
  | 'unlockables'
  | 'surpriseBox'
  | 'badges'

export interface NotificationSubmoduleDef {
  key: NotificationType
  label: string
  defaultEnabled: boolean
  defaultPush: boolean
}

export interface NotificationModuleDef {
  id: NotificationModuleId
  emoji: string
  label: string
  submodules: readonly NotificationSubmoduleDef[]
}

export const NOTIFICATION_MODULES: readonly NotificationModuleDef[] = [
  {
    id: 'reachOut',
    emoji: '💌',
    label: 'Reach Out',
    submodules: [
      { key: 'feelings', label: 'Send a Feeling', defaultEnabled: true, defaultPush: true },
      { key: 'promises', label: 'Little Promises', defaultEnabled: true, defaultPush: true },
      { key: 'letters', label: 'Mailbox', defaultEnabled: true, defaultPush: true },
      { key: 'voiceNotes', label: 'Voice Note Drawer', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'showUp',
    emoji: '📸',
    label: 'Show Up',
    submodules: [
      { key: 'selfies', label: "Today's Booth", defaultEnabled: true, defaultPush: true },
      { key: 'streaks', label: 'Streaks & Grace', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'dailyNotes',
    emoji: '🌸',
    label: 'Daily Notes',
    submodules: [
      { key: 'notes', label: 'Sweet Things & Little Wishes', defaultEnabled: true, defaultPush: true },
      { key: 'gratitude', label: 'Gratitude Jar', defaultEnabled: true, defaultPush: true },
      { key: 'questions', label: 'Question of the Day', defaultEnabled: true, defaultPush: true },
      { key: 'reviews', label: 'Weekly Review', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'moodWeather',
    emoji: '🌤️',
    label: 'Mood & Weather',
    submodules: [
      { key: 'moodOrb', label: 'Check-in Orb', defaultEnabled: true, defaultPush: true },
      { key: 'weather', label: 'Our Weather', defaultEnabled: true, defaultPush: true },
      { key: 'battery', label: 'Battery Meter', defaultEnabled: true, defaultPush: true },
      { key: 'carePackages', label: 'Comfort Menu', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'world',
    emoji: '🏡',
    label: 'Our Little World',
    submodules: [
      { key: 'pet', label: 'Pet Corner', defaultEnabled: true, defaultPush: false },
      { key: 'room', label: 'The Room', defaultEnabled: true, defaultPush: false },
      { key: 'playlist', label: 'Our Playlist', defaultEnabled: true, defaultPush: true },
      { key: 'dates', label: 'Date plans', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'memories',
    emoji: '🔮',
    label: 'Time Capsule & Memories',
    submodules: [
      { key: 'capsules', label: 'Capsule Vault', defaultEnabled: true, defaultPush: true },
      { key: 'timeline', label: 'Timeline Path', defaultEnabled: true, defaultPush: true },
      { key: 'corkboard', label: 'Photo Corkboard', defaultEnabled: true, defaultPush: true },
      { key: 'onThisDay', label: 'On This Day', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'playTogether',
    emoji: '🎮',
    label: 'Play Together',
    submodules: [
      { key: 'quiz', label: 'Know-Me Quiz', defaultEnabled: true, defaultPush: true },
      { key: 'thisOrThat', label: 'This or That', defaultEnabled: true, defaultPush: false },
    ],
  },
  {
    id: 'adventures',
    emoji: '🗺️',
    label: 'Adventures & Dreams',
    submodules: [
      { key: 'bucketList', label: 'Bucket List Map', defaultEnabled: true, defaultPush: true },
      { key: 'adventureWheel', label: 'Adventure Wheel', defaultEnabled: true, defaultPush: false },
      { key: 'goalsGarden', label: 'Goals Garden', defaultEnabled: true, defaultPush: true },
      { key: 'wishlist', label: 'Secret Wishlist', defaultEnabled: true, defaultPush: true },
    ],
  },
  {
    id: 'surprises',
    emoji: '🎁',
    label: 'Surprises & Rewards',
    submodules: [
      { key: 'unlockables', label: 'Unlockables', defaultEnabled: true, defaultPush: false },
      { key: 'surpriseBox', label: 'Daily Surprise Box', defaultEnabled: true, defaultPush: false },
      { key: 'badges', label: 'Badges', defaultEnabled: true, defaultPush: false },
    ],
  },
]

export const ALL_NOTIFICATION_TYPES: readonly NotificationType[] = NOTIFICATION_MODULES.flatMap((m) =>
  m.submodules.map((s) => s.key),
)

export const DEFAULT_ITEM_PREFS: Record<NotificationType, boolean> = Object.fromEntries(
  NOTIFICATION_MODULES.flatMap((m) => m.submodules.map((s) => [s.key, s.defaultEnabled])),
) as Record<NotificationType, boolean>

export const DEFAULT_PUSH_PREFS: Record<NotificationType, boolean> = Object.fromEntries(
  NOTIFICATION_MODULES.flatMap((m) => m.submodules.map((s) => [s.key, s.defaultPush])),
) as Record<NotificationType, boolean>

export interface QuietHoursPref {
  enabled: boolean
  start: string // HH:MM
  end: string // HH:MM
}

export interface GoodnightHoursPref {
  start: string // HH:MM
  end: string // HH:MM
}

export const DEFAULT_GOODNIGHT_HOURS: GoodnightHoursPref = {
  start: '23:00',
  end: '06:00',
}

export interface EveningNudgePref {
  enabled: boolean
  time: string // HH:MM
}

export const DEFAULT_EVENING_NUDGE: EveningNudgePref = {
  enabled: false,
  time: '20:30',
}

export interface NotificationPrefs {
  enabled: boolean
  pushEnabled: boolean
  keepDeletedNotifications: boolean
  items: Record<NotificationType, boolean>
  push: Record<NotificationType, boolean>
  quietHours: QuietHoursPref
  goodnightHours: GoodnightHoursPref
  eveningNudge: EveningNudgePref
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  enabled: true,
  pushEnabled: true,
  keepDeletedNotifications: false,
  items: { ...DEFAULT_ITEM_PREFS },
  push: { ...DEFAULT_PUSH_PREFS },
  quietHours: {
    enabled: false,
    start: '22:30',
    end: '07:30',
  },
  goodnightHours: { ...DEFAULT_GOODNIGHT_HOURS },
  eveningNudge: { ...DEFAULT_EVENING_NUDGE },
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function validClock(value: unknown, fallback: string): string {
  return typeof value === 'string' && HHMM.test(value) ? value : fallback
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

const LEGACY_GROUP_FOR: Partial<Record<NotificationType, string>> = {
  moodOrb: 'mood',
  weather: 'mood',
  battery: 'mood',
  carePackages: 'feelings',
  gratitude: 'notes',
  reviews: 'notes',
  streaks: 'selfies',
  room: 'pet',
}

export function parseNotificationPrefs(raw: unknown): NotificationPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_NOTIFICATION_PREFS,
      items: { ...DEFAULT_ITEM_PREFS },
      push: { ...DEFAULT_PUSH_PREFS },
      quietHours: { ...DEFAULT_NOTIFICATION_PREFS.quietHours },
      goodnightHours: { ...DEFAULT_GOODNIGHT_HOURS },
      eveningNudge: { ...DEFAULT_EVENING_NUDGE },
    }
  }
  const obj = raw as Record<string, unknown>
  const itemsRaw = obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)
    ? (obj.items as Record<string, unknown>)
    : {}
  const pushRaw = obj.push && typeof obj.push === 'object' && !Array.isArray(obj.push)
    ? (obj.push as Record<string, unknown>)
    : {}
  const qh = obj.quietHours && typeof obj.quietHours === 'object' && !Array.isArray(obj.quietHours)
    ? (obj.quietHours as Record<string, unknown>)
    : {}
  const gn = obj.goodnightHours && typeof obj.goodnightHours === 'object' && !Array.isArray(obj.goodnightHours)
    ? (obj.goodnightHours as Record<string, unknown>)
    : {}
  const en = obj.eveningNudge && typeof obj.eveningNudge === 'object' && !Array.isArray(obj.eveningNudge)
    ? (obj.eveningNudge as Record<string, unknown>)
    : {}

  const items = { ...DEFAULT_ITEM_PREFS }
  const push = { ...DEFAULT_PUSH_PREFS }

  for (const key of ALL_NOTIFICATION_TYPES) {
    const legacyKey = LEGACY_GROUP_FOR[key]
    if (typeof itemsRaw[key] === 'boolean') {
      items[key] = itemsRaw[key] as boolean
    } else if (typeof obj[key] === 'boolean') {
      items[key] = obj[key] as boolean
    } else if (legacyKey && typeof obj[legacyKey] === 'boolean') {
      items[key] = obj[legacyKey] as boolean
    }

    if (typeof pushRaw[key] === 'boolean') {
      push[key] = pushRaw[key] as boolean
    } else if (legacyKey && typeof pushRaw[legacyKey] === 'boolean') {
      push[key] = pushRaw[legacyKey] as boolean
    }
  }

  return {
    enabled: boolOr(obj.enabled, DEFAULT_NOTIFICATION_PREFS.enabled),
    pushEnabled: boolOr(obj.pushEnabled, DEFAULT_NOTIFICATION_PREFS.pushEnabled),
    keepDeletedNotifications: boolOr(
      obj.keepDeletedNotifications,
      DEFAULT_NOTIFICATION_PREFS.keepDeletedNotifications,
    ),
    items,
    push,
    quietHours: {
      enabled: boolOr(qh.enabled, DEFAULT_NOTIFICATION_PREFS.quietHours.enabled),
      start: validClock(qh.start, DEFAULT_NOTIFICATION_PREFS.quietHours.start),
      end: validClock(qh.end, DEFAULT_NOTIFICATION_PREFS.quietHours.end),
    },
    goodnightHours: {
      start: validClock(gn.start, DEFAULT_GOODNIGHT_HOURS.start),
      end: validClock(gn.end, DEFAULT_GOODNIGHT_HOURS.end),
    },
    eveningNudge: {
      enabled: boolOr(en.enabled, DEFAULT_EVENING_NUDGE.enabled),
      time: validClock(en.time, DEFAULT_EVENING_NUDGE.time),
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
  for (const f of corner.recentFeelings) {
    if (f.seen_at) continue
    const who = names[f.from_id] ?? 'Someone'
    if (f.type === 'care-package') {
      if (!prefs.items.carePackages) continue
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
    if (!prefs.items.feelings) continue
    const meta = feelingMetaFor(f.type)
    if (!meta) continue
    const flower = f.type === 'flower' ? flowerOptionFor(f.item) : null
    const bigHug = isBigHug(f)
    items.push({
      key: `notif-feeling-${f.id}`,
      emoji: flower?.emoji ?? (bigHug ? '💞' : meta.emoji),
      title: flower
        ? `${who} picked ${flower.articleLabel} for you`
        : bigHug
          ? `${who} squeezed the literal soul outta you (with love)`
          : `${who} ${meta.receivedPhrase}`,
      subtitle: 'Tap to see in Reach Out',
      to: PATHS.sendFeeling,
      unread: true,
      createdAt: f.created_at,
    })
  }

  // 2. Selfie check-in needing attention
  if (prefs.items.selfies) {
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
  }

  // 2b. Gentle evening streak reminder
  if (prefs.items.streaks) {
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
  if (prefs.items.letters) {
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
  if (prefs.items.promises) {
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

  // 5. Recent unlistened voice notes received in last 24h
  if (prefs.items.voiceNotes) {
    for (const v of corner.recentVoiceNotes ?? []) {
      if (v.listened_at) continue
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

  // 6. Recent daily notes from your love (last 24h)
  if (prefs.items.notes && corner.recentNotes > 0) {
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

  // 6a. C-12: Bell items for Question of the Day, Weekly Review, Gratitude Jar, Playlist, and combined check-in.
  const otherAnsweredToday = corner.answers.some((a) => a.author_id !== meId)
  const iAnsweredToday = corner.answers.some((a) => a.author_id === meId)
  if (prefs.items.questions && corner.hasQuestionToday && otherAnsweredToday) {
    const who = names[corner.answers.find((a) => a.author_id !== meId)?.author_id ?? ''] ?? 'Your love'
    items.push({
      key: `notif-question-${corner.day}`,
      emoji: '💭',
      title: `${who} answered today's question`,
      subtitle: iAnsweredToday ? 'Tap to read both answers together' : 'Answer to reveal both together',
      to: PATHS.question,
      unread: !iAnsweredToday,
    })
  }

  const otherMood = corner.moods.find((m) => m.author_id !== meId)
  if (
    otherMood &&
    ((prefs.items.moodOrb && otherMood.orb_color) ||
      (prefs.items.weather && otherMood.weather) ||
      (prefs.items.battery && typeof otherMood.battery === 'number'))
  ) {
    const who = names[otherMood.author_id] ?? 'Your love'
    items.push({
      key: `notif-checkin-${corner.day}-${otherMood.author_id}`,
      emoji: '🫧',
      title: `${who} checked in`,
      subtitle: 'See how your love is feeling today',
      to: PATHS.mood,
      unread: false,
    })
  }

  if (prefs.items.gratitude) {
    const gratEvent = corner.events.find(
      (e) => e.type === 'gratitude' && e.actor_id && e.actor_id !== meId,
    )
    if (gratEvent) {
      const who = names[gratEvent.actor_id!] ?? 'Your love'
      items.push({
        key: `notif-gratitude-${gratEvent.id}`,
        emoji: '💛',
        title: `${who} dropped something in the jar`,
        subtitle: 'Open Gratitude Jar to peek inside',
        to: '/daily-notes/gratitude-jar',
        unread: true,
        createdAt: gratEvent.created_at,
      })
    }
  }

  if (prefs.items.reviews) {
    const revEvent = corner.events.find(
      (e) => e.type === 'weekly_review' && e.actor_id && e.actor_id !== meId,
    )
    if (revEvent) {
      const who = names[revEvent.actor_id!] ?? 'Your love'
      items.push({
        key: `notif-review-${revEvent.id}`,
        emoji: '📖',
        title: `${who} finished their weekly review`,
        subtitle: 'Open Weekly Review to read together',
        to: '/daily-notes/weekly-review',
        unread: true,
        createdAt: revEvent.created_at,
      })
    }
  }

  if (prefs.items.playlist) {
    for (const ev of corner.events) {
      if (ev.type !== 'playlist_added' || !ev.actor_id || ev.actor_id === meId) continue
      const who = names[ev.actor_id] ?? 'Your love'
      const songTitle = typeof ev.payload?.title === 'string' ? ev.payload.title.trim() : ''
      items.push({
        key: `notif-playlist-${ev.id}`,
        emoji: '🎵',
        title: `${who} added a song for us 🎵`,
        subtitle: songTitle || 'Open Our Playlist to listen',
        to: '/our-little-world/our-playlist',
        unread: true,
        createdAt: ev.created_at,
      })
    }
  }

  // 6b. Unlocked unopened time capsules waiting to be opened
  if (prefs.items.capsules) {
    for (const c of corner.unlockedCapsulesWaiting ?? []) {
      const who = names[c.author_id] ?? 'Someone'
      const title = c.title?.trim()
      items.push({
        key: `notif-capsule-${c.id}`,
        emoji: '🔮',
        title: title ? `A time capsule is ready to open: ${title}` : 'A time capsule is ready to open!',
        subtitle: `Sealed by ${who} — tap to open in Capsule Vault`,
        to: PATHS.capsules,
        unread: true,
        createdAt: c.unlock_at,
      })
    }
  }

  // 6c. On This Day echoes available for today
  if (prefs.items.onThisDay && (corner.onThisDayCount ?? 0) > 0) {
    items.push({
      key: `notif-on-this-day-${corner.day}`,
      emoji: '🌅',
      title:
        corner.onThisDayCount === 1
          ? '1 memory to look back on today'
          : `${corner.onThisDayCount} memories to look back on today`,
      subtitle: 'Open On This Day to peek at past months and years',
      to: PATHS.onThisDay,
      unread: false,
    })
  }

  // 6d. Phase 7 waiting items (Play Together & Adventures)
  if (prefs.items.quiz && (corner.quizWaiting ?? 0) > 0) {
    const n = corner.quizWaiting!
    items.push({
      key: `notif-quiz-waiting-${corner.day}-${n}`,
      emoji: '🎲',
      title: n === 1 ? '1 Know-Me Quiz turn is waiting' : `${n} Know-Me Quiz turns are waiting`,
      subtitle: 'Answer to reveal both side by side',
      to: PATHS.quiz,
      unread: true,
    })
  }
  if (prefs.items.thisOrThat && (corner.thisOrThatWaiting ?? 0) > 0) {
    const n = corner.thisOrThatWaiting!
    items.push({
      key: `notif-tot-waiting-${corner.day}-${n}`,
      emoji: '💞',
      title: n === 1 ? '1 This or That pick is waiting for you' : `${n} This or That picks are waiting for you`,
      subtitle: 'Pick yours to see if you matched',
      to: PATHS.thisOrThat,
      unread: true,
    })
  }
  if (prefs.items.wishlist && (corner.revealedWishlistForMe ?? 0) > 0) {
    const n = corner.revealedWishlistForMe!
    items.push({
      key: `notif-wishlist-for-me-${corner.day}-${n}`,
      emoji: '🎁',
      title: n === 1 ? '1 revealed wishlist item is waiting' : `${n} revealed wishlist items are waiting`,
      subtitle: 'Open Secret Wishlist to peek',
      to: PATHS.wishlist,
      unread: true,
    })
  }
  if (prefs.items.wishlist && (corner.wishlistFulfillPending ?? 0) > 0) {
    const n = corner.wishlistFulfillPending!
    items.push({
      key: `notif-wishlist-approval-${corner.day}-${n}`,
      emoji: '💗',
      title:
        n === 1
          ? 'Confirm a fulfilled wishlist gift!'
          : `${n} wishlist gifts are waiting for your confirmation`,
      subtitle: 'Open Secret Wishlist to approve or decline',
      to: PATHS.wishlist,
      unread: true,
    })
  }

  // 6e. Phase 8 unopened Daily Surprise Box
  const surpriseOpened =
    typeof corner.dailySurpriseOpenedByMe === 'boolean'
      ? corner.dailySurpriseOpenedByMe
      : isSurpriseOpenedBy(corner.surprise, meId)
  if (prefs.items.surpriseBox && !surpriseOpened) {
    items.push({
      key: `notif-surprise-box-${corner.day}`,
      emoji: '🎁',
      title: "Today's Daily Surprise Box is waiting",
      subtitle: 'Tap to unwrap your sweet daily treat',
      to: PATHS.surprise,
      unread: true,
    })
  }

  // 7. Sealed letters on the way (non-unread info)
  if (prefs.items.letters) {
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

  // 7b. Sealed time capsules on the way (non-unread info)
  if (prefs.items.capsules) {
    for (const u of corner.upcomingCapsules) {
      const who = names[u.author_id] ?? 'Someone'
      const dateStr = formatShortDateWithYearIfDifferent(u.unlock_at, timeZone, now)
      const rel = whenPhrase(u.unlock_at, timeZone, now)
      items.push({
        key: `notif-upcoming-capsule-${u.id}`,
        emoji: '🔮',
        title: `A time capsule from ${who} is sealed`,
        subtitle: `Unlocks ${rel} (${dateStr})`,
        to: PATHS.capsules,
        unread: false,
        createdAt: u.unlock_at,
      })
    }
  }

  // 8. Recent notable feed events (non-unread)
  for (const e of corner.events) {
    const who = (e.actor_id && names[e.actor_id]) || 'Someone'
    if (e.type === 'selfie_confirmed' && e.actor_id !== meId && prefs.items.selfies) {
      items.push({
        key: `notif-event-${e.id}`,
        emoji: '📸',
        title: `${who} confirmed your selfie`,
        subtitle: 'Nice showing up today!',
        to: PATHS.selfie,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'promise_redeemed' && e.actor_id !== meId && prefs.items.promises) {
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
    } else if (e.type === 'room_unlock') {
      const itemKey = typeof e.payload?.item_key === 'string' ? e.payload.item_key : ''
      if (!itemKey) continue
      const roomItem = roomItemFor(itemKey)
      if (roomItem) {
        if (!prefs.items.room) continue
        items.push({
          key: `notif-event-${e.id}`,
          emoji: '✨',
          title: `Unlocked ${roomItem.label} for the room!`,
          subtitle: 'Visit Our Little World',
          to: '/our-little-world/the-room',
          unread: false,
          createdAt: e.created_at,
        })
      } else {
        if (!prefs.items.unlockables) continue
        const meta = unlockableMetaFor(itemKey)
        const label = meta?.label ?? itemKey.replace(/_/g, ' ')
        items.push({
          key: `notif-unlock-${itemKey}`,
          emoji: meta?.emoji ?? '✨',
          title: meta?.kind === 'love_note' ? `Unlocked love note: ${label}` : `Unlocked ${label}!`,
          subtitle: 'Open Unlockables in Surprises & Rewards',
          to: PATHS.unlockables,
          unread: false,
          createdAt: e.created_at,
        })
      }
    } else if (e.type === 'badge_earned' && prefs.items.badges) {
      const badgeKey = typeof e.payload?.badge_key === 'string' ? e.payload.badge_key : ''
      const badge = badgeFor(badgeKey)
      items.push({
        key: `notif-badge-${badgeKey || e.id}`,
        emoji: badge?.emoji ?? '🏅',
        title: badge ? `Badge earned: ${badge.title}` : 'Earned a new badge together!',
        subtitle: 'View your shelf in Surprises & Rewards',
        to: PATHS.badges,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'timeline_event' && e.actor_id !== meId && prefs.items.timeline) {
      const tlId = typeof e.payload?.timeline_id === 'string' ? e.payload.timeline_id : e.id
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const emoji = typeof e.payload?.emoji === 'string' && e.payload.emoji.trim() ? e.payload.emoji.trim() : '✨'
      items.push({
        key: `notif-timeline-${tlId}`,
        emoji,
        title: title ? `${who} added a milestone: ${title}` : `${who} added a timeline milestone`,
        subtitle: 'Open Timeline Path',
        to: PATHS.timeline,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'corkboard_pin' && e.actor_id !== meId && prefs.items.corkboard) {
      const cbId = typeof e.payload?.corkboard_id === 'string' ? e.payload.corkboard_id : e.id
      items.push({
        key: `notif-corkboard-${cbId}`,
        emoji: '📌',
        title: `${who} pinned a photo to the corkboard`,
        subtitle: 'Open Photo Corkboard',
        to: PATHS.corkboard,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'quiz_answered' && e.actor_id !== meId && prefs.items.quiz) {
      const ansId = typeof e.payload?.answer_id === 'string' ? e.payload.answer_id : e.id
      items.push({
        key: `notif-quiz-${ansId}`,
        emoji: '🎲',
        title: `${who} answered a Know-Me Quiz question`,
        subtitle: 'Open Know-Me Quiz to play',
        to: PATHS.quiz,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'this_or_that_match' && e.actor_id !== meId && prefs.items.thisOrThat) {
      const label = typeof e.payload?.label === 'string' ? e.payload.label.trim() : ''
      items.push({
        key: `notif-tot-${e.id}`,
        emoji: '💞',
        title: label ? `You both picked ${label}!` : 'You matched on This or That!',
        subtitle: 'Open This or That',
        to: PATHS.thisOrThat,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'goal_completed' && e.actor_id !== meId && prefs.items.goalsGarden) {
      const gId = typeof e.payload?.goal_id === 'string' ? e.payload.goal_id : e.id
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      items.push({
        key: `notif-goal-${gId}`,
        emoji: '🌸',
        title: title ? `Goal bloomed: ${title}` : 'A garden goal bloomed!',
        subtitle: 'Open Goals Garden',
        to: PATHS.goalsGarden,
        unread: false,
        createdAt: e.created_at,
      })
    } else if ((e.type === 'bucket_place' || e.type === 'bucket_visited') && e.actor_id !== meId && prefs.items.bucketList) {
      const bId = typeof e.payload?.bucket_id === 'string' ? e.payload.bucket_id : e.id
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      items.push({
        key: `notif-bucket-${bId}`,
        emoji: e.type === 'bucket_visited' ? '📍' : '🗺️',
        title:
          e.type === 'bucket_visited'
            ? title
              ? `${who} stamped ${title} as visited`
              : `${who} stamped a place as visited`
            : title
              ? `${who} pinned ${title} to our bucket list`
              : `${who} pinned a dream place`,
        subtitle: 'Open Bucket List Map',
        to: PATHS.bucketList,
        unread: false,
        createdAt: e.created_at,
      })
    } else if (e.type === 'adventure_done' && e.actor_id !== meId && prefs.items.adventureWheel) {
      const aId = typeof e.payload?.adventure_id === 'string' ? e.payload.adventure_id : e.id
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      items.push({
        key: `notif-adventure-${aId}`,
        emoji: '🎡',
        title: title ? `${who} marked "${title}" as done!` : `${who} marked an adventure as done!`,
        subtitle: 'Open Adventure Wheel to add your rating',
        to: PATHS.adventureWheel,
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

/** Returns true for bell notification keys backed by deletable items (notes, promises, voice notes, capsules, timeline, corkboard). */
export function isDeletableNotificationKey(key: string): boolean {
  return (
    key.startsWith('notif-promise-') ||
    key.startsWith('notif-voice-') ||
    key.startsWith('notif-notes-') ||
    key.startsWith('notif-capsule-') ||
    key.startsWith('notif-timeline-') ||
    key.startsWith('notif-corkboard-') ||
    key.startsWith('notif-bucket-') ||
    key.startsWith('notif-adventure-') ||
    key.startsWith('notif-goal-') ||
    (key.startsWith('notif-wishlist-') &&
      !key.startsWith('notif-wishlist-for-me-') &&
      !key.startsWith('notif-wishlist-approval-'))
  )
}

/** Per-device timestamp of when the user last opened the Notification Bell (for notes/promises read state). */
export function getBellLastOpenedAt(userId: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(`olc-bell-seen-${userId}`) : null
  } catch {
    return null
  }
}

export function setBellLastOpenedAt(userId: string, iso: string = new Date().toISOString()): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`olc-bell-seen-${userId}`, iso)
    }
  } catch {
    // Ignore storage errors in private mode.
  }
}

/** Lock-screen-friendly, spoiler-free push notification titles with emoji by type (#11). */
export function formatPushTitle(
  kind: 'feeling' | 'big-hug' | 'flower' | 'promise' | 'promise-redeemed' | 'letter' | 'voice' | 'note' | 'wish',
  senderName: string,
  emoji?: string,
): string {
  const who = senderName.trim() || 'Someone'
  switch (kind) {
    case 'big-hug':
      return `💞 ${who} sent you a big warm hug`
    case 'flower':
      return `${emoji?.trim() || '💐'} ${who} picked a flower for you`
    case 'feeling':
      return `💗 ${who} shared with you a little feeling`
    case 'promise':
      return `🎟️ ${who} tucked in a little promise`
    case 'promise-redeemed':
      return `✨ ${who} redeemed a little promise`
    case 'letter':
      return `💌 ${who} has something for you`
    case 'voice':
      return `🎙️ ${who} left you a voice note`
    case 'wish':
      return `🌱 ${who} shared a little wish`
    case 'note':
    default:
      return `🌸 ${who} left a sweet note`
  }
}

/** Best-effort Web Push trigger via send-push Edge Function. Never throws if push is unconfigured. */
export async function sendPushNotice(payload: {
  type: NotificationType
  title: string
  body: string
  url?: string
  tag?: string
  renotify?: boolean
  replace?: boolean
  keepDeletedSkip?: boolean
}): Promise<void> {
  try {
    if (!supabase.functions || typeof supabase.functions.invoke !== 'function') return
    const safeTitle = payload.title.trim().slice(0, 100)
    const safeBody = payload.body.trim().slice(0, 200)
    if (!safeTitle || !safeBody) return
    await supabase.functions.invoke('send-push', {
      body: {
        ...payload,
        title: safeTitle,
        body: safeBody,
      },
    })
  } catch {
    // Push is optional; in-app bell and Realtime remain active.
  }
}

/**
 * Sends a visible "taken back" push notification sharing the exact item tag (`note-<id>`,
 * `promise-<id>`, `voice-<id>`) so only that specific notification is overridden on the device.
 */
export async function sendPushTakenBack(payload: {
  type: 'notes' | 'promises' | 'voiceNotes'
  tag: string
  body: string
  url: string
}): Promise<void> {
  if (!payload.tag) return
  await sendPushNotice({
    type: payload.type,
    tag: payload.tag,
    title: 'Our Little Home',
    body: payload.body,
    url: payload.url,
    renotify: false,
    replace: true,
    keepDeletedSkip: true,
  })
}

/** Closes any active local OS/browser notification matching `tag` directly via the active Service Worker registration. */
export async function dismissLocalNotification(tag: string): Promise<void> {
  if (!tag || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  try {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`
    const reg =
      (await navigator.serviceWorker.getRegistration(swUrl)) ??
      (await navigator.serviceWorker.getRegistration())
    if (reg && typeof reg.getNotifications === 'function') {
      const list = await reg.getNotifications()
      for (const n of list) {
        const dataObj = n.data as { tag?: unknown; takenBack?: unknown } | null
        const dataTag = dataObj && typeof dataObj.tag === 'string' ? dataObj.tag : ''
        if (n.tag === tag || dataTag === tag) {
          if (dataObj?.takenBack === true) continue
          n.close()
        }
      }
    }
    const target = reg?.active ?? navigator.serviceWorker.controller
    target?.postMessage({ action: 'dismiss', tag })
  } catch {
    // Ignore when service worker is unavailable or unsupported.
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
