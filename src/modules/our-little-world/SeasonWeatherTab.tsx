import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { PlaceSearchInput } from '../../components/PlaceSearchInput'
import { SAVE_PROBLEM } from '../../lib/errors'
import { forecastFor, weatherFor, type WeatherId } from '../../lib/moods'
import { preferredName } from '../../lib/names'
import { seasonFor } from '../../lib/season'
import { supabase } from '../../lib/supabase'
import {
  dayPartFor,
  formatSkyTimezone,
  mapWmoCodeToWeather,
  parseWeatherWindowPref,
  resolveWindowWeather,
  type DayPart,
  type WeatherWindowPref,
} from '../../lib/world'

const DAY_PART_LABEL: Record<DayPart, { emoji: string; label: string; skyTop: string; skyBottom: string }> = {
  dawn: { emoji: '🌅', label: 'Soft dawn', skyTop: '#F7C9B6', skyBottom: '#FFE9D6' },
  day: { emoji: '☀️', label: 'Bright daytime', skyTop: '#BFE0FF', skyBottom: '#EBF5FF' },
  sunset: { emoji: '🌇', label: 'Warm sunset', skyTop: '#C59BD8', skyBottom: '#F4A6BC' },
  night: { emoji: '🌙', label: 'Quiet night', skyTop: '#1F1836', skyBottom: '#433560' },
}

const SEASON_LABEL = {
  winter: { emoji: '❄️', label: 'Winter', hill: '#D6E6F2' },
  spring: { emoji: '🌸', label: 'Spring', hill: '#BFE6D0' },
  summer: { emoji: '✨', label: 'Summer', hill: '#A9DBC0' },
  autumn: { emoji: '🍂', label: 'Autumn', hill: '#E4BA9A' },
} as const

interface LiveWeatherState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  tempC?: number
  weatherId?: WeatherId
}

async function fetchOpenMeteo(lat: number, lng: number): Promise<{ weatherId: WeatherId; tempC?: number }> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
    String(lat),
  )}&longitude=${encodeURIComponent(String(lng))}&current=temperature_2m,weather_code`
  const res = await fetch(url)
  if (!res.ok) throw new Error('weather-fetch-failed')
  const json = (await res.json()) as { current?: { temperature_2m?: number; weather_code?: number } }
  const code = Number(json.current?.weather_code)
  const tempC = Number(json.current?.temperature_2m)
  if (!Number.isFinite(code)) throw new Error('bad-weather-code')
  return {
    weatherId: mapWmoCodeToWeather(code),
    tempC: Number.isFinite(tempC) ? Math.round(tempC) : undefined,
  }
}

export function SeasonWeatherTab() {
  const { profile, other, refresh: refreshAuth } = useAuth()
  const { data: corner } = useCornerData()
  const { show: showToast } = useToast()

  const cityId = useId()
  const latId = useId()
  const lngId = useId()

  const mySavedPref = useMemo(
    () => parseWeatherWindowPref(profile?.weather_window ?? null),
    [profile?.weather_window],
  )
  const otherSavedPref = useMemo(
    () => parseWeatherWindowPref(other?.weather_window ?? null),
    [other?.weather_window],
  )
  const mySavedKey = JSON.stringify(mySavedPref)

  const [enabled, setEnabled] = useState(mySavedPref.enabled)
  const [city, setCity] = useState(mySavedPref.city ?? '')
  const [latText, setLatText] = useState(mySavedPref.lat !== undefined ? String(mySavedPref.lat) : '')
  const [lngText, setLngText] = useState(mySavedPref.lng !== undefined ? String(mySavedPref.lng) : '')
  const [dirty, setDirty] = useState(false)
  const lastSyncedKeyRef = useRef(mySavedKey)

  const [busy, setBusy] = useState(false)
  const [geoStatus, setGeoStatus] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [myLive, setMyLive] = useState<LiveWeatherState>({ status: 'idle' })
  const [otherLive, setOtherLive] = useState<LiveWeatherState>({ status: 'idle' })

  // Sync saved server preference only when the user is NOT actively editing and the saved value actually changed.
  useEffect(() => {
    if (dirty || lastSyncedKeyRef.current === mySavedKey) return
    lastSyncedKeyRef.current = mySavedKey
    setEnabled(mySavedPref.enabled)
    setCity(mySavedPref.city ?? '')
    setLatText(mySavedPref.lat !== undefined ? String(mySavedPref.lat) : '')
    setLngText(mySavedPref.lng !== undefined ? String(mySavedPref.lng) : '')
  }, [dirty, mySavedKey, mySavedPref])

  // Live weather activates only when BOTH people opt in (or if the second person hasn't joined yet, when you opt in).
  const bothOptedIn = mySavedPref.enabled && (!other || otherSavedPref.enabled)

  useEffect(() => {
    if (!bothOptedIn || mySavedPref.lat === undefined || mySavedPref.lng === undefined) {
      setMyLive({ status: 'idle' })
      return
    }
    let alive = true
    setMyLive({ status: 'loading' })
    void fetchOpenMeteo(mySavedPref.lat, mySavedPref.lng)
      .then((res) => {
        if (alive) setMyLive({ status: 'ready', weatherId: res.weatherId, tempC: res.tempC })
      })
      .catch(() => {
        if (alive) setMyLive({ status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [bothOptedIn, mySavedPref.lat, mySavedPref.lng])

  useEffect(() => {
    if (!bothOptedIn || !other || otherSavedPref.lat === undefined || otherSavedPref.lng === undefined) {
      setOtherLive({ status: 'idle' })
      return
    }
    let alive = true
    setOtherLive({ status: 'loading' })
    void fetchOpenMeteo(otherSavedPref.lat, otherSavedPref.lng)
      .then((res) => {
        if (alive) setOtherLive({ status: 'ready', weatherId: res.weatherId, tempC: res.tempC })
      })
      .catch(() => {
        if (alive) setOtherLive({ status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [bothOptedIn, other, otherSavedPref.lat, otherSavedPref.lng])

  if (!profile) return null

  const now = new Date()
  const tz = profile.timezone || 'UTC'
  const dayPart = dayPartFor(tz, now)
  const season = seasonFor(now, tz)
  const partInfo = DAY_PART_LABEL[dayPart]
  const seasonInfo = SEASON_LABEL[season]

  const myMood = corner?.moods.find((m) => m.author_id === profile.id)
  const theirMood = other ? corner?.moods.find((m) => m.author_id === other.id) : undefined
  const sharedForecast = forecastFor(myMood?.weather, theirMood?.weather)
  const myLiveWeatherDef = myLive.weatherId ? weatherFor(myLive.weatherId) : null
  const otherLiveWeatherDef = otherLive.weatherId ? weatherFor(otherLive.weatherId) : null
  const windowWeather = resolveWindowWeather(
    myMood?.weather,
    theirMood?.weather,
    myLive.status === 'ready' ? myLive.weatherId : null,
  )

  function handleUseLocation() {
    setGeoStatus('')
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('Location is not available in this browser — you can type coordinates below.')
      return
    }
    setGeoStatus('Checking location…')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDirty(true)
        setLatText(pos.coords.latitude.toFixed(2))
        setLngText(pos.coords.longitude.toFixed(2))
        setGeoStatus('Coordinates filled in — tap Save window settings to apply.')
      },
      () => {
        setGeoStatus('Location permission was declined — totally fine, you can type coordinates or leave this off.')
      },
      { timeout: 8000 },
    )
  }

  async function handleSavePref(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy) return
    setSaveError(null)
    setBusy(true)
    try {
      const latNum = latText.trim() ? Number(latText.trim()) : undefined
      const lngNum = lngText.trim() ? Number(lngText.trim()) : undefined
      const validCoords =
        latNum !== undefined &&
        lngNum !== undefined &&
        Number.isFinite(latNum) &&
        Number.isFinite(lngNum) &&
        latNum >= -90 &&
        latNum <= 90 &&
        lngNum >= -180 &&
        lngNum <= 180

      const nextPref: WeatherWindowPref = {
        enabled,
        ...(city.trim() ? { city: city.trim().slice(0, 80) } : {}),
        ...(validCoords ? { lat: latNum, lng: lngNum } : {}),
      }
      const { error } = await supabase
        .from('profiles')
        .update({ weather_window: nextPref })
        .eq('id', profile.id)
      if (error) throw error
      lastSyncedKeyRef.current = JSON.stringify(nextPref)
      setDirty(false)
      await refreshAuth()
      showToast({ message: 'Window settings saved ☁️' })
    } catch {
      setSaveError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  const heavyClouds = windowWeather === 'cloudy' || windowWeather === 'rainy' || windowWeather === 'stormy'
  const showSoftClouds = windowWeather === null || windowWeather === 'partly-cloudy' || windowWeather === 'snowy' || windowWeather === 'rainbow'

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start">
      {/* Window scene showing time of day + season + shared/live weather */}
      <section aria-label="Room window scene" className="card flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl">
          <svg
            viewBox="0 0 480 220"
            role="img"
            aria-label={`Window showing ${partInfo.label}, ${seasonInfo.label}${windowWeather ? `, and ${windowWeather} weather` : ''}`}
            data-day-part={dayPart}
            data-season={season}
            data-weather={windowWeather ?? 'calm'}
            className="mx-auto block h-auto max-h-[300px] w-full"
          >
            <defs>
              <linearGradient id="window-sky-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={partInfo.skyTop} />
                <stop offset="100%" stopColor={partInfo.skyBottom} />
              </linearGradient>
            </defs>

            {/* Sky (time of day) */}
            <rect x="0" y="0" width="480" height="220" fill="url(#window-sky-grad)" />

            {/* Celestial body (time of day) */}
            {dayPart === 'night' ? (
              <g data-layer="night-sky">
                <circle cx="96" cy="58" r="21" fill="#FFF1B8" />
                <circle cx="104" cy="53" r="17" fill={partInfo.skyTop} />
                <circle cx="210" cy="44" r="3" fill="#FFF8F0" className="window-star-twinkle" />
                <circle cx="310" cy="66" r="2.5" fill="#FFF1B8" className="window-star-twinkle" style={{ animationDelay: '0.8s' }} />
                <circle cx="392" cy="40" r="3" fill="#FFF8F0" className="window-star-twinkle" style={{ animationDelay: '1.5s' }} />
                <circle cx="164" cy="78" r="2" fill="#FFF8F0" className="window-star-twinkle" style={{ animationDelay: '0.3s' }} />
              </g>
            ) : (
              <g data-layer="sun">
                {windowWeather === 'sunny' && (
                  <circle cx={dayPart === 'dawn' ? 110 : 384} cy={dayPart === 'day' ? 56 : 112} r="36" fill="#FFF1B8" opacity="0.38" />
                )}
                <circle cx={dayPart === 'dawn' ? 110 : 384} cy={dayPart === 'day' ? 56 : 112} r="23" fill="#FFF1B8" />
              </g>
            )}

            {/* Rainbow arc */}
            {windowWeather === 'rainbow' && (
              <g data-weather-layer="rainbow" fill="none" strokeLinecap="round" opacity="0.82">
                <path d="M70 185 A170 140 0 0 1 410 185" stroke="#F4A6BC" strokeWidth="8" />
                <path d="M78 185 A162 132 0 0 1 402 185" stroke="#FFF1B8" strokeWidth="8" />
                <path d="M86 185 A154 124 0 0 1 394 185" stroke="#D4F1E4" strokeWidth="8" />
                <path d="M94 185 A146 116 0 0 1 386 185" stroke="#CFE8FF" strokeWidth="8" />
              </g>
            )}

            {/* Clouds */}
            {showSoftClouds && (
              <g data-weather-layer="soft-clouds">
                <ellipse cx="140" cy="86" rx="44" ry="16" fill="#FFF8F0" opacity="0.85" />
                <ellipse cx="320" cy="100" rx="50" ry="18" fill="#FFF8F0" opacity="0.8" />
              </g>
            )}
            {heavyClouds && (
              <g data-weather-layer="heavy-clouds">
                <ellipse cx="148" cy="74" rx="68" ry="24" fill="#B6AFC9" opacity="0.92" />
                <ellipse cx="268" cy="68" rx="76" ry="26" fill="#A69EC0" opacity="0.95" />
                <ellipse cx="366" cy="82" rx="62" ry="22" fill="#B6AFC9" opacity="0.9" />
              </g>
            )}

            {/* Rain & storm streaks */}
            {(windowWeather === 'rainy' || windowWeather === 'stormy') && (
              <g data-weather-layer={windowWeather} stroke="#CFE8FF" strokeWidth="2.5" strokeLinecap="round" opacity="0.88">
                {[96, 142, 188, 234, 282, 330, 376].map((x, idx) => (
                  <line key={x} x1={x} y1={102 + (idx % 2) * 14} x2={x - 8} y2={126 + (idx % 2) * 14} />
                ))}
                {windowWeather === 'stormy' && (
                  <polygon points="256,92 242,122 256,122 246,152 274,114 259,114" fill="#FFF1B8" stroke="none" />
                )}
              </g>
            )}

            {/* Snowflakes (weather or winter season) */}
            {(windowWeather === 'snowy' || season === 'winter') && (
              <g data-season-layer="snow" fill="#FFFFFF" opacity="0.92">
                {[82, 148, 212, 276, 338, 404].map((x, i) => (
                  <circle key={x} cx={x} cy={96 + (i % 3) * 24} r={i % 2 === 0 ? 3.5 : 2.5} />
                ))}
              </g>
            )}

            {/* Seasonal floating accents */}
            {season === 'spring' && (
              <g data-season-layer="spring-petals" fill="#FFD6E0">
                <ellipse cx="118" cy="128" rx="6" ry="3.5" transform="rotate(-20 118 128)" />
                <ellipse cx="260" cy="136" rx="5.5" ry="3" transform="rotate(18 260 136)" />
                <ellipse cx="380" cy="124" rx="6" ry="3.5" transform="rotate(-14 380 124)" />
              </g>
            )}
            {season === 'autumn' && (
              <g data-season-layer="autumn-leaves" fill="#E89B6C">
                <ellipse cx="122" cy="132" rx="6" ry="3.5" transform="rotate(24 122 132)" />
                <ellipse cx="294" cy="138" rx="6" ry="3.5" transform="rotate(-22 294 138)" />
                <ellipse cx="372" cy="126" rx="5.5" ry="3" transform="rotate(16 372 126)" />
              </g>
            )}
            {season === 'summer' && (
              <g data-season-layer="summer-sparkles" fill="#FFF1B8">
                <circle cx="112" cy="136" r="3" />
                <circle cx="248" cy="144" r="2.6" />
                <circle cx="368" cy="134" r="3" />
              </g>
            )}

            {/* Seasonal hills */}
            <path d="M0 176 Q140 144 260 176 T480 170 L480 220 L0 220 Z" fill={seasonInfo.hill} />

            {/* Cozy wooden window frame & sill */}
            <line x1="240" y1="0" x2="240" y2="206" stroke="var(--wood)" strokeWidth="6" opacity="0.8" />
            <line x1="0" y1="108" x2="480" y2="108" stroke="var(--wood)" strokeWidth="5" opacity="0.7" />
            <rect x="0" y="206" width="480" height="14" fill="var(--wood)" />
          </svg>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-bg p-3">
            <p className="text-xs font-semibold text-ink-soft">Outside right now</p>
            <p className="mt-1 font-heading text-base font-semibold text-ink">
              {partInfo.emoji} {partInfo.label} · {seasonInfo.emoji} {seasonInfo.label}
            </p>
            <p className="text-xs text-ink-soft">{formatSkyTimezone(tz)}</p>
          </div>

          <div className="rounded-2xl bg-bg p-3">
            <p className="text-xs font-semibold text-ink-soft">Our Weather today</p>
            {sharedForecast ? (
              <p className="mt-1 font-heading text-base font-semibold text-ink [overflow-wrap:anywhere]">
                {sharedForecast}
              </p>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">
                Pick today&apos;s weather in{' '}
                <Link to="/mood-weather/our-weather" className="underline">
                  Our Weather
                </Link>{' '}
                to see your combined forecast.
              </p>
            )}
          </div>
        </div>

        {mySavedPref.enabled && !bothOptedIn && other && (
          <div role="status" className="rounded-2xl bg-bg px-4 py-3 text-sm text-ink-soft">
            You&apos;ve opted in — live local weather turns on once {preferredName(other)} opts in too ☁️
          </div>
        )}

        {bothOptedIn && (
          <div role="status" className="flex flex-col gap-1.5 rounded-2xl bg-bg px-4 py-3 text-sm">
            {myLive.status === 'loading' && <p className="text-ink-soft">Checking your live local weather…</p>}
            {myLive.status === 'ready' && myLiveWeatherDef && (
              <p className="font-semibold text-ink">
                {myLiveWeatherDef.emoji} {mySavedPref.city ? `${mySavedPref.city}: ` : `${preferredName(profile)}: `}
                {myLiveWeatherDef.label}
                {myLive.tempC !== undefined ? ` · ${myLive.tempC}°C` : ''}
              </p>
            )}
            {myLive.status === 'error' && (
              <p className="text-ink-soft">
                Couldn&apos;t reach the live weather right now — showing the calendar sky instead ☁️
              </p>
            )}
            {myLive.status === 'idle' && (
              <p className="text-ink-soft">Add your coordinates below if you&apos;d like live local weather in the window.</p>
            )}
            {other && otherLive.status === 'ready' && otherLiveWeatherDef && (
              <div className="flex flex-col gap-1">
                <p className="text-xs font-semibold text-ink-soft">
                  {otherLiveWeatherDef.emoji}{' '}
                  {otherSavedPref.city ? `${otherSavedPref.city} (${preferredName(other)}): ` : `${preferredName(other)}: `}
                  {otherLiveWeatherDef.label}
                  {otherLive.tempC !== undefined ? ` · ${otherLive.tempC}°C` : ''}
                </p>
                {myLive.status === 'ready' && myLive.weatherId && otherLive.weatherId && (
                  <p className="font-hand text-lg text-primary">
                    {weatherFor(otherLive.weatherId)?.label ?? otherLive.weatherId} on {preferredName(other)}&apos;s side,{' '}
                    {weatherFor(myLive.weatherId)?.label ?? myLive.weatherId} on mine. Come here{' '}
                    {otherLive.weatherId === 'rainy' || myLive.weatherId === 'rainy' ? '☔' : '💗'}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Optional per-person live local weather settings */}
      <form onSubmit={(e) => void handleSavePref(e)} className="card flex flex-col gap-3">
        <h2 className="text-base font-semibold">Live local weather (optional)</h2>
        <p className="text-xs text-ink-soft">
          Want to see each other&apos;s real sky? It starts when you both say yes.
        </p>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setDirty(true)
              setEnabled(e.target.checked)
            }}
            className="h-5 w-5 accent-[var(--primary)]"
          />
          Opt in to live local weather for my window
        </label>

        {enabled && (
          <div className="flex flex-col gap-3 rounded-2xl bg-bg p-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-ink">Find your city</span>
              <PlaceSearchInput
                placeholder="Search a city or town…"
                onSelect={(place) => {
                  setDirty(true)
                  setCity(place.name)
                  setLatText(String(place.lat))
                  setLngText(String(place.lng))
                  setGeoStatus(`Selected ${place.label}`)
                }}
              />
            </div>

            <button type="button" className="btn-soft self-start text-sm" onClick={handleUseLocation}>
              Use my location 📍
            </button>
            {geoStatus && (
              <p role="status" className="text-xs text-ink-soft">
                {geoStatus}
              </p>
            )}

            <details className="rounded-xl border border-paper-line bg-paper p-3">
              <summary className="cursor-pointer text-xs font-semibold text-ink-soft">
                Advanced: label &amp; coordinates
              </summary>
              <div className="mt-3 flex flex-col gap-2">
                <label htmlFor={cityId} className="flex flex-col gap-1 text-xs font-semibold text-ink">
                  City label (optional)
                  <input
                    id={cityId}
                    type="text"
                    className="field text-sm"
                    maxLength={80}
                    placeholder="Karachi"
                    value={city}
                    onChange={(e) => {
                      setDirty(true)
                      setCity(e.target.value)
                    }}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label htmlFor={latId} className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    Latitude
                    <input
                      id={latId}
                      type="text"
                      inputMode="decimal"
                      className="field text-sm"
                      placeholder="24.86"
                      value={latText}
                      onChange={(e) => {
                        setDirty(true)
                        setLatText(e.target.value)
                      }}
                    />
                  </label>
                  <label htmlFor={lngId} className="flex flex-col gap-1 text-xs font-semibold text-ink">
                    Longitude
                    <input
                      id={lngId}
                      type="text"
                      inputMode="decimal"
                      className="field text-sm"
                      placeholder="67.00"
                      value={lngText}
                      onChange={(e) => {
                        setDirty(true)
                        setLngText(e.target.value)
                      }}
                    />
                  </label>
                </div>
              </div>
            </details>
          </div>
        )}

        {saveError && (
          <p role="alert" className="text-sm font-semibold text-ink">
            {saveError}
          </p>
        )}

        <button type="submit" className="btn-primary self-start" disabled={busy}>
          {busy ? 'Saving…' : 'Save window settings'}
        </button>
      </form>
    </div>
  )
}
