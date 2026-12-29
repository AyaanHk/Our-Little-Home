import { moodFor, weatherFor, type WeatherId } from './moods'

export interface PetState {
  id: string
  species: string
  name: string
  fullness: number
  happiness: number
  sleepiness: number
  level: number
  xp: number
  last_fed_at: string | null
  last_pet_at: string | null
  last_played_at: string | null
  accessories: string[]
}

export interface RoomUnlock {
  id: string
  item_key: string
  unlocked_at: string
}

export interface RoomItemDef {
  key: string
  label: string
  emoji: string
  kind: 'room' | 'accessory'
  milestoneText: string
}

/**
 * All 10 automatic milestone items matching `0032_progressive_unlocks_and_themes.sql`.
 * Zero shopping UI: decorations and pet accessories unlock automatically via milestones.
 */
export const ROOM_ITEMS: readonly RoomItemDef[] = [
  { key: 'cozy_rug', label: 'Cozy rug', emoji: '🧶', kind: 'room', milestoneText: 'Confirm your first selfie' },
  { key: 'fairy_lights', label: 'Fairy lights', emoji: '✨', kind: 'room', milestoneText: '3-day streak or 200 stars' },
  { key: 'star_pillow', label: 'Star pillow', emoji: '⭐', kind: 'room', milestoneText: 'Reach pet level 2' },
  { key: 'ribbon_collar', label: 'Ribbon collar', emoji: '🎀', kind: 'accessory', milestoneText: 'Pet level 4 or 7-day streak' },
  { key: 'window_plant', label: 'Window plant', emoji: '🪴', kind: 'room', milestoneText: 'Earn 1,000 stars' },
  { key: 'teacup_set', label: 'Teacup set', emoji: '🍵', kind: 'room', milestoneText: 'Reach a 14-day Show Up streak' },
  { key: 'flower_crown', label: 'Flower crown', emoji: '🌸', kind: 'accessory', milestoneText: 'Pet level 10 or 21-day streak' },
  { key: 'cloud_mobile', label: 'Cloud mobile', emoji: '☁️', kind: 'room', milestoneText: '45 days of us or 3,500 stars' },
  { key: 'tiny_scarf', label: 'Tiny scarf', emoji: '🧣', kind: 'accessory', milestoneText: '45-day streak or 6,000 stars' },
  { key: 'moon_lamp', label: 'Moon lamp', emoji: '🌙', kind: 'room', milestoneText: '120 days of us or 10,000 stars' },
]

export function roomItemFor(key: string): RoomItemDef | undefined {
  return ROOM_ITEMS.find((item) => item.key === key)
}

export type PetMood = 'happy' | 'cozy' | 'sleepy' | 'waiting'

export interface EffectivePetStats {
  fullness: number
  happiness: number
  sleepiness: number
  mood: PetMood
  moodLabel: string
  moodNote: string
}

const HOUR_MS = 3_600_000
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

function latestTimestampMs(values: (string | null | undefined)[]): number | null {
  let latest: number | null = null
  for (const v of values) {
    if (!v) continue
    const ms = Date.parse(v)
    if (Number.isFinite(ms) && (latest === null || ms > latest)) latest = ms
  }
  return latest
}

/**
 * Applies the same gentle time-based preview drift as `pet_settle` in `0005`:
 * - Fullness drifts 2/hr from `last_fed_at`, never below 15.
 * - Happiness drifts 1/hr from latest care timestamp, never below 25.
 * - Sleepiness rises 1/hr from latest care timestamp, never above 85.
 * The pet never dies, suffers, or guilt-trips.
 */
export function effectivePetStats(
  pet: Pick<PetState, 'fullness' | 'happiness' | 'sleepiness' | 'last_fed_at' | 'last_pet_at' | 'last_played_at'>,
  now: Date = new Date(),
): EffectivePetStats {
  const nowMs = now.getTime()

  const fedMs = pet.last_fed_at ? Date.parse(pet.last_fed_at) : Number.NaN
  const fedHours = Number.isFinite(fedMs) ? Math.max(0, (nowMs - fedMs) / HOUR_MS) : 0

  const careMs = latestTimestampMs([pet.last_fed_at, pet.last_pet_at, pet.last_played_at])
  const careHours = careMs !== null ? Math.max(0, (nowMs - careMs) / HOUR_MS) : 0

  const fullness =
    pet.last_fed_at && pet.fullness > 15
      ? clamp(Math.max(15, pet.fullness - Math.floor(2 * fedHours)), 0, 100)
      : clamp(pet.fullness, 0, 100)

  const happiness =
    careMs !== null && pet.happiness > 25
      ? clamp(Math.max(25, pet.happiness - Math.floor(careHours)), 0, 100)
      : clamp(pet.happiness, 0, 100)

  const sleepiness =
    careMs !== null && pet.sleepiness < 85
      ? clamp(Math.min(85, pet.sleepiness + Math.floor(careHours)), 0, 100)
      : clamp(pet.sleepiness, 0, 100)

  let mood: PetMood
  let moodLabel: string
  let moodNote: string
  if (sleepiness >= 70) {
    mood = 'sleepy'
    moodLabel = 'Sleepy'
    moodNote = 'Curled up for a cozy nap'
  } else if (fullness <= 25 || happiness <= 35) {
    mood = 'waiting'
    moodLabel = 'Waiting for you'
    moodNote = 'Tail ready to wag whenever you stop by'
  } else if (happiness >= 75 && fullness >= 50) {
    mood = 'happy'
    moodLabel = 'Over the moon'
    moodNote = 'Bouncing around with happy tail wags'
  } else {
    mood = 'cozy'
    moodLabel = 'Cozy'
    moodNote = 'Content and relaxing in the corner'
  }

  return { fullness, happiness, sleepiness, mood, moodLabel, moodNote }
}

export const XP_PER_LEVEL = 250

export interface XpProgress {
  level: number
  currentInLevel: number
  neededForNext: number
  pct: number
}

/** 250 XP per level, matching `award_stars()` in `0032_progressive_unlocks_and_themes.sql`. */
export function xpProgress(xp: number): XpProgress {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0))
  const level = 1 + Math.floor(safeXp / XP_PER_LEVEL)
  const currentInLevel = safeXp % XP_PER_LEVEL
  const neededForNext = XP_PER_LEVEL - currentInLevel
  const pct = Math.round((currentInLevel / XP_PER_LEVEL) * 100)
  return { level, currentInLevel, neededForNext, pct }
}

export type DayPart = 'dawn' | 'day' | 'sunset' | 'night'

/** Time-of-day window scene bucket in the viewer's IANA time zone. */
export function dayPartFor(timeZone: string, now: Date = new Date()): DayPart {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24
  if (hour >= 5 && hour < 8) return 'dawn'
  if (hour >= 8 && hour < 17) return 'day'
  if (hour >= 17 && hour < 20) return 'sunset'
  return 'night'
}

export interface WeatherWindowPref {
  enabled: boolean
  city?: string
  lat?: number
  lng?: number
}

/**
 * Safely parses a live local weather preference (off by default).
 * Accepts either a per-person `profiles.weather_window` object directly or legacy
 * `app_settings.theme_defaults` containing a nested `weather_window` object.
 */
export function parseWeatherWindowPref(input: Record<string, unknown> | null | undefined): WeatherWindowPref {
  if (!input || typeof input !== 'object') return { enabled: false }
  const raw =
    'weather_window' in input && input.weather_window && typeof input.weather_window === 'object'
      ? input.weather_window
      : input
  if (!raw || typeof raw !== 'object') return { enabled: false }
  const obj = raw as Record<string, unknown>
  const enabled = obj.enabled === true
  const city = typeof obj.city === 'string' && obj.city.trim() ? obj.city.trim().slice(0, 80) : undefined
  const lat =
    typeof obj.lat === 'number' && Number.isFinite(obj.lat) && obj.lat >= -90 && obj.lat <= 90 ? obj.lat : undefined
  const lng =
    typeof obj.lng === 'number' && Number.isFinite(obj.lng) && obj.lng >= -180 && obj.lng <= 180 ? obj.lng : undefined

  const out: WeatherWindowPref = { enabled }
  if (city !== undefined) out.city = city
  if (lat !== undefined && lng !== undefined) {
    out.lat = lat
    out.lng = lng
  }
  return out
}

/** Maps Open-Meteo WMO weather interpretation codes to the app's 7 weather IDs. */
export function mapWmoCodeToWeather(code: number): WeatherId {
  if (code === 0) return 'sunny'
  if (code === 1 || code === 2) return 'partly-cloudy'
  if (code === 3 || code === 45 || code === 48) return 'cloudy'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rainy'
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return 'snowy'
  if (code === 95 || code === 96 || code === 99) return 'stormy'
  return 'partly-cloudy'
}

/** Picks the visual weather overlay for the Season & Weather window SVG. */
export function resolveWindowWeather(
  myWeather?: string | null,
  theirWeather?: string | null,
  liveWeather?: WeatherId | null,
): WeatherId | null {
  if (liveWeather) return liveWeather
  const a = weatherFor(myWeather)?.id ?? null
  const b = weatherFor(theirWeather)?.id ?? null
  if (!a && !b) return null
  if (a === 'rainbow' || b === 'rainbow') return 'rainbow'
  if (a === 'stormy' || b === 'stormy') return 'stormy'
  if (a === 'snowy' || b === 'snowy') return 'snowy'
  if (a === 'rainy' || b === 'rainy') return 'rainy'
  if (a === 'cloudy' && b === 'cloudy') return 'cloudy'
  if (a === 'cloudy' || b === 'cloudy' || a === 'partly-cloudy' || b === 'partly-cloudy') return 'partly-cloudy'
  return 'sunny'
}

/** Formats an IANA timezone like `Asia/Karachi` into a warm sky label (`Karachi sky 🌙`). */
export function formatSkyTimezone(tz: string): string {
  const cleaned = tz.trim()
  if (!cleaned) return 'Local sky 🌙'
  const cityPart = cleaned.includes('/') ? cleaned.slice(cleaned.lastIndexOf('/') + 1) : cleaned
  const place = cityPart.replace(/_/g, ' ').trim() || 'Local'
  return `${place} sky 🌙`
}

/** Derives Biscuit's cute mood thought bubble from today's already-loaded mood orbs. */
export function petMoodBubbleText(
  petName: string,
  moods: { author_id: string; orb_color: string | null }[],
  me: { id: string; name: string },
  other?: { id: string; name: string } | null,
): string {
  const myMood = moodFor(moods.find((m) => m.author_id === me.id)?.orb_color)
  const theirMood = other ? moodFor(moods.find((m) => m.author_id === other.id)?.orb_color) : null
  if (myMood && theirMood && other) {
    return `${petName} noticed ${me.name} is feeling ${myMood.label.toLowerCase()} & ${other.name} is feeling ${theirMood.label.toLowerCase()} ☁️`
  }
  if (myMood) {
    return `${petName} noticed ${me.name} is feeling ${myMood.label.toLowerCase()} ☁️`
  }
  if (theirMood && other) {
    return `${petName} noticed ${other.name} is feeling ${theirMood.label.toLowerCase()} ☁️`
  }
  return `${petName} is wondering how you two are feeling today 🐾`
}

/** Gentle 10ms haptic tap on devices that support `navigator.vibrate`. */
export function softHaptic(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(10)
    } catch {
      // Ignore environments that block vibration.
    }
  }
}
