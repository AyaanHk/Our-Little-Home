export type AdventureCategory = 'cozy' | 'outdoors' | 'food' | 'creative'

export interface AdventureCategoryDef {
  id: AdventureCategory
  label: string
  emoji: string
}

export const ADVENTURE_CATEGORIES: readonly AdventureCategoryDef[] = [
  { id: 'cozy', label: 'Cozy', emoji: '🛋️' },
  { id: 'outdoors', label: 'Outdoors', emoji: '🌿' },
  { id: 'food', label: 'Food', emoji: '🍜' },
  { id: 'creative', label: 'Creative', emoji: '🎨' },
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
}

export interface CityPreset {
  name: string
  country: string
  lat: number
  lng: number
}

export const CITY_PRESETS: readonly CityPreset[] = [
  { name: 'Karachi', country: 'Pakistan', lat: 24.8607, lng: 67.0011 },
  { name: 'Lahore', country: 'Pakistan', lat: 31.5204, lng: 74.3587 },
  { name: 'Islamabad', country: 'Pakistan', lat: 33.6844, lng: 73.0479 },
  { name: 'Hunza', country: 'Pakistan', lat: 36.3167, lng: 74.65 },
  { name: 'Skardu', country: 'Pakistan', lat: 35.2971, lng: 75.6333 },
  { name: 'Istanbul', country: 'Turkey', lat: 41.0082, lng: 28.9784 },
  { name: 'Cappadocia', country: 'Turkey', lat: 38.6431, lng: 34.8289 },
  { name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708 },
  { name: 'Doha', country: 'Qatar', lat: 25.2854, lng: 51.531 },
  { name: 'London', country: 'UK', lat: 51.5072, lng: -0.1276 },
  { name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522 },
  { name: 'Amsterdam', country: 'Netherlands', lat: 52.3676, lng: 4.9041 },
  { name: 'Zurich', country: 'Switzerland', lat: 47.3769, lng: 8.5417 },
  { name: 'Rome', country: 'Italy', lat: 41.9028, lng: 12.4964 },
  { name: 'Venice', country: 'Italy', lat: 45.4408, lng: 12.3155 },
  { name: 'Santorini', country: 'Greece', lat: 36.3932, lng: 25.4615 },
  { name: 'Lisbon', country: 'Portugal', lat: 38.7223, lng: -9.1393 },
  { name: 'Reykjavik', country: 'Iceland', lat: 64.1466, lng: -21.9426 },
  { name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503 },
  { name: 'Kyoto', country: 'Japan', lat: 35.0116, lng: 135.7681 },
  { name: 'Seoul', country: 'South Korea', lat: 37.5665, lng: 126.978 },
  { name: 'Bangkok', country: 'Thailand', lat: 13.7563, lng: 100.5018 },
  { name: 'Bali', country: 'Indonesia', lat: -8.3405, lng: 115.092 },
  { name: 'Singapore', country: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { name: 'Kuala Lumpur', country: 'Malaysia', lat: 3.139, lng: 101.6869 },
  { name: 'Maldives', country: 'Maldives', lat: 3.2028, lng: 73.2207 },
  { name: 'New York', country: 'USA', lat: 40.7128, lng: -74.006 },
  { name: 'Vancouver', country: 'Canada', lat: 49.2827, lng: -123.1207 },
  { name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093 },
  { name: 'Cape Town', country: 'South Africa', lat: -33.9249, lng: 18.4241 },
]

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

/** Groups wishlist items by occasion (case-insensitive), keeping "Anytime" last. */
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
      if (aKey === '__anytime__') return 1
      if (bKey === '__anytime__') return -1
      return a.label.localeCompare(b.label)
    })
    .map(([, group]) => group)
}
