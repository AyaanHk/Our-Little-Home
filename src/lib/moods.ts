import { orbFill, type OrbShape } from './orb'

export type Face = 'smile' | 'excited' | 'content' | 'cozy' | 'loved' | 'sleepy' | 'sad' | 'wobbly'

export interface MoodDef {
  color: string
  label: string
  face: Face
}

/** Each mood is a colour + a word + a face, so meaning never relies on colour alone. */
export const MOODS: MoodDef[] = [
  { color: 'butter', label: 'Sunny', face: 'smile' },
  { color: 'mint', label: 'Fresh', face: 'excited' },
  { color: 'sky', label: 'Calm', face: 'content' },
  { color: 'peach', label: 'Cozy', face: 'cozy' },
  { color: 'blush', label: 'Loved', face: 'loved' },
  { color: 'lavender', label: 'Sleepy', face: 'sleepy' },
  { color: 'periwinkle', label: 'Blue', face: 'sad' },
  { color: 'rose', label: 'Wobbly', face: 'wobbly' },
  { color: 'flirty', label: 'Flirty', face: 'loved' },
  { color: 'missing_you', label: 'Missing you', face: 'sad' },
  { color: 'butterflies', label: 'Butterflies', face: 'excited' },
  { color: 'needy', label: 'Needy (cuddles)', face: 'cozy' },
]

export const LOVE_TANK_OPTIONS = [
  { id: 'words', emoji: '💌', label: 'Sweet words' },
  { id: 'time', emoji: '🕰️', label: 'Time together' },
  { id: 'touch', emoji: '🫂', label: 'Hugs & touch' },
  { id: 'help', emoji: '🤲', label: 'A helping hand' },
  { id: 'gifts', emoji: '🎀', label: 'Little gifts' },
] as const

export type LoveTankId = (typeof LOVE_TANK_OPTIONS)[number]['id']

export function moodFor(color?: string | null): MoodDef | null {
  if (!color) return null
  const c = color.trim().toLowerCase()
  return MOODS.find((m) => m.color === c) ?? null
}

export const SHAPE_CHOICES: { id: OrbShape; label: string }[] = [
  { id: 'round', label: 'Blob' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'flower', label: 'Flower' },
  { id: 'star', label: 'Star' },
  { id: 'heart', label: 'Heart' },
]

export type WeatherId = 'sunny' | 'partly-cloudy' | 'cloudy' | 'rainy' | 'stormy' | 'rainbow' | 'snowy'

export interface WeatherDef {
  id: WeatherId
  emoji: string
  label: string
}

export const WEATHER: WeatherDef[] = [
  { id: 'sunny', emoji: '☀️', label: 'Sunny' },
  { id: 'partly-cloudy', emoji: '⛅', label: 'Partly cloudy' },
  { id: 'cloudy', emoji: '☁️', label: 'Cloudy' },
  { id: 'rainy', emoji: '🌧️', label: 'Rainy' },
  { id: 'stormy', emoji: '⛈️', label: 'Stormy' },
  { id: 'rainbow', emoji: '🌈', label: 'Rainbow' },
  { id: 'snowy', emoji: '❄️', label: 'Snowy' },
]

export function weatherFor(id?: string | null): WeatherDef | null {
  if (!id) return null
  const k = id.trim().toLowerCase()
  return WEATHER.find((w) => w.id === k) ?? null
}

const GROUP: Record<Exclude<WeatherId, 'rainbow'>, string> = {
  sunny: 'bright',
  'partly-cloudy': 'soft',
  cloudy: 'grey',
  rainy: 'wet',
  stormy: 'storm',
  snowy: 'snow',
}

// Keys are the two group names sorted alphabetically, joined with '+'.
const FORECASTS: Record<string, string> = {
  'bright+bright': 'Sunny with a chance of cuddles',
  'bright+soft': 'Mostly sunny with a few fluffy clouds',
  'bright+grey': 'Sunshine and clouds taking turns',
  'bright+wet': 'Sunshine and showers, rainbow likely',
  'bright+storm': 'Sunny on one side and thunder on the other, stay close',
  'bright+snow': 'Sparkly sunshine over a dusting of snow',
  'soft+soft': 'Partly cloudy with gentle breezes',
  'grey+soft': 'Cloudy with a soft glow',
  'soft+wet': 'Light drizzle with sunny spells',
  'soft+storm': 'Clouds rolling in, keep a hug and an umbrella ready',
  'snow+soft': 'Cloudy with a flurry of snow',
  'grey+grey': 'Cloudy with a chance of blankets',
  'grey+wet': 'Drizzly and cozy, tea weather',
  'grey+storm': 'Grey skies and rumbles, extra snuggles forecast',
  'grey+snow': 'Snowy and grey, hot chocolate advised',
  'wet+wet': 'Rainy with a chance of pillow forts',
  'storm+wet': 'Stormy with heavy showers, shelter together',
  'snow+wet': 'Wintry mix, warm socks recommended',
  'storm+storm': 'Thunder on both sides, gentle voices and soft landings',
  'snow+storm': 'Snowstorm warning, big hugs advised',
  'snow+snow': 'Snowy with a chance of snuggles',
}

/** "Forecast for the two of us": symmetric for every weather pair. */
export function forecastFor(a?: string | null, b?: string | null): string {
  const wa = weatherFor(a)
  const wb = weatherFor(b)
  if (!wa && !wb) return 'The sky is waiting for you both ☁️'
  if (!wa || !wb) return 'One sky is still a surprise. Waiting for the other one…'
  if (wa.id === 'rainbow' && wb.id === 'rainbow') return 'Double rainbow, all the way'
  if (wa.id === 'rainbow' || wb.id === 'rainbow') return 'A rainbow is on its way'
  const key = [GROUP[wa.id], GROUP[wb.id]].sort().join('+')
  return FORECASTS[key] ?? 'Mixed skies with a chance of cuddles'
}

export interface MoodRow {
  author_id: string
  day: string
  weather: string | null
}

export interface HistoryCell {
  day: string
  mine: string | null
  theirs: string | null
  future: boolean
}

const DAY_MS = 86_400_000

/** Builds a weeks x 7 calendar grid (Monday-first, oldest week first, last row containing `today`). */
export function buildHistory(rows: MoodRow[], meId: string, today: string, weeks = 8): HistoryCell[][] {
  const byDay = new Map<string, { mine: string | null; theirs: string | null }>()
  for (const r of rows) {
    if (!r.weather) continue
    const entry = byDay.get(r.day) ?? { mine: null, theirs: null }
    if (r.author_id === meId) entry.mine = r.weather
    else entry.theirs = r.weather
    byDay.set(r.day, entry)
  }

  const todayMs = Date.parse(`${today}T00:00:00Z`)
  const offset = (new Date(todayMs).getUTCDay() + 6) % 7 // Mon = 0 .. Sun = 6
  const thisMondayMs = todayMs - offset * DAY_MS
  const startMs = thisMondayMs - (weeks - 1) * 7 * DAY_MS

  const grid: HistoryCell[][] = []
  for (let w = 0; w < weeks; w++) {
    const row: HistoryCell[] = []
    for (let i = 0; i < 7; i++) {
      const day = new Date(startMs + (w * 7 + i) * DAY_MS).toISOString().slice(0, 10)
      const found = byDay.get(day)
      row.push({
        day,
        mine: found?.mine ?? null,
        theirs: found?.theirs ?? null,
        future: day > today,
      })
    }
    grid.push(row)
  }
  return grid
}

/** Single source of truth for battery thresholds and slider defaults (0–30 low, 31–65 mid, 66–100 high). */
export const BATTERY_LOW_MAX = 30
export const BATTERY_MID_MAX = 65
export const BATTERY_DEFAULT = 50
export const BATTERY_STEP = 1

export function batteryInfo(value: number): { label: string; level: 'low' | 'mid' | 'high' } {
  if (value <= BATTERY_LOW_MAX) return { label: 'Running low', level: 'low' }
  if (value <= BATTERY_MID_MAX) return { label: 'Half charged', level: 'mid' }
  return { label: 'Plenty of energy', level: 'high' }
}

/** Accessible label for a person's mood orb, naming the mood word when set and staying accurate for weather-only rows. */
export function orbAriaLabel(name: string, color?: string | null): string {
  const def = moodFor(color)
  if (def) return `${name}'s mood today: ${def.label}`
  if (orbFill(color)) return `${name}'s mood today`
  return `${name} hasn't set a mood today`
}
