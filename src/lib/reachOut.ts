import { rand } from './rand'
import { todayIn } from './time'
import { DEFAULT_PET_NAME } from './usePetName'

export type FeelingType =
  | 'hug'
  | 'miss-you'
  | 'proud-of-you'
  | 'thinking-of-you'
  | 'good-luck'
  | 'kiss'
  | 'call-me'
  | 'flower'
  | 'forehead_kiss'
  | 'cuddle'
  | 'i_love_you'
  | 'good_morning'
  | 'goodnight_kiss'
  | 'so_cute'
  | 'come_here'
  | 'im_sorry'
  | 'holding_you'
  | 'save_dance'
  | 'custom'

export interface FlowerOption {
  id: string
  emoji: string
  label: string
  articleLabel: string
}

export const FLOWER_OPTIONS: readonly FlowerOption[] = [
  { id: 'bouquet', emoji: '💐', label: 'Bouquet', articleLabel: 'a bouquet' },
  { id: 'blossom', emoji: '🌸', label: 'Blossom', articleLabel: 'a cherry blossom' },
  { id: 'white-flower', emoji: '💮', label: 'Sweet bloom', articleLabel: 'a sweet bloom' },
  { id: 'lotus', emoji: '🪷', label: 'Lotus', articleLabel: 'a lotus' },
  { id: 'rose', emoji: '🌹', label: 'Rose', articleLabel: 'a rose' },
  { id: 'sunflower', emoji: '🌻', label: 'Sunflower', articleLabel: 'a sunflower' },
  { id: 'daisy', emoji: '🌼', label: 'Daisy', articleLabel: 'a daisy' },
  { id: 'tulip', emoji: '🌷', label: 'Tulip', articleLabel: 'a tulip' },
]

export function flowerOptionFor(item?: string | null): FlowerOption | null {
  if (!item) return null
  const trimmed = item.trim()
  if (!trimmed) return null
  return FLOWER_OPTIONS.find((f) => f.id === trimmed || f.emoji === trimmed) ?? null
}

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
    label: 'Warm hug',
    sentPhrase: 'a hug',
    receivedPhrase: 'sent you a tight warm hug',
    overlayTheme: 'blush',
    particles: ['🤗', '💗', '✨', '💞'],
  },
  {
    type: 'miss-you',
    emoji: '🥺',
    label: 'Miss you',
    sentPhrase: 'a "miss you"',
    receivedPhrase: 'is missing you right now',
    overlayTheme: 'blush',
    particles: ['💓', '🌸', '🥹', '💭'],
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
    particles: ['💭', '💌', '✨', '🌷'],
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
    emoji: '😘',
    label: 'Sweet kiss',
    sentPhrase: 'a kiss',
    receivedPhrase: 'sent you a little kiss',
    overlayTheme: 'peach',
    particles: ['💋', '💗', '💝', '🌸'],
  },
  {
    type: 'call-me',
    emoji: '📞',
    label: 'Call me',
    sentPhrase: 'a "call me"',
    receivedPhrase: 'would love to hear your voice',
    overlayTheme: 'sky',
    particles: ['📞', '☁️', '👋', '💬'],
  },
  {
    type: 'flower',
    emoji: '💐',
    label: 'Flower',
    sentPhrase: 'a flower',
    receivedPhrase: 'picked a flower for you',
    overlayTheme: 'blush',
    particles: ['💐', '🌹', '🪷', '🌻'],
  },
  // R-04: romantic feelings (unique emojis, save_dance retired to legacy fallback)
  {
    type: 'forehead_kiss',
    emoji: '😚',
    label: 'Forehead kiss',
    sentPhrase: 'a forehead kiss',
    receivedPhrase: 'left a soft kiss on your forehead',
    overlayTheme: 'peach',
    particles: ['😚', '💋', '💗', '✨'],
  },
  {
    type: 'cuddle',
    emoji: '🧸',
    label: 'Cuddle',
    sentPhrase: 'a cuddle',
    receivedPhrase: 'wrapped you in a cozy cuddle',
    overlayTheme: 'blush',
    particles: ['🧸', '💗', '☁️', '✨'],
  },
  {
    type: 'i_love_you',
    emoji: '❤️',
    label: 'I love you',
    sentPhrase: 'an "I love you"',
    receivedPhrase: 'whispered "I love you"',
    overlayTheme: 'blush',
    particles: ['❤️', '💗', '💞', '✨'],
  },
  {
    type: 'good_morning',
    emoji: '☀️',
    label: 'Good morning',
    sentPhrase: 'a good morning',
    receivedPhrase: 'said good morning, love',
    overlayTheme: 'butter',
    particles: ['☀️', '🌼', '💛', '✨'],
  },
  {
    type: 'goodnight_kiss',
    emoji: '🌙',
    label: 'Goodnight kiss',
    sentPhrase: 'a goodnight kiss',
    receivedPhrase: 'sent a sleepy goodnight kiss',
    overlayTheme: 'lavender',
    particles: ['🌙', '✨', '💋', '💫'],
  },
  {
    type: 'so_cute',
    emoji: '🥰',
    label: "You're so cute",
    sentPhrase: "a \"you're so cute\"",
    receivedPhrase: "can't stop thinking how cute you are",
    overlayTheme: 'peach',
    particles: ['🥰', '💗', '🌸', '✨'],
  },
  {
    type: 'come_here',
    emoji: '🫶',
    label: 'Come here',
    sentPhrase: 'a "come here"',
    receivedPhrase: 'is pulling you close',
    overlayTheme: 'blush',
    particles: ['🫶', '💞', '💗', '✨'],
  },
  {
    type: 'im_sorry',
    emoji: '🤍',
    label: "I'm sorry",
    sentPhrase: "a gentle \"I'm sorry\"",
    receivedPhrase: 'sent a gentle sorry with a soft heart',
    overlayTheme: 'sky',
    particles: ['🤍', '🕊️', '☁️', '💗'],
  },
  {
    type: 'holding_you',
    emoji: '🫂',
    label: 'Holding you',
    sentPhrase: 'a warm hold',
    receivedPhrase: 'is holding you tight',
    overlayTheme: 'blush',
    particles: ['🫂', '💞', '💗', '✨'],
  },
  {
    type: 'custom',
    emoji: '💌',
    label: 'Custom',
    sentPhrase: 'a little heart note',
    receivedPhrase: 'sent you something sweet',
    overlayTheme: 'blush',
    particles: ['💗', '✨', '💞', '🌸'],
  },
]

const LEGACY_FEELINGS: readonly FeelingButtonMeta[] = [
  {
    type: 'save_dance',
    emoji: '💃',
    label: 'Save me a dance',
    sentPhrase: 'a dance invite',
    receivedPhrase: 'wants you to save the next dance',
    overlayTheme: 'lavender',
    particles: ['💃', '🎶', '✨', '💗'],
  },
]

const FEELING_MAP = new Map<string, FeelingButtonMeta>(
  [...FEELING_BUTTONS, ...LEGACY_FEELINGS].map((f) => [f.type, f]),
)

export interface FeelingPickerOption {
  id: string
  type: FeelingType
  emoji: string
  label: string
  bigHug?: boolean
}

export const BIG_HUG_EMOJI = '💞'

export const HUG_OPTIONS: readonly FeelingPickerOption[] = [
  { id: 'hug', type: 'hug', emoji: '🤗', label: 'Warm hug' },
  { id: 'big-hug', type: 'hug', emoji: BIG_HUG_EMOJI, label: 'Big squeeze', bigHug: true },
  { id: 'cuddle', type: 'cuddle', emoji: '🧸', label: 'Cuddle' },
  { id: 'holding_you', type: 'holding_you', emoji: '🫂', label: 'Holding you' },
  { id: 'come_here', type: 'come_here', emoji: '🫶', label: 'Come here' },
]

export const KISS_OPTIONS: readonly FeelingPickerOption[] = [
  { id: 'kiss', type: 'kiss', emoji: '😘', label: 'Sweet kiss' },
  { id: 'forehead_kiss', type: 'forehead_kiss', emoji: '😚', label: 'Forehead kiss' },
  { id: 'goodnight_kiss', type: 'goodnight_kiss', emoji: '🌙', label: 'Goodnight kiss' },
]

export type FeelingPickerKind = 'hug' | 'kiss' | 'flower'

export interface FeelingTileMeta {
  id: string
  type: FeelingType
  emoji: string
  label: string
  subtitle?: string
  picker?: FeelingPickerKind
}

export const FEELING_TILES: readonly FeelingTileMeta[] = [
  { id: 'hug', type: 'hug', emoji: '🤗', label: 'Hug', subtitle: 'Pick a hug', picker: 'hug' },
  { id: 'kiss', type: 'kiss', emoji: '😘', label: 'Kiss', subtitle: 'Pick a kiss', picker: 'kiss' },
  { id: 'flower', type: 'flower', emoji: '💐', label: 'Flower', subtitle: 'Pick a bloom', picker: 'flower' },
  { id: 'i_love_you', type: 'i_love_you', emoji: '❤️', label: 'I love you' },
  { id: 'miss-you', type: 'miss-you', emoji: '🥺', label: 'Miss you' },
  { id: 'thinking-of-you', type: 'thinking-of-you', emoji: '💭', label: 'Thinking of you' },
  { id: 'so_cute', type: 'so_cute', emoji: '🥰', label: "You're so cute" },
  { id: 'proud-of-you', type: 'proud-of-you', emoji: '🌟', label: 'Proud of you' },
  { id: 'good-luck', type: 'good-luck', emoji: '🍀', label: 'Good luck' },
  { id: 'good_morning', type: 'good_morning', emoji: '☀️', label: 'Good morning' },
  { id: 'call-me', type: 'call-me', emoji: '📞', label: 'Call me' },
  { id: 'im_sorry', type: 'im_sorry', emoji: '🤍', label: "I'm sorry" },
]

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
  { title: 'Sweet treat on me', description: 'Your favorite dessert or warm drink, whenever you say the word.' },
  { title: 'A sweet walk together', description: 'Slow pace, warm drinks, nowhere to rush.' },
]

export type StationeryTheme =
  | 'cream'
  | 'blush'
  | 'lavender'
  | 'butter'
  | 'sky'
  | 'mint'
  | 'pet'
  | 'pressed'
  | 'starry'
  | 'notebook'
  | 'airmail'

export type OpenWhenKey =
  | 'miss_me'
  | 'sad'
  | 'cant_sleep'
  | 'bad_day'
  | 'happy'
  | 'angry_at_me'
  | 'need_a_laugh'
  | 'proud'
  | 'custom'

export type WaxColor = 'rose' | 'gold' | 'plum' | 'sage' | 'midnight' | 'cream'
export type PressedFlower = 'rose' | 'daisy' | 'lavender' | 'tulip' | 'sakura' | 'fern'
export type HandwritingFont = 'sans' | 'hand' | 'serif'

export const OPEN_WHEN_OPTIONS: ReadonlyArray<{ id: OpenWhenKey; label: string; emoji: string }> = [
  { id: 'miss_me', label: 'When you miss me', emoji: '🥺' },
  { id: 'sad', label: 'When you feel blue', emoji: '🌧️' },
  { id: 'cant_sleep', label: "When you can't sleep", emoji: '🌙' },
  { id: 'bad_day', label: 'After a rough day', emoji: '🫂' },
  { id: 'happy', label: 'When you are happy', emoji: '☀️' },
  { id: 'angry_at_me', label: 'When you are mad at me', emoji: '🤍' },
  { id: 'need_a_laugh', label: 'When you need a laugh', emoji: '😂' },
  { id: 'proud', label: 'When you did something hard', emoji: '🌟' },
  { id: 'custom', label: 'Custom moment…', emoji: '💌' },
]

export const WAX_COLORS: ReadonlyArray<{ id: WaxColor; label: string; hex: string }> = [
  { id: 'rose', label: 'Rose', hex: '#d96b86' },
  { id: 'gold', label: 'Gold', hex: '#c89b3c' },
  { id: 'plum', label: 'Plum', hex: '#7c4d7a' },
  { id: 'sage', label: 'Sage', hex: '#6f8f72' },
  { id: 'midnight', label: 'Night', hex: '#3d4070' },
  { id: 'cream', label: 'Ivory', hex: '#d8c9b8' },
]

export const PRESSED_FLOWERS: ReadonlyArray<{ id: PressedFlower; label: string; emoji: string }> = [
  { id: 'rose', label: 'Rose', emoji: '🌹' },
  { id: 'daisy', label: 'Daisy', emoji: '🌼' },
  { id: 'lavender', label: 'Lavender', emoji: '🪻' },
  { id: 'tulip', label: 'Tulip', emoji: '🌷' },
  { id: 'sakura', label: 'Blossom', emoji: '🌸' },
  { id: 'fern', label: 'Fern', emoji: '🌿' },
]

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
  { id: 'pressed', label: 'Pressed flowers', className: 'stationery-blush' },
  { id: 'starry', label: 'Starry night', className: 'stationery-lavender' },
  { id: 'notebook', label: 'Torn notebook', className: 'stationery-cream' },
  { id: 'airmail', label: 'Vintage airmail', className: 'stationery-sky' },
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
  item?: string | null
  note?: string | null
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
  fulfilled_at?: string | null
  reminded_at?: string | null
  is_request?: boolean
  fulfilled_timeline_id?: string | null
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
  open_together?: boolean
  seal_initial?: string | null
  open_when?: OpenWhenKey | null
  open_when_label?: string | null
  wax_color?: WaxColor | null
  pressed_flower?: PressedFlower | null
  handwriting_font?: HandwritingFont | null
  lipstick_mark?: boolean
}

export interface OpenWhenMetaRow {
  id: string
  from_id: string
  to_id: string
  open_when: OpenWhenKey
  open_when_label: string | null
  stationery: StationeryTheme
  wax_color: WaxColor | null
  seal_initial: string | null
  deliver_at: string
  created_at: string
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
  listened_at?: string | null
  play_count?: number
  peaks?: number[] | null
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

function tzOffsetMsAt(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(utcMs))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const seenHour = get('hour') % 24
  const seenUtc = Date.UTC(get('year'), get('month') - 1, get('day'), seenHour, get('minute'), 0, 0)
  return seenUtc - utcMs
}

/**
 * Converts a local calendar date + wall-clock time in `timeZone` into a UTC Date.
 * Uses two-pass offset convergence so spring-forward / fall-back DST transitions resolve accurately.
 */
export function zonedWallClockToDate(dateStr: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const naiveUtc = Date.UTC(y, m - 1, d, hour, minute, 0, 0)
  const pass1 = naiveUtc - tzOffsetMsAt(naiveUtc, timeZone)
  const pass2 = naiveUtc - tzOffsetMsAt(pass1, timeZone)
  return new Date(pass2)
}

/** Converts a YYYY-MM-DD local calendar date to the end of that local day (23:59:59) in `timeZone`. */
export function endOfLocalDayToIso(dateStr: string, timeZone: string): string {
  const dt = zonedWallClockToDate(dateStr, 23, 59, timeZone || 'UTC')
  return new Date(dt.getTime() + 59_000).toISOString()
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

export interface QuietHoursWindow {
  enabled: boolean
  start: string
  end: string
}

function parseClockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

/**
 * If `candidate` lands inside `quietHours` in `timeZone`, gently snaps it to the end of quiet hours
 * (the next morning wake time) so delayed letters don't ping during sleepy hours.
 */
export function snapOutOfQuietHours(
  candidate: Date,
  timeZone: string,
  quietHours?: QuietHoursWindow | null,
): { date: Date; snapped: boolean } {
  if (!quietHours?.enabled) return { date: candidate, snapped: false }
  const startMin = parseClockMinutes(quietHours.start)
  const endMin = parseClockMinutes(quietHours.end)
  if (startMin === endMin) return { date: candidate, snapped: false }

  const local = localClockParts(timeZone, candidate)
  const curMin = local.hour * 60 + local.minute
  const inQuiet = startMin < endMin ? curMin >= startMin && curMin < endMin : curMin >= startMin || curMin < endMin
  if (!inQuiet) return { date: candidate, snapped: false }

  const endHour = Math.floor(endMin / 60)
  const endMinute = endMin % 60
  const targetDate = startMin > endMin && curMin >= startMin ? addCalendarDays(local.date, 1) : local.date
  return {
    date: zonedWallClockToDate(targetDate, endHour, endMinute, timeZone),
    snapped: true,
  }
}

export function letterDeliveryPresets(
  timeZone: string,
  now: Date = new Date(),
  quietHours?: QuietHoursWindow | null,
): DeliveryPreset[] {
  const rawLater = new Date(now.getTime() + 3 * 3_600_000)
  const laterCheck = snapOutOfQuietHours(rawLater, timeZone, quietHours)
  const laterToday = laterCheck.date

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
      label: laterCheck.snapped ? 'After sleepy hours' : 'Later today',
      iso: laterToday.toISOString(),
      hint: laterCheck.snapped
        ? `shhh, sleepy hours — held until ${timeFmt.format(laterToday)}`
        : `+3 hours (${timeFmt.format(laterToday)})`,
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

/** Deterministic pseudo-waveform heights (0.25..1.0) seeded by a voice note ID. */
export function waveformBarsFor(id: string, count = 24): number[] {
  let seed = 0
  for (let i = 0; i < id.length; i += 1) {
    seed = (seed * 31 + id.charCodeAt(i)) % 100_000
  }
  const bars: number[] = []
  for (let i = 0; i < count; i += 1) {
    const r = rand(seed + i * 7, i + 3)
    const envelope = Math.sin(((i + 0.5) / count) * Math.PI)
    const h = 0.25 + (0.35 + 0.4 * envelope) * r
    bars.push(Math.round(h * 100) / 100)
  }
  return bars
}

export type BiscuitEmptyKind = 'mailbox' | 'promises' | 'voice' | 'feelings' | 'bell'

const BISCUIT_EMPTY_COPY: Record<BiscuitEmptyKind, readonly string[]> = {
  mailbox: [
    '{pet} sniffed the mailbox… nothing yet 🐾',
    'The mailbox is quiet — tuck a little letter inside whenever you like 💌',
    'No envelopes just yet, {pet} is keeping watch by the postbox 🐾',
  ],
  promises: [
    '{pet} checked the coupon jar — still empty 🐾',
    'No little promises yet — write a sweet ticket to redeem anytime 🎟️',
    'The ticket box is waiting for your first cozy promise 🐾',
  ],
  voice: [
    '{pet} tilted an ear at the drawer… all quiet so far 🐾',
    'No voice notes yet — leave a tiny hello in your own voice 🎙️',
    'The cassette drawer is cozy and waiting for your first clip 🐾',
  ],
  feelings: [
    '{pet} is waiting to deliver your first little heart 🐾',
    'Tap any button above to send a tiny burst of warmth 💗',
    'Quiet for now — send a hug and watch {pet} trot over 🐾',
  ],
  bell: [
    'All caught up — {pet} is taking a little nap 🐾',
    'Nothing waiting right now, just quiet skies ☁️',
    '{pet} checked every corner — all quiet for now 🐾',
  ],
}

/** Returns a deterministic rotating pet-voiced empty-state line (seeded by calendar day). */
export function biscuitEmptyCopy(kind: BiscuitEmptyKind, seed = 0, petName?: string | null): string {
  const list = BISCUIT_EMPTY_COPY[kind]
  const idx = Math.floor(rand(seed + kind.length * 13, 5) * list.length)
  const line = list[idx] ?? list[0]
  const live = petName?.trim() || DEFAULT_PET_NAME
  return line.replaceAll('{pet}', live)
}

export function isBigHug(feeling: { type: string; item?: string | null }): boolean {
  return feeling.type === 'hug' && feeling.item === 'big-hug'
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
  const candidates = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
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
