import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { SAVE_PROBLEM } from '../../lib/errors'
import { forecastFor, weatherFor, type WeatherId } from '../../lib/moods'
import { seasonFor } from '../../lib/season'
import { supabase } from '../../lib/supabase'
import {
  dayPartFor,
  mapWmoCodeToWeather,
  parseWeatherWindowPref,
  type DayPart,
  type WeatherWindowPref,
} from '../../lib/world'

const DAY_PART_LABEL: Record<DayPart, { emoji: string; label: string; sky: string }> = {
  dawn: { emoji: '🌅', label: 'Soft dawn', sky: '#FFD9C0' },
  day: { emoji: '☀️', label: 'Bright daytime', sky: '#CFE8FF' },
  sunset: { emoji: '🌇', label: 'Warm sunset', sky: '#F4A6BC' },
  night: { emoji: '🌙', label: 'Quiet night', sky: '#3A2F47' },
}

const SEASON_LABEL = {
  winter: { emoji: '❄️', label: 'Winter' },
  spring: { emoji: '🌸', label: 'Spring' },
  summer: { emoji: '✨', label: 'Summer' },
  autumn: { emoji: '🍂', label: 'Autumn' },
} as const

interface LiveWeatherState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  tempC?: number
  weatherId?: WeatherId
}

export function SeasonWeatherTab() {
  const { profile, other, settings, refresh: refreshAuth } = useAuth()
  const { data: corner } = useCornerData()
  const { show: showToast } = useToast()

  const cityId = useId()
  const latId = useId()
  const lngId = useId()

  const savedPref = parseWeatherWindowPref(settings?.theme_defaults)
  const [enabled, setEnabled] = useState(savedPref.enabled)
  const [city, setCity] = useState(savedPref.city ?? '')
  const [latText, setLatText] = useState(savedPref.lat !== undefined ? String(savedPref.lat) : '')
  const [lngText, setLngText] = useState(savedPref.lng !== undefined ? String(savedPref.lng) : '')
  const [busy, setBusy] = useState(false)
  const [geoStatus, setGeoStatus] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [live, setLive] = useState<LiveWeatherState>({ status: 'idle' })

  useEffect(() => {
    const p = parseWeatherWindowPref(settings?.theme_defaults)
    setEnabled(p.enabled)
    setCity(p.city ?? '')
    setLatText(p.lat !== undefined ? String(p.lat) : '')
    setLngText(p.lng !== undefined ? String(p.lng) : '')
  }, [settings?.theme_defaults])

  useEffect(() => {
    if (!savedPref.enabled || savedPref.lat === undefined || savedPref.lng === undefined) {
      setLive({ status: 'idle' })
      return
    }
    let alive = true
    setLive({ status: 'loading' })
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      String(savedPref.lat),
    )}&longitude=${encodeURIComponent(String(savedPref.lng))}&current=temperature_2m,weather_code`

    void (async () => {
      try {
        const res = await fetch(url)
        if (!res.ok) throw new Error('weather-fetch-failed')
        const json = (await res.json()) as { current?: { temperature_2m?: number; weather_code?: number } }
        const code = Number(json.current?.weather_code)
        const tempC = Number(json.current?.temperature_2m)
        if (!alive || !Number.isFinite(code)) return
        setLive({
          status: 'ready',
          weatherId: mapWmoCodeToWeather(code),
          tempC: Number.isFinite(tempC) ? Math.round(tempC) : undefined,
        })
      } catch {
        if (alive) setLive({ status: 'error' })
      }
    })()

    return () => {
      alive = false
    }
  }, [savedPref.enabled, savedPref.lat, savedPref.lng])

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
  const liveWeatherDef = live.weatherId ? weatherFor(live.weatherId) : null

  function handleUseLocation() {
    setGeoStatus('')
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('Location is not available in this browser — you can type coordinates below.')
      return
    }
    setGeoStatus('Checking location…')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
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
    if (!settings?.id || busy) return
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
      const nextThemeDefaults = {
        ...(settings.theme_defaults ?? {}),
        weather_window: nextPref,
      }
      const { error } = await supabase
        .from('app_settings')
        .update({ theme_defaults: nextThemeDefaults })
        .eq('id', settings.id)
      if (error) throw error
      await refreshAuth()
      showToast({ message: 'Window settings saved ☁️' })
    } catch {
      setSaveError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Window scene */}
      <section aria-label="Room window scene" className="card flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl">
          <svg viewBox="0 0 480 220" role="img" aria-label="Window showing time of day and season" className="block h-auto w-full">
            <rect x="0" y="0" width="480" height="220" fill={partInfo.sky} />
            {dayPart === 'night' ? (
              <>
                <circle cx="96" cy="64" r="22" fill="#FFF1B8" />
                <circle cx="210" cy="48" r="3" fill="#FFF8F0" />
                <circle cx="310" cy="70" r="2.5" fill="#FFF8F0" />
                <circle cx="390" cy="44" r="3" fill="#FFF8F0" />
              </>
            ) : (
              <circle cx="384" cy="62" r="24" fill="#FFF1B8" />
            )}
            <ellipse cx="140" cy="96" rx="44" ry="18" fill="#FFF8F0" opacity="0.85" />
            <ellipse cx="320" cy="112" rx="52" ry="20" fill="#FFF8F0" opacity="0.8" />
            <path d="M0 176 Q140 144 260 176 T480 170 L480 220 L0 220 Z" fill="var(--hill-mid)" />
            <rect x="0" y="206" width="480" height="14" fill="var(--wood)" />
          </svg>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-bg p-3">
            <p className="text-xs font-semibold text-ink-soft">Outside right now</p>
            <p className="mt-1 font-heading text-base font-semibold text-ink">
              {partInfo.emoji} {partInfo.label} · {seasonInfo.emoji} {seasonInfo.label}
            </p>
            <p className="text-xs text-ink-soft">Time zone: {tz}</p>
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

        {savedPref.enabled && (
          <div role="status" className="rounded-2xl bg-bg px-4 py-3 text-sm">
            {live.status === 'loading' && <p className="text-ink-soft">Checking live local weather…</p>}
            {live.status === 'ready' && liveWeatherDef && (
              <p className="font-semibold text-ink">
                {liveWeatherDef.emoji} {savedPref.city ? `${savedPref.city}: ` : 'Local window: '}
                {liveWeatherDef.label}
                {live.tempC !== undefined ? ` · ${live.tempC}°C` : ''}
              </p>
            )}
            {live.status === 'error' && (
              <p className="text-ink-soft">
                Couldn&apos;t reach the live weather right now — showing the calendar sky instead ☁️
              </p>
            )}
            {live.status === 'idle' && (
              <p className="text-ink-soft">Add coordinates below if you&apos;d like live local weather in the window.</p>
            )}
          </div>
        )}
      </section>

      {/* Optional live local weather settings */}
      <form onSubmit={(e) => void handleSavePref(e)} className="card flex flex-col gap-3">
        <h2 className="text-base font-semibold">Live local weather (optional)</h2>
        <p className="text-xs text-ink-soft">
          Off by default. Uses free, keyless Open-Meteo if both of you opt in with a location.
        </p>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-5 w-5 accent-[var(--primary)]"
          />
          Show live local weather in the window
        </label>

        {enabled && (
          <div className="flex flex-col gap-3 rounded-2xl bg-bg p-4">
            <label htmlFor={cityId} className="flex flex-col gap-1 text-sm font-semibold text-ink">
              City label (optional)
              <input
                id={cityId}
                type="text"
                className="field"
                maxLength={80}
                placeholder="Karachi"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label htmlFor={latId} className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Latitude
                <input
                  id={latId}
                  type="text"
                  inputMode="decimal"
                  className="field"
                  placeholder="24.86"
                  value={latText}
                  onChange={(e) => setLatText(e.target.value)}
                />
              </label>
              <label htmlFor={lngId} className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Longitude
                <input
                  id={lngId}
                  type="text"
                  inputMode="decimal"
                  className="field"
                  placeholder="67.00"
                  value={lngText}
                  onChange={(e) => setLngText(e.target.value)}
                />
              </label>
            </div>

            <button type="button" className="btn-soft self-start text-sm" onClick={handleUseLocation}>
              Use my location 📍
            </button>
            {geoStatus && (
              <p role="status" className="text-xs text-ink-soft">
                {geoStatus}
              </p>
            )}
          </div>
        )}

        {saveError && (
          <p role="alert" className="text-sm font-semibold text-ink">
            {saveError}
          </p>
        )}

        <button type="submit" className="btn-primary self-start" disabled={busy || !settings?.id}>
          {busy ? 'Saving…' : 'Save window settings'}
        </button>
      </form>
    </div>
  )
}
