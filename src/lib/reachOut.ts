import { todayIn } from './time'

export type FeelingType =
  | 'hug'
  | 'miss-you'
  | 'proud-of-you'
  | 'thinking-of-you'
  | 'good-luck'
  | 'kiss'
  | 'call-me'

export interface FeelingButtonMeta {
  type: FeelingType
  emoji: string
  label: string
  sentPhrase: string
  receivedPhrase: string
  overlayTheme: 'blush' | 'lavender' | 'butter' | 'sky' | 'mint' | 'peach'
  particles: string[]
}

export const FEELING_BUTTONS: readonly FeelingButtonMeta[] = [
  {
    type: 'hug',
    emoji: '🤗',
    label: 'Hug',
    sentPhrase: 'a hug',
    receivedPhrase: 'sent you a big hug',
    overlayTheme: 'blush',
    particles: ['🤗', '💗', '✨', '☁️'],
  },
  {
    type: 'miss-you',
    emoji: '💗',
    label: 'Miss you',
    sentPhrase: 'a "miss you"',
    receivedPhrase: 'is missing you right now',
    overlayTheme: 'blush',
    particles: ['💗', '🌸', '✨', '💭'],
  },
  {
    type: 'proud-of-you',
    emoji: '🌟',
    label: 'Proud of you',
    sentPhrase: 'a "proud of you"',
    receivedPhrase: 'is so proud of you',
    overlayTheme: 'butter',
    particles: ['🌟', '✨', '🎉', '💛'],
  },
  {
    type: 'thinking-of-you',
    emoji: '💭',
    label: 'Thinking of you',
    sentPhrase: 'a "thinking of you"',
    receivedPhrase: 'is thinking of you',
    overlayTheme: 'lavender',
    particles: ['💭', '☁️', '✨', '🌷'],
  },
  {
    type: 'good-luck',
    emoji: '🍀',
    label: 'Good luck',
    sentPhrase: 'good luck',
    receivedPhrase: 'sent you good luck',
    overlayTheme: 'mint',
    particles: ['🍀', '✨', '🌱', '⭐'],
  },
  {
    type: 'kiss',
    emoji: '💋',
    label: 'Kiss',
    sentPhrase: 'a kiss',
    receivedPhrase: 'sent you a little kiss',
    overlayTheme: 'peach',
    particles: ['💋', '💗', '✨', '🌸'],
  },
  {
    type: 'call-me',
    emoji: '📞',
    label: 'Call me',
    sentPhrase: 'a "call me"',
    receivedPhrase: 'would love to hear your voice',
    overlayTheme: 'sky',
    particles: ['📞', '☁️', '✨', '💬'],
  },
]

const FEELING_MAP = new Map<string, FeelingButtonMeta>(FEELING_BUTTONS.map((f) => [f.type, f]))

export function feelingMetaFor(type: string): FeelingButtonMeta | null {
  return FEELING_MAP.get(type) ?? null
}

export interface PromisePreset {
  title: string
  description: string
}

export const PROMISE_PRESETS: readonly PromisePreset[] = [
  { title: 'One free hug', description: 'Redeemable anytime, no questions asked.' },
  { title: 'You pick the movie', description: 'Your choice for our next cosy watch.' },
  { title: 'A long cosy call', description: 'Phone on do-not-disturb, just us talking.' },
  { title: 'A playlist made for you', description: 'Songs that remind me of you, tucked into one cosy list.' },
  { title: 'Sweet treat on me', description: 'Your favourite dessert or warm drink, whenever you say the word.' },
  { title: 'A sweet walk together', description: 'Slow pace, warm drinks, nowhere to rush.' },
]

export type StationeryTheme = 'cream' | 'blush' | 'lavender' | 'butter' | 'sky' | 'mint' | 'pet'

export interface StationeryMeta {
  id: StationeryTheme
  label: string
  className: string
}

export const STATIONERY_THEMES: readonly StationeryMeta[] = [
  { id: 'cream', label: 'Warm cream', className: 'stationery-cream' },
  { id: 'blush', label: 'Soft blush', className: 'stationery-blush' },
  { id: 'lavender', label: 'Lavender mist', className: 'stationery-lavender' },
  { id: 'butter', label: 'Butter note', className: 'stationery-butter' },
  { id: 'sky', label: 'Calm sky', className: 'stationery-sky' },
  { id: 'mint', label: 'Mint garden', className: 'stationery-mint' },
  { id: 'pet', label: 'Puppy paper', className: 'stationery-pet' },
]

export function stationeryLabelFor(theme: StationeryMeta, petName?: string | null): string {
  if (theme.id === 'pet') {
    const cleaned = petName?.trim()
    if (cleaned) return `${cleaned}'s paper`
  }
  return theme.label
}

export function stationeryClassFor(theme: string | null | undefined): string {
  const found = STATIONERY_THEMES.find((t) => t.id === theme)
  return found ? found.className : 'stationery-cream'
}

export interface FeelingRow {
  id: string
  created_at: string
  from_id: string
  to_id: string
  type: string
  seen_at: string | null
}

export interface PromiseRow {
  id: string
  created_at: string
  from_id: string
  to_id: string
  title: string
  description: string | null
  expires_at: string | null
  redeemed_at: string | null
}

export interface LetterRow {
  id: string
  created_at: string
  from_id: string
  to_id: string
  body: string
  photo_path: string | null
  stationery: StationeryTheme
  deliver_at: string
  opened_at: string | null
}

export interface UpcomingLetterRow {
  id: string
  from_id: string
  deliver_at: string
}

export interface VoiceNoteRow {
  id: string
  created_at: string
  from_id: string
  to_id: string
  storage_path: string
  duration_s: number
  caption: string | null
  favorited: boolean
}

export const MAX_VOICE_SECONDS = 60
export const MAX_VOICE_BYTES = 10 * 1024 * 1024

export function isPromiseExpired(
  p: Pick<PromiseRow, 'expires_at' | 'redeemed_at'>,
  now: Date = new Date(),
): boolean {
  if (p.redeemed_at || !p.expires_at) return false
  const expMs = Date.parse(p.expires_at)
  return Number.isFinite(expMs) && expMs <= now.getTime()
}

export interface DeliveryPreset {
  id: string
  label: string
  iso: string
  hint: string
}

export interface LocalDateTime {
  date: string // YYYY-MM-DD
  hour: number // 0..23
  minute: number // 0..59
}

/** Converts a local calendar date + wall-clock time in `timeZone` into a UTC Date. */
export function zonedWallClockToDate(dateStr: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const guessUtc = Date.UTC(y, m - 1, d, hour, minute, 0, 0)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(guessUtc))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const seenHour = get('hour') % 24
  const seenUtc = Date.UTC(get('year'), get('month') - 1, get('day'), seenHour, get('minute'), 0, 0)
  const offsetMs = seenUtc - guessUtc
  return new Date(guessUtc - offsetMs)
}

function addCalendarDays(dateStr: string, days: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + days * 86_400_000
  return new Date(ms).toISOString().slice(0, 10)
}

/** Returns local calendar date and wall-clock hour/minute in `timeZone`. */
export function localClockParts(
  timeZone: string,
  now: Date = new Date(),
): LocalDateTime & { year: number; month: number; day: number } {
  const tz = timeZone || 'UTC'
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const year = get('year')
  const month = get('month')
  const day = get('day')
  const hour = get('hour') % 24
  const minute = get('minute')
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return { date, year, month, day, hour, minute }
}

/** Earliest selectable 5-minute delivery slot strictly after `now` in `timeZone`. */
export function earliestCustomDelivery(timeZone: string, now: Date = new Date()): LocalDateTime {
  const cur = localClockParts(timeZone, now)
  const totalMin = cur.hour * 60 + cur.minute
  const nextSlot = Math.floor(totalMin / 5) * 5 + 5
  if (nextSlot >= 24 * 60) {
    return { date: addCalendarDays(cur.date, 1), hour: 0, minute: 0 }
  }
  return {
    date: cur.date,
    hour: Math.floor(nextSlot / 60),
    minute: nextSlot % 60,
  }
}

/** Returns true if `candidate` in `timeZone` is at or before `now`. */
export function isPastDateTime(candidate: LocalDateTime, timeZone: string, now: Date = new Date()): boolean {
  const dt = zonedWallClockToDate(candidate.date, candidate.hour, candidate.minute, timeZone || 'UTC')
  return dt.getTime() <= now.getTime()
}

/** Ensures a selected date/time is strictly in the future by bumping to `earliestCustomDelivery` if past. */
export function clampToFutureDateTime(
  candidate: LocalDateTime,
  timeZone: string,
  now: Date = new Date(),
): LocalDateTime {
  return isPastDateTime(candidate, timeZone, now) ? earliestCustomDelivery(timeZone, now) : candidate
}

export function letterDeliveryPresets(timeZone: string, now: Date = new Date()): DeliveryPreset[] {
  const laterToday = new Date(now.getTime() + 3 * 3_600_000)

  const todayStr = todayIn(timeZone, now)
  const tomorrowStr = addCalendarDays(todayStr, 1)
  const tomorrowMorning = zonedWallClockToDate(tomorrowStr, 9, 0, timeZone)

  // Next Saturday at 10:00 local time (if today is Saturday and 10:00 already passed, pick next week's Saturday).
  const dayOfWeek = new Date(`${todayStr}T00:00:00Z`).getUTCDay() // 0 = Sun, 6 = Sat
  let daysToSat = (6 - dayOfWeek + 7) % 7
  let weekendDate = zonedWallClockToDate(addCalendarDays(todayStr, daysToSat), 10, 0, timeZone)
  if (weekendDate.getTime() <= now.getTime() + 30 * 60_000) {
    daysToSat = daysToSat === 0 ? 7 : daysToSat + 7
    weekendDate = zonedWallClockToDate(addCalendarDays(todayStr, daysToSat), 10, 0, timeZone)
  }

  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

  return [
    {
      id: 'later-today',
      label: 'Later today',
      iso: laterToday.toISOString(),
      hint: `+3 hours (${timeFmt.format(laterToday)})`,
    },
    {
      id: 'tomorrow-morning',
      label: 'Tomorrow morning',
      iso: tomorrowMorning.toISOString(),
      hint: `9:00 (${timeFmt.format(tomorrowMorning)})`,
    },
    {
      id: 'this-weekend',
      label: 'This weekend',
      iso: weekendDate.toISOString(),
      hint: `Sat 10:00 (${timeFmt.format(weekendDate)})`,
    },
  ]
}

export function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function voiceExtensionFor(mimeType: string): string {
  const lower = mimeType.toLowerCase()
  if (lower.includes('mp4') || lower.includes('aac') || lower.includes('m4a')) return 'm4a'
  if (lower.includes('ogg')) return 'ogg'
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3'
  if (lower.includes('wav')) return 'wav'
  return 'webm'
}

export function pickVoiceMimeType(
  isTypeSupported?: (mime: string) => boolean,
): { mimeType: string; extension: string } {
  if (!isTypeSupported) return { mimeType: '', extension: 'webm' }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  for (const mime of candidates) {
    try {
      if (isTypeSupported(mime)) {
        return { mimeType: mime, extension: voiceExtensionFor(mime) }
      }
    } catch {
      // ignore unsupported check errors
    }
  }
  return { mimeType: '', extension: 'webm' }
}
