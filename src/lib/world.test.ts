import {
  ROOM_ITEMS,
  XP_PER_LEVEL,
  dayPartFor,
  effectivePetStats,
  formatSkyTimezone,
  mapWmoCodeToWeather,
  parseWeatherWindowPref,
  petMoodBubbleText,
  resolveWindowWeather,
  roomItemFor,
  xpProgress,
  type PetState,
} from './world'

const basePet = (over: Partial<PetState> = {}): PetState => ({
  id: 'pet-1',
  species: 'puppy',
  name: 'Biscuit',
  fullness: 80,
  happiness: 85,
  sleepiness: 15,
  level: 1,
  xp: 0,
  last_fed_at: '2026-12-10T10:00:00Z',
  last_pet_at: null,
  last_played_at: null,
  accessories: [],
  ...over,
})

describe('ROOM_ITEMS catalog', () => {
  it('contains all 10 automatic milestone items (7 room + 3 accessories) matching 0005', () => {
    expect(ROOM_ITEMS).toHaveLength(10)
    expect(ROOM_ITEMS.filter((i) => i.kind === 'room')).toHaveLength(7)
    expect(ROOM_ITEMS.filter((i) => i.kind === 'accessory')).toHaveLength(3)
    const keys = ROOM_ITEMS.map((i) => i.key)
    expect(keys).toEqual([
      'cozy_rug',
      'fairy_lights',
      'star_pillow',
      'ribbon_collar',
      'window_plant',
      'teacup_set',
      'flower_crown',
      'cloud_mobile',
      'tiny_scarf',
      'moon_lamp',
    ])
    expect(roomItemFor('cozy_rug')?.label).toBe('Cozy rug')
    expect(roomItemFor('unknown')).toBeUndefined()
  })
})

describe('effectivePetStats', () => {
  it('shows happy stats right after being fed', () => {
    const fresh = effectivePetStats(basePet(), new Date('2026-12-10T10:15:00Z'))
    expect(fresh.fullness).toBe(80)
    expect(fresh.happiness).toBe(85)
    expect(fresh.sleepiness).toBe(15)
    expect(fresh.mood).toBe('happy')

    // After 30 minutes (0.5h at 2/hr), fullness gently ticks down by 1
    const halfHour = effectivePetStats(basePet(), new Date('2026-12-10T10:30:00Z'))
    expect(halfHour.fullness).toBe(79)
    expect(halfHour.mood).toBe('happy')
  })

  it('applies gentle multi-day decay floors and never hits zero or dead', () => {
    // 10 days later (240 hours)
    const now = new Date('2026-12-20T10:00:00Z')
    const stats = effectivePetStats(basePet(), now)
    expect(stats.fullness).toBe(15)
    expect(stats.happiness).toBe(25)
    expect(stats.sleepiness).toBe(85)
    expect(stats.mood).toBe('sleepy')
    expect(stats.moodLabel).toBe('Sleepy')
  })

  it('shows waiting mood when hungry/low happiness but not sleepy', () => {
    const now = new Date('2026-12-10T10:00:00Z')
    const stats = effectivePetStats(basePet({ fullness: 20, happiness: 30, sleepiness: 20 }), now)
    expect(stats.mood).toBe('waiting')
    expect(stats.moodLabel).toBe('Waiting for you')
  })

  it('shows cozy mood for comfortable middle stats and uses latest care timestamp for happiness', () => {
    const pet = basePet({
      fullness: 60,
      happiness: 60,
      sleepiness: 20,
      last_fed_at: '2026-12-10T00:00:00Z',
      last_pet_at: '2026-12-10T09:30:00Z',
    })
    const now = new Date('2026-12-10T10:00:00Z')
    const stats = effectivePetStats(pet, now)
    // 10h since fed -> -20 fullness = 40; 0.5h since petted -> 0 happiness/sleepiness drift
    expect(stats.fullness).toBe(40)
    expect(stats.happiness).toBe(60)
    expect(stats.sleepiness).toBe(20)
    expect(stats.mood).toBe('cozy')
  })
})

describe('xpProgress', () => {
  it('computes levels at 250 XP per level', () => {
    expect(XP_PER_LEVEL).toBe(250)
    expect(xpProgress(0)).toEqual({ level: 1, currentInLevel: 0, neededForNext: 250, pct: 0 })
    expect(xpProgress(125)).toEqual({ level: 1, currentInLevel: 125, neededForNext: 125, pct: 50 })
    expect(xpProgress(250)).toEqual({ level: 2, currentInLevel: 0, neededForNext: 250, pct: 0 })
    expect(xpProgress(625)).toEqual({ level: 3, currentInLevel: 125, neededForNext: 125, pct: 50 })
    expect(xpProgress(3500)).toEqual({ level: 15, currentInLevel: 0, neededForNext: 250, pct: 0 })
    expect(xpProgress(-10)).toEqual({ level: 1, currentInLevel: 0, neededForNext: 250, pct: 0 })
  })
})

describe('dayPartFor', () => {
  it('maps local hours to dawn, day, sunset, and night', () => {
    expect(dayPartFor('UTC', new Date('2026-12-10T06:00:00Z'))).toBe('dawn')
    expect(dayPartFor('UTC', new Date('2026-12-10T12:00:00Z'))).toBe('day')
    expect(dayPartFor('UTC', new Date('2026-12-10T18:30:00Z'))).toBe('sunset')
    expect(dayPartFor('UTC', new Date('2026-12-10T22:00:00Z'))).toBe('night')
    expect(dayPartFor('UTC', new Date('2026-12-10T03:00:00Z'))).toBe('night')
    // 01:00 UTC is 06:00 in Asia/Karachi -> dawn
    expect(dayPartFor('Asia/Karachi', new Date('2026-12-10T01:00:00Z'))).toBe('dawn')
  })
})

describe('parseWeatherWindowPref', () => {
  it('defaults to disabled and validates coordinates safely (per-person and legacy shapes)', () => {
    expect(parseWeatherWindowPref(undefined)).toEqual({ enabled: false })
    expect(parseWeatherWindowPref({})).toEqual({ enabled: false })
    expect(parseWeatherWindowPref({ weather_window: 'bad' })).toEqual({ enabled: false })
    expect(
      parseWeatherWindowPref({
        weather_window: { enabled: true, city: '  Karachi  ', lat: 24.86, lng: 67.0 },
      }),
    ).toEqual({ enabled: true, city: 'Karachi', lat: 24.86, lng: 67 })
    expect(
      parseWeatherWindowPref({
        weather_window: { enabled: true, city: 'Mars', lat: 999, lng: 10 },
      }),
    ).toEqual({ enabled: true, city: 'Mars' })
    expect(
      parseWeatherWindowPref({
        enabled: true,
        city: 'Lahore',
        lat: 31.52,
        lng: 74.36,
      }),
    ).toEqual({ enabled: true, city: 'Lahore', lat: 31.52, lng: 74.36 })
  })
})

describe('mapWmoCodeToWeather', () => {
  it('maps Open-Meteo WMO codes to the app weather IDs', () => {
    expect(mapWmoCodeToWeather(0)).toBe('sunny')
    expect(mapWmoCodeToWeather(1)).toBe('partly-cloudy')
    expect(mapWmoCodeToWeather(2)).toBe('partly-cloudy')
    expect(mapWmoCodeToWeather(3)).toBe('cloudy')
    expect(mapWmoCodeToWeather(45)).toBe('cloudy')
    expect(mapWmoCodeToWeather(51)).toBe('rainy')
    expect(mapWmoCodeToWeather(63)).toBe('rainy')
    expect(mapWmoCodeToWeather(80)).toBe('rainy')
    expect(mapWmoCodeToWeather(71)).toBe('snowy')
    expect(mapWmoCodeToWeather(85)).toBe('snowy')
    expect(mapWmoCodeToWeather(95)).toBe('stormy')
    expect(mapWmoCodeToWeather(99)).toBe('stormy')
    expect(mapWmoCodeToWeather(999)).toBe('partly-cloudy')
  })
})

describe('formatSkyTimezone, resolveWindowWeather, and petMoodBubbleText', () => {
  it('formats IANA timezones as warm sky labels', () => {
    expect(formatSkyTimezone('Asia/Karachi')).toBe('Karachi sky 🌙')
    expect(formatSkyTimezone('America/New_York')).toBe('New York sky 🌙')
    expect(formatSkyTimezone('UTC')).toBe('UTC sky 🌙')
  })

  it('resolves window weather from live weather or shared moods', () => {
    expect(resolveWindowWeather(null, null, null)).toBeNull()
    expect(resolveWindowWeather('sunny', 'rainy', null)).toBe('rainy')
    expect(resolveWindowWeather('rainbow', 'stormy', null)).toBe('rainbow')
    expect(resolveWindowWeather('sunny', 'sunny', 'snowy')).toBe('snowy')
  })

  it('derives Biscuit mood bubble copy from loaded moods', () => {
    expect(
      petMoodBubbleText(
        'Biscuit',
        [{ author_id: 'me', orb_color: 'peach' }],
        { id: 'me', name: 'Sunny' },
        { id: 'other', name: 'Moonie' },
      ),
    ).toBe('Biscuit noticed Sunny is feeling cozy ☁️')

    expect(
      petMoodBubbleText(
        'Biscuit',
        [
          { author_id: 'me', orb_color: 'peach' },
          { author_id: 'other', orb_color: 'sky' },
        ],
        { id: 'me', name: 'Sunny' },
        { id: 'other', name: 'Moonie' },
      ),
    ).toBe('Biscuit noticed Sunny is feeling cozy & Moonie is feeling calm ☁️')

    expect(petMoodBubbleText('Biscuit', [], { id: 'me', name: 'Sunny' }, null)).toContain('wondering')
  })
})
