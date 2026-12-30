import { useEffect, useState } from 'react'

export interface GeocodedPlace {
  name: string
  label: string
  lat: number
  lng: number
}

interface OpenMeteoResult {
  id?: number
  name?: string
  admin1?: string
  country?: string
  latitude?: number
  longitude?: number
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Shared city search powered by Open-Meteo's free geocoding API (S-21 & S-36).
 * Always rounds coordinates to 2 decimals before handing them back.
 */
export function PlaceSearchInput({
  placeholder = 'Search a city or town…',
  onSelect,
  disabled = false,
}: {
  placeholder?: string
  onSelect: (place: GeocodedPlace) => void
  disabled?: boolean
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeocodedPlace[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      setError('')
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setSearching(true)
      setError('')
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=5&language=en&format=json`,
          { signal: controller.signal },
        )
        if (!res.ok) throw new Error('search failed')
        const json = (await res.json()) as { results?: OpenMeteoResult[] }
        const list = (json.results ?? [])
          .filter((r) => typeof r.name === 'string' && typeof r.latitude === 'number' && typeof r.longitude === 'number')
          .map((r) => {
            const parts = [r.name, r.admin1, r.country].filter(Boolean)
            return {
              name: r.name!,
              label: parts.join(', '),
              lat: round2(r.latitude!),
              lng: round2(r.longitude!),
            }
          })
        setResults(list)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError("Couldn't search right now — try again in a moment.")
        }
      } finally {
        setSearching(false)
      }
    }, 350)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  return (
    <div className="relative flex flex-col gap-1">
      <input
        type="search"
        value={query}
        disabled={disabled}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field text-sm"
      />
      {searching && <p className="text-xs text-ink-soft">Looking up places…</p>}
      {error && <p className="text-xs text-primary">{error}</p>}
      {results.length > 0 && (
        <ul role="listbox" className="flex flex-col gap-1 rounded-2xl border border-paper-line bg-paper p-1.5 shadow-soft">
          {results.map((place) => (
            <li key={`${place.label}-${place.lat}-${place.lng}`}>
              <button
                type="button"
                onClick={() => {
                  onSelect(place)
                  setQuery(place.label)
                  setResults([])
                }}
                className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-sm hover:bg-paper-tint"
              >
                <span className="truncate font-semibold text-ink">{place.label}</span>
                <span className="shrink-0 text-[11px] text-ink-soft">
                  {place.lat}, {place.lng}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
