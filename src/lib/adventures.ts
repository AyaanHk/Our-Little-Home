export type AdventureCategory =
  | 'romantic'
  | 'date_night'
  | 'cozy'
  | 'food'
  | 'outdoors'
  | 'travel'
  | 'movies'
  | 'games'
  | 'creative'
  | 'other'

export interface AdventureCategoryDef {
  id: AdventureCategory
  label: string
  emoji: string
}

export const ADVENTURE_CATEGORIES: readonly AdventureCategoryDef[] = [
  { id: 'romantic', label: 'Romantic', emoji: '💞' },
  { id: 'date_night', label: 'Date Night', emoji: '🕯️' },
  { id: 'cozy', label: 'Cozy', emoji: '🛋️' },
  { id: 'food', label: 'Food & Treats', emoji: '🍜' },
  { id: 'outdoors', label: 'Outdoors', emoji: '🌿' },
  { id: 'travel', label: 'Mini Trip', emoji: '✈️' },
  { id: 'movies', label: 'Movies & Music', emoji: '🎬' },
  { id: 'games', label: 'Games & Play', emoji: '🎲' },
  { id: 'creative', label: 'Creative', emoji: '🎨' },
  { id: 'other', label: 'Other', emoji: '✨' },
]

export type GoalPlantType = 'sprout' | 'tulip' | 'sunflower' | 'sakura' | 'lavender' | 'cactus'

export interface GoalPlantDef {
  id: GoalPlantType
  label: string
  emoji: string
}

export const GOAL_PLANTS: readonly GoalPlantDef[] = [
  { id: 'sprout', label: 'Sprout', emoji: '🌱' },
  { id: 'tulip', label: 'Tulip', emoji: '🌷' },
  { id: 'sunflower', label: 'Sunflower', emoji: '🌻' },
  { id: 'sakura', label: 'Sakura', emoji: '🌸' },
  { id: 'lavender', label: 'Lavender', emoji: '🪻' },
  { id: 'cactus', label: 'Cactus', emoji: '🌵' },
]

export interface BucketPlaceRow {
  id: string
  created_at: string
  created_by: string | null
  title: string
  lat: number | null
  lng: number | null
  status: 'dreaming' | 'visited'
  visited_on: string | null
  note: string | null
  photo_path: string | null
}

export interface AdventureIdeaRow {
  id: string
  created_at: string
  created_by: string | null
  title: string
  category: AdventureCategory | null
  long_distance_ok: boolean
  status: 'idea' | 'done'
  done_on: string | null
  rating_a: number | null
  rating_b: number | null
  photo_path: string | null
}

export interface GoalRow {
  id: string
  created_at: string
  created_by: string | null
  title: string
  target: number
  progress: number
  plant_type: GoalPlantType | null
  stage: number
  completed_at: string | null
  auto_water?: boolean
  target_date?: string | null
  steps?: string[] | null
  last_watered_a?: string | null
  last_watered_b?: string | null
}

export interface WishlistItemRow {
  id: string
  created_at: string
  owner_id: string
  title: string
  link: string | null
  note: string | null
  occasion: string | null
  revealed: boolean
  got_it: boolean
  price_hint?: '1' | '2' | '3' | null
  fulfill_requested_by?: string | null
  fulfill_requested_at?: string | null
  fulfilled_at?: string | null
}

export interface CityPreset {
  name: string
  country: string
  lat: number
  lng: number
}

export const CITY_PRESETS: readonly CityPreset[] = [
  // Top 6 default suggested dream destinations
  { name: 'Bali', country: 'Indonesia', lat: -8.3405, lng: 115.092 },
  { name: 'Maldives', country: 'Maldives', lat: 3.2028, lng: 73.2207 },
  { name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708 },
  { name: 'Istanbul', country: 'Turkey', lat: 41.0082, lng: 28.9784 },
  { name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522 },
  { name: 'Santorini', country: 'Greece', lat: 36.3932, lng: 25.4615 },
  // More dream cities & landmarks (searchable + offline map reverse lookup)
  { name: 'Cappadocia', country: 'Turkey', lat: 38.6431, lng: 34.8289 },
  { name: 'Doha', country: 'Qatar', lat: 25.2854, lng: 51.531 },
  { name: 'London', country: 'UK', lat: 51.5072, lng: -0.1276 },
  { name: 'Amsterdam', country: 'Netherlands', lat: 52.3676, lng: 4.9041 },
  { name: 'Zurich', country: 'Switzerland', lat: 47.3769, lng: 8.5417 },
  { name: 'Swiss Alps', country: 'Switzerland', lat: 46.5422, lng: 7.9821 },
  { name: 'Prague', country: 'Czechia', lat: 50.0755, lng: 14.4378 },
  { name: 'Barcelona', country: 'Spain', lat: 41.3874, lng: 2.1686 },
  { name: 'Rome', country: 'Italy', lat: 41.9028, lng: 12.4964 },
  { name: 'Venice', country: 'Italy', lat: 45.4408, lng: 12.3155 },
  { name: 'Lisbon', country: 'Portugal', lat: 38.7223, lng: -9.1393 },
  { name: 'Reykjavik', country: 'Iceland', lat: 64.1466, lng: -21.9426 },
  { name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503 },
  { name: 'Kyoto', country: 'Japan', lat: 35.0116, lng: 135.7681 },
  { name: 'Seoul', country: 'South Korea', lat: 37.5665, lng: 126.978 },
  { name: 'Bangkok', country: 'Thailand', lat: 13.7563, lng: 100.5018 },
  { name: 'Phuket', country: 'Thailand', lat: 7.8804, lng: 98.3923 },
  { name: 'Singapore', country: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { name: 'Kuala Lumpur', country: 'Malaysia', lat: 3.139, lng: 101.6869 },
  { name: 'Mumbai', country: 'India', lat: 19.076, lng: 72.8777 },
  { name: 'Karachi', country: 'Pakistan', lat: 24.8607, lng: 67.0011 },
  { name: 'Lahore', country: 'Pakistan', lat: 31.5204, lng: 74.3587 },
  { name: 'Islamabad', country: 'Pakistan', lat: 33.6844, lng: 73.0479 },
  { name: 'Hunza', country: 'Pakistan', lat: 36.3167, lng: 74.65 },
  { name: 'Skardu', country: 'Pakistan', lat: 35.2971, lng: 75.6333 },
  { name: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357 },
  { name: 'Marrakech', country: 'Morocco', lat: 31.6295, lng: -7.9811 },
  { name: 'Seychelles', country: 'Seychelles', lat: -4.6796, lng: 55.492 },
  { name: 'Cape Town', country: 'South Africa', lat: -33.9249, lng: 18.4241 },
  { name: 'New York', country: 'USA', lat: 40.7128, lng: -74.006 },
  { name: 'Toronto', country: 'Canada', lat: 43.6532, lng: -79.3832 },
  { name: 'Vancouver', country: 'Canada', lat: 49.2827, lng: -123.1207 },
  { name: 'Mexico City', country: 'Mexico', lat: 19.4326, lng: -99.1332 },
  { name: 'Honolulu', country: 'USA', lat: 21.3069, lng: -157.8583 },
  { name: 'Rio de Janeiro', country: 'Brazil', lat: -22.9068, lng: -43.1729 },
  { name: 'Buenos Aires', country: 'Argentina', lat: -34.6037, lng: -58.3816 },
  { name: 'Bora Bora', country: 'French Polynesia', lat: -16.5004, lng: -151.7415 },
  { name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093 },
  { name: 'Auckland', country: 'New Zealand', lat: -36.8485, lng: 174.7633 },
]

interface GeoRegion {
  name: string
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

const GEO_REGIONS: readonly GeoRegion[] = [
  { name: 'Greenland', minLat: 59, maxLat: 84, minLng: -73, maxLng: -12 },
  { name: 'Northern Europe', minLat: 55, maxLat: 72, minLng: -10, maxLng: 32 },
  { name: 'Western Europe', minLat: 42, maxLat: 56, minLng: -11, maxLng: 16 },
  { name: 'Southern Europe', minLat: 35, maxLat: 45, minLng: -10, maxLng: 28 },
  { name: 'Eastern Europe', minLat: 44, maxLat: 62, minLng: 16, maxLng: 50 },
  { name: 'Middle East', minLat: 12, maxLat: 42, minLng: 32, maxLng: 62 },
  { name: 'South Asia', minLat: 5, maxLat: 37, minLng: 60, maxLng: 92 },
  { name: 'Southeast Asia', minLat: -11, maxLat: 24, minLng: 92, maxLng: 141 },
  { name: 'East Asia', minLat: 20, maxLat: 54, minLng: 92, maxLng: 148 },
  { name: 'Central Asia', minLat: 36, maxLat: 56, minLng: 50, maxLng: 92 },
  { name: 'Northern Asia', minLat: 54, maxLat: 78, minLng: 50, maxLng: 180 },
  { name: 'North Africa', minLat: 15, maxLat: 37, minLng: -18, maxLng: 36 },
  { name: 'West Africa', minLat: 0, maxLat: 20, minLng: -18, maxLng: 16 },
  { name: 'East Africa', minLat: -15, maxLat: 15, minLng: 28, maxLng: 52 },
  { name: 'Central Africa', minLat: -15, maxLat: 15, minLng: 10, maxLng: 30 },
  { name: 'Southern Africa', minLat: -36, maxLat: -15, minLng: 11, maxLng: 38 },
  { name: 'Australia & Oceania', minLat: -48, maxLat: -10, minLng: 110, maxLng: 180 },
  { name: 'North America', minLat: 24, maxLat: 72, minLng: -168, maxLng: -52 },
  { name: 'Central America & Caribbean', minLat: 7, maxLat: 25, minLng: -118, maxLng: -58 },
  { name: 'South America', minLat: -56, maxLat: 12, minLng: -84, maxLng: -34 },
]

const NEARBY_CITY_KM = 650

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/**
 * Offline reverse lookup for "Tap map to place".
 * Matches nearby curated cities within ~650 km, then falls back to geographic
 * regions or oceans so tapping anywhere on the world map yields a real name.
 */
export function nearestPlaceForCoords(
  lat: number,
  lng: number,
): { name: string; label: string; exact: boolean } {
  const cLat = clamp(lat, -90, 90)
  const cLng = clamp(lng, -180, 180)

  let best: CityPreset | null = null
  let bestKm = Infinity
  for (const city of CITY_PRESETS) {
    const d = haversineKm(cLat, cLng, city.lat, city.lng)
    if (d < bestKm) {
      bestKm = d
      best = city
    }
  }

  if (best && bestKm <= NEARBY_CITY_KM) {
    return { name: best.name, label: `${best.name}, ${best.country}`, exact: true }
  }

  for (const region of GEO_REGIONS) {
    if (cLat >= region.minLat && cLat <= region.maxLat && cLng >= region.minLng && cLng <= region.maxLng) {
      return { name: region.name, label: region.name, exact: false }
    }
  }

  let ocean = 'Pacific Ocean'
  if (cLat < -60) ocean = 'Antarctica'
  else if (cLat > 66) ocean = 'Arctic Ocean'
  else if (cLng >= -70 && cLng <= 20) ocean = 'Atlantic Ocean'
  else if (cLng > 20 && cLng <= 120 && cLat < 25) ocean = 'Indian Ocean'

  return { name: ocean, label: ocean, exact: false }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Case-insensitive search across curated city presets. */
export function findCityPresets(query: string, limit = 6): CityPreset[] {
  const q = query.trim().toLowerCase()
  if (!q) return CITY_PRESETS.slice(0, limit)
  return CITY_PRESETS.filter(
    (c) => c.name.toLowerCase().includes(q) || c.country.toLowerCase().includes(q),
  ).slice(0, limit)
}

/** Equirectangular projection from (lat, lng) into SVG (x, y) coordinates. */
export function projectLatLng(lat: number, lng: number, width: number, height: number): { x: number; y: number } {
  const clampedLat = clamp(lat, -90, 90)
  const clampedLng = clamp(lng, -180, 180)
  const x = ((clampedLng + 180) / 360) * width
  const y = ((90 - clampedLat) / 180) * height
  return { x, y }
}

/** Inverse equirectangular projection from SVG (x, y) coordinates back to (lat, lng). */
export function unprojectSvg(x: number, y: number, width: number, height: number): { lat: number; lng: number } {
  const safeW = Math.max(1, width)
  const safeH = Math.max(1, height)
  const lng = clamp((x / safeW) * 360 - 180, -180, 180)
  const lat = clamp(90 - (y / safeH) * 180, -90, 90)
  return {
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lng * 10000) / 10000,
  }
}

/** Picks a winner index from an array of adventure ideas using a [0, 1) random value. */
export function pickWheelWinner<T>(ideas: readonly T[], rand: number = Math.random()): { index: number; item: T } | null {
  if (ideas.length === 0) return null
  const safe = Number.isFinite(rand) ? clamp(rand, 0, 0.9999999) : 0
  const index = Math.floor(safe * ideas.length)
  return { index, item: ideas[index] }
}

/**
 * Computes the next wheel rotation (degrees) so the center of `winnerIndex`
 * lands at the top pointer (0 deg / 12 o'clock) after `extraTurns` full spins.
 */
export function computeWheelRotation(
  currentDeg: number,
  winnerIndex: number,
  total: number,
  extraTurns = 5,
): number {
  const safeTotal = Math.max(1, total)
  const safeIndex = ((winnerIndex % safeTotal) + safeTotal) % safeTotal
  const sliceDeg = 360 / safeTotal
  const centerDeg = (safeIndex + 0.5) * sliceDeg
  const targetMod = (360 - (centerDeg % 360)) % 360
  const currentMod = ((currentDeg % 360) + 360) % 360
  const deltaMod = (targetMod - currentMod + 360) % 360
  return currentDeg + Math.max(1, Math.floor(extraTurns)) * 360 + deltaMod
}

/** Average of non-null ratings (1..5), rounded to one decimal place, or null if unrated. */
export function averageAdventureRating(idea: Pick<AdventureIdeaRow, 'rating_a' | 'rating_b'>): number | null {
  const values = [idea.rating_a, idea.rating_b].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 5,
  )
  if (values.length === 0) return null
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length
  return Math.round(avg * 10) / 10
}

/** Matches SQL goals_guard() formula: floor((progress / max(1, target)) * 4), clamped to 0..4. */
export function computeGoalStage(progress: number, target: number): number {
  const safeTarget = Math.max(1, Math.floor(target))
  const safeProgress = clamp(Math.floor(progress), 0, safeTarget)
  return clamp(Math.floor((safeProgress / safeTarget) * 4), 0, 4)
}

/** Allows only http: and https: URLs, rejecting javascript:, data:, vbscript:, etc. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

export interface WishlistOccasionGroup<T extends Pick<WishlistItemRow, 'occasion'>> {
  occasion: string
  label: string
  items: T[]
}

/** Groups wishlist items by occasion (case-insensitive), keeping "Anytime" first. */
export function groupWishlistByOccasion<T extends Pick<WishlistItemRow, 'occasion'>>(
  items: readonly T[],
): WishlistOccasionGroup<T>[] {
  const buckets = new Map<string, WishlistOccasionGroup<T>>()

  for (const item of items) {
    const raw = item.occasion?.trim() ?? ''
    const key = raw ? raw.toLowerCase() : '__anytime__'
    const existing = buckets.get(key)
    if (existing) {
      existing.items.push(item)
    } else {
      buckets.set(key, {
        occasion: raw,
        label: raw || 'Anytime',
        items: [item],
      })
    }
  }

  return Array.from(buckets.entries())
    .sort(([aKey, a], [bKey, b]) => {
      if (aKey === '__anytime__') return -1
      if (bKey === '__anytime__') return 1
      return a.label.localeCompare(b.label)
    })
    .map(([, group]) => group)
}

export const WISHLIST_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000
export const WISHLIST_DELETE_WINDOW_MS = 24 * 60 * 60 * 1000

/** S-39: Unrevealed wishes can be edited anytime until revealed. */
export function canEditWishlistItem(
  item: Pick<WishlistItemRow, 'owner_id' | 'created_at' | 'revealed'>,
  meId: string,
  _now: Date = new Date(),
): boolean {
  void _now
  return Boolean(meId && item.owner_id === meId && !item.revealed)
}

/** S-39: Unrevealed wishes can be deleted anytime; revealed wishes only within 24h when not completed or pending approval. */
export function canDeleteWishlistItem(
  item: Pick<WishlistItemRow, 'owner_id' | 'created_at'> & Partial<Pick<WishlistItemRow, 'revealed' | 'got_it' | 'fulfill_requested_by'>>,
  meId: string,
  now: Date = new Date(),
): boolean {
  if (!meId || item.owner_id !== meId) return false
  if (item.got_it === true) return false
  if (item.fulfill_requested_by) return false
  if (item.revealed === false) return true
  const createdMs = Date.parse(item.created_at)
  if (!Number.isFinite(createdMs)) return false
  return now.getTime() <= createdMs + WISHLIST_DELETE_WINDOW_MS
}
