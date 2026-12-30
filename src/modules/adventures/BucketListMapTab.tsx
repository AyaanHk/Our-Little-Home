import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { PlaceSearchInput } from '../../components/PlaceSearchInput'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { ChevronRightIcon, CloseIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import {
  findCityPresets,
  nearestPlaceForCoords,
  projectLatLng,
  unprojectSvg,
  type BucketPlaceRow,
  type CityPreset,
} from '../../lib/adventures'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor, isPhotoFile } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { scrollPanelIntoView } from '../../lib/scrollIntoView'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const MAP_W = 1000
const MAP_H = 500
const BUCKET_COLUMNS = 'id, created_at, created_by, title, lat, lng, status, visited_on, note, photo_path'

// Simplified pastel equirectangular landmass silhouettes (zero external tiles or API keys).
const CONTINENT_PATHS: readonly string[] = [
  // North America
  'M60,72 L152,58 L248,66 L292,102 L266,142 L232,162 L212,202 L182,212 L156,192 L128,162 L92,138 L66,106 Z',
  // Greenland
  'M334,42 L404,34 L424,62 L390,94 L344,86 Z',
  // South America
  'M224,234 L276,226 L326,258 L338,314 L306,374 L272,422 L248,408 L236,348 L214,296 Z',
  // Europe + Scandinavia
  'M466,80 L516,66 L562,74 L582,106 L546,126 L496,136 L464,124 Z',
  // UK & Ireland
  'M452,96 L464,92 L468,110 L452,114 Z',
  // Africa
  'M462,158 L536,154 L594,186 L614,236 L592,292 L556,356 L516,368 L484,322 L472,256 L444,218 Z',
  // Asia
  'M568,78 L664,62 L768,72 L862,92 L884,132 L846,166 L804,198 L776,232 L732,238 L698,214 L652,218 L602,196 L562,156 L548,114 Z',
  // Japan
  'M866,140 L880,148 L874,174 L860,168 Z',
  // Southeast Asia islands
  'M788,248 L832,254 L852,272 L804,274 Z',
  // Australia & New Zealand
  'M788,322 L862,312 L898,348 L876,396 L814,394 L778,364 Z',
  'M916,396 L928,404 L918,424 L906,418 Z',
]

export function BucketListMapTab() {
  const { profile } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(timeZone)
  const myName = preferredName(profile, 'You')

  const [filter, setFilter] = useState<'all' | 'dreaming' | 'visited'>('all')
  const [openDeckStatus, setOpenDeckStatus] = useState<'visited' | 'dreaming' | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmUnvisitId, setConfirmUnvisitId] = useState<string | null>(null)
  const [tapToPlace, setTapToPlace] = useState(false)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingPlace, setEditingPlace] = useState<BucketPlaceRow | null>(null)
  const [title, setTitle] = useState('')
  const [cityQuery, setCityQuery] = useState('')
  const [latStr, setLatStr] = useState('')
  const [lngStr, setLngStr] = useState('')
  const [status, setStatus] = useState<'dreaming' | 'visited'>('dreaming')
  const [visitedOn, setVisitedOn] = useState('')
  const [note, setNote] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const autoTitleRef = useRef<string | null>(null)
  const mapWrapRef = useRef<HTMLDivElement>(null)

  const loaded = useLoad<BucketPlaceRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('bucket_places')
        .select(BUCKET_COLUMNS)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as BucketPlaceRow[]
    },
    `adventures-bucket|${meId}`,
  )

  useRealtimeTables(['bucket_places'], () => {
    void loaded.reload()
  })

  const places = useMemo(() => loaded.data ?? [], [loaded.data])
  const filteredPlaces = useMemo(() => {
    if (filter === 'all') return places
    return places.filter((p) => p.status === filter)
  }, [places, filter])

  const pinnedPlaces = useMemo(
    () =>
      filteredPlaces.filter(
        (p): p is BucketPlaceRow & { lat: number; lng: number } =>
          typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lng === 'number' && Number.isFinite(p.lng),
      ),
    [filteredPlaces],
  )

  const orderedPinnedPlaces = useMemo(() => {
    if (!selectedId) return pinnedPlaces
    const rest = pinnedPlaces.filter((p) => p.id !== selectedId)
    const chosen = pinnedPlaces.find((p) => p.id === selectedId)
    return chosen ? [...rest, chosen] : pinnedPlaces
  }, [pinnedPlaces, selectedId])

  // S-36: group nearby pins into soft cluster badges when zoomed out globally
  const clusteredPins = useMemo(() => {
    const groups: Array<{
      key: string
      x: number
      y: number
      items: Array<BucketPlaceRow & { lat: number; lng: number }>
    }> = []
    for (const p of orderedPinnedPlaces) {
      const pt = projectLatLng(p.lat, p.lng, MAP_W, MAP_H)
      const hit = groups.find((g) => Math.hypot(g.x - pt.x, g.y - pt.y) < 18)
      if (hit && p.id !== selectedId && !hit.items.some((i) => i.id === selectedId)) {
        hit.items.push(p)
        hit.x = (hit.x * (hit.items.length - 1) + pt.x) / hit.items.length
        hit.y = (hit.y * (hit.items.length - 1) + pt.y) / hit.items.length
      } else {
        groups.push({ key: p.id, x: pt.x, y: pt.y, items: [p] })
      }
    }
    return groups
  }, [orderedPinnedPlaces, selectedId])

  const visitedTrailPath = useMemo(() => {
    const visited = pinnedPlaces
      .filter((p) => p.status === 'visited')
      .sort((a, b) => (a.visited_on ?? a.created_at).localeCompare(b.visited_on ?? b.created_at))
    if (visited.length < 2) return ''
    return visited
      .map((p, idx) => {
        const { x, y } = projectLatLng(p.lat, p.lng, MAP_W, MAP_H)
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
      })
      .join(' ')
  }, [pinnedPlaces])

  const selectedPlace = useMemo(
    () => filteredPlaces.find((p) => p.id === selectedId) ?? null,
    [filteredPlaces, selectedId],
  )

  const cityMatches = useMemo(() => findCityPresets(cityQuery, 6), [cityQuery])

  const placeGroups = useMemo(() => {
    const groups: Array<{ status: 'visited' | 'dreaming'; label: string; emoji: string; items: BucketPlaceRow[] }> = [
      {
        status: 'visited',
        label: 'Visited',
        emoji: '✈️',
        items: places.filter((p) => p.status === 'visited'),
      },
      {
        status: 'dreaming',
        label: 'Dreaming',
        emoji: '💭',
        items: places.filter((p) => p.status !== 'visited'),
      },
    ]
    return groups.filter((g) => g.items.length > 0)
  }, [places])

  const activeDeck = useMemo(
    () => (openDeckStatus ? placeGroups.find((g) => g.status === openDeckStatus) ?? null : null),
    [openDeckStatus, placeGroups],
  )

  useEffect(() => {
    if (filter !== 'all' || (openDeckStatus && !activeDeck)) {
      setOpenDeckStatus(null)
    }
  }, [filter, openDeckStatus, activeDeck])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  function renderPlaceCard(place: BucketPlaceRow) {
    return (
      <article
        key={place.id}
        className={`card flex flex-col gap-3 ${selectedId === place.id ? 'presence-glow' : ''}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span
              className={
                place.status === 'visited' ? 'quiz-badge-match' : 'day-of-us-stamp'
              }
            >
              {place.status === 'visited' ? 'Visited ✓' : 'Dreaming 💭'}
            </span>
            <h3 className="mt-1.5 text-lg font-semibold text-ink">{place.title}</h3>
            {place.visited_on && (
              <p className="text-xs text-ink-soft">Stamped {formatShortDate(place.visited_on)}</p>
            )}
          </div>
          {place.lat !== null && place.lng !== null && (
            <button
              type="button"
              className="btn-soft !min-h-[44px] !px-3 text-xs"
              onClick={() => {
                setOpenDeckStatus(null)
                locatePlace(place.id)
              }}
            >
              Locate
            </button>
          )}
        </div>

        {place.note && (
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-ink-soft">
            <LinkedText text={place.note} />
          </p>
        )}

        {place.photo_path && (
          <SignedImage
            bucket="memories"
            path={place.photo_path}
            alt={place.title}
            fit="contain"
            expandable
            downloadName={`bucket-${place.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webp`}
          />
        )}

        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {place.status === 'visited' ? (
            confirmUnvisitId === place.id ? (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm moving ${place.title} back to dreaming`}>
                <span className="text-xs text-ink-soft">Clear visit date?</span>
                <button
                  type="button"
                  className="btn-primary !min-h-[44px] !px-3 text-xs"
                  onClick={() => {
                    setConfirmUnvisitId(null)
                    void toggleVisited(place)
                  }}
                >
                  Move back
                </button>
                <button
                  type="button"
                  className="btn-soft !min-h-[44px] !px-3 text-xs"
                  onClick={() => setConfirmUnvisitId(null)}
                >
                  Keep visited
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-soft !min-h-[44px] !px-3 text-xs"
                onClick={() => setConfirmUnvisitId(place.id)}
              >
                Back to dreaming
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn-primary !min-h-[44px] !px-3 text-xs"
              onClick={() => void toggleVisited(place)}
            >
              Stamp visited ✈️
            </button>
          )}
          {place.created_by === meId && (
            <button
              type="button"
              className="btn-soft !min-h-[44px] !px-3 text-xs"
              onClick={() => openEdit(place)}
            >
              Edit
            </button>
          )}
          <Link
            to={`${PATHS.datePlanner}?title=${encodeURIComponent(place.title)}`}
            className="btn-soft inline-flex !min-h-[44px] items-center !px-3 text-xs"
          >
            Plan a date here 📅
          </Link>
          {place.status === 'visited' && (
            <button
              type="button"
              className="btn-soft !min-h-[44px] !px-3 text-xs"
              onClick={() => void addPlaceToTimeline(place)}
            >
              Add to our Timeline
            </button>
          )}
          {place.created_by === meId &&
            (confirmDeleteId === place.id ? (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete ${place.title}`}>
                <button
                  type="button"
                  className="btn-primary !min-h-[44px] !px-3 text-xs"
                  onClick={() => void deletePlace(place)}
                >
                  Delete
                </button>
                <button
                  type="button"
                  className="btn-soft !min-h-[44px] !px-3 text-xs"
                  onClick={() => setConfirmDeleteId(null)}
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-soft !min-h-[44px] !px-3 text-xs"
                aria-label={`Delete ${place.title}`}
                onClick={() => setConfirmDeleteId(place.id)}
              >
                Delete
              </button>
            ))}
        </div>
      </article>
    )
  }

  function locatePlace(id: string) {
    setSelectedId(id)
    scrollPanelIntoView(mapWrapRef.current, 'start')
  }

  function openEdit(place: BucketPlaceRow) {
    setOpenDeckStatus(null)
    setEditingPlace(place)
    setTitle(place.title)
    setCityQuery('')
    setLatStr(place.lat !== null ? String(place.lat) : '')
    setLngStr(place.lng !== null ? String(place.lng) : '')
    setStatus(place.status)
    setVisitedOn(place.visited_on ?? '')
    setNote(place.note ?? '')
    setPhotoFile(null)
    setFormError('')
    autoTitleRef.current = null
    setSheetOpen(true)
  }

  async function addPlaceToTimeline(place: BucketPlaceRow) {
    const day = place.visited_on || todayStr
    const { error } = await supabase.from('timeline_events').insert({
      title: `Visited ${place.title} ✈️`,
      event_date: day,
      emoji: '✈️',
      description: place.note ?? null,
    })
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Added to our Timeline! ✨' })
  }

  function openAdd(prefillLat?: number, prefillLng?: number) {
    setOpenDeckStatus(null)
    setEditingPlace(null)
    if (prefillLat !== undefined && prefillLng !== undefined) {
      const guessed = nearestPlaceForCoords(prefillLat, prefillLng)
      setTitle(guessed.name)
      setCityQuery(guessed.label)
      autoTitleRef.current = guessed.name
    } else {
      setTitle('')
      setCityQuery('')
      autoTitleRef.current = null
    }
    setLatStr(prefillLat !== undefined ? String(prefillLat) : '')
    setLngStr(prefillLng !== undefined ? String(prefillLng) : '')
    setStatus('dreaming')
    setVisitedOn('')
    setNote('')
    setPhotoFile(null)
    setFormError('')
    setSheetOpen(true)
  }

  function applyCity(city: CityPreset) {
    setTitle((prev) => (!prev.trim() || prev === autoTitleRef.current ? city.name : prev))
    autoTitleRef.current = city.name
    setLatStr(String(city.lat))
    setLngStr(String(city.lng))
    setCityQuery(`${city.name}, ${city.country}`)
  }

  function onMapClick(e: MouseEvent<SVGSVGElement>) {
    if (!tapToPlace) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = ((e.clientX - rect.left) / rect.width) * MAP_W
    const y = ((e.clientY - rect.top) / rect.height) * MAP_H
    const { lat, lng } = unprojectSvg(x, y, MAP_W, MAP_H)
    setTapToPlace(false)
    openAdd(lat, lng)
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setFormError('')
    if (!file) {
      setPhotoFile(null)
      return
    }
    if (!isPhotoFile(file)) {
      setFormError('Please pick a photo file.')
      return
    }
    setPhotoFile(file)
  }

  async function savePlace(e: FormEvent) {
    e.preventDefault()
    if (busy || !meId) return
    const trimmedTitle = title.trim()
    const trimmedNote = note.trim()
    if (!trimmedTitle || trimmedTitle.length > 80) {
      setFormError('Give this place a short name (1–80 characters).')
      return
    }
    if (trimmedNote.length > 500) {
      setFormError('Please keep the note under 500 characters.')
      return
    }

    const lat = latStr.trim() === '' ? null : Number(latStr)
    const lng = lngStr.trim() === '' ? null : Number(lngStr)
    if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
      setFormError('Latitude must be between -90 and 90.')
      return
    }
    if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      setFormError('Longitude must be between -180 and 180.')
      return
    }

    setBusy(true)
    setFormError('')
    try {
      const nextVisitedOn = status === 'visited' ? visitedOn || todayStr : null

      if (editingPlace) {
        let uploadedPath: string | null = null
        if (photoFile) {
          const compressed = await compressImage(photoFile)
          const path = `bucket/${meId}/${makeUuid()}.${imageExtensionFor(compressed)}`
          const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
            contentType: compressed.type || 'image/webp',
            upsert: false,
          })
          if (upErr) throw upErr
          uploadedPath = path
        }
        const patch: Record<string, unknown> = {
          title: trimmedTitle,
          lat,
          lng,
          status,
          visited_on: nextVisitedOn,
          note: trimmedNote || null,
        }
        if (uploadedPath) patch.photo_path = uploadedPath
        const { error: updErr } = await supabase.from('bucket_places').update(patch).eq('id', editingPlace.id)
        if (updErr) {
          if (uploadedPath) void supabase.storage.from('memories').remove([uploadedPath]).catch(() => undefined)
          throw updErr
        }
        if (uploadedPath && editingPlace.photo_path && editingPlace.photo_path !== uploadedPath) {
          void supabase.storage.from('memories').remove([editingPlace.photo_path]).catch(() => undefined)
        }
        setSheetOpen(false)
        setEditingPlace(null)
        softHaptic()
        show({ message: 'Place updated! 🗺️' })
        await Promise.all([loaded.reload(), refresh()])
        return
      }

      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const path = `bucket/${meId}/${makeUuid()}.${imageExtensionFor(compressed)}`
        const result = await uploadWithRollback({
          bucket: 'memories',
          path,
          file: compressed,
          contentType: compressed.type || 'image/webp',
          insertRow: async () =>
            await supabase
              .from('bucket_places')
              .insert({
                title: trimmedTitle,
                lat,
                lng,
                status,
                visited_on: nextVisitedOn,
                note: trimmedNote || null,
                photo_path: path,
              })
              .select('id')
              .single(),
        })
        if (result.error) throw result.error
        const insertedId = (result.data as { id?: string } | undefined)?.id ?? makeUuid()
        softHaptic()
        show({ message: 'Pinned to our bucket list! 🗺️' })
        void sendPushNotice({
          type: 'bucketList',
          title: `🗺️ ${myName} pinned ${trimmedTitle}`,
          body: status === 'visited' ? 'Stamped as visited on the map!' : 'Added a new dream destination.',
          url: PATHS.bucketList,
          tag: `bucket-${insertedId}`,
        })
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('bucket_places')
          .insert({
            title: trimmedTitle,
            lat,
            lng,
            status,
            visited_on: nextVisitedOn,
            note: trimmedNote || null,
          })
          .select('id')
          .single()
        if (insErr) throw insErr
        const insertedId = (inserted as { id?: string } | null)?.id ?? makeUuid()
        softHaptic()
        show({ message: 'Pinned to our bucket list! 🗺️' })
        void sendPushNotice({
          type: 'bucketList',
          title: `🗺️ ${myName} pinned ${trimmedTitle}`,
          body: status === 'visited' ? 'Stamped as visited on the map!' : 'Added a new dream destination.',
          url: PATHS.bucketList,
          tag: `bucket-${insertedId}`,
        })
      }

      setSheetOpen(false)
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function toggleVisited(place: BucketPlaceRow) {
    const nextStatus = place.status === 'visited' ? 'dreaming' : 'visited'
    try {
      const { error } = await supabase
        .from('bucket_places')
        .update({
          status: nextStatus,
          visited_on: nextStatus === 'visited' ? place.visited_on || todayStr : null,
        })
        .eq('id', place.id)
      if (error) throw error
      softHaptic()
      show({ message: nextStatus === 'visited' ? `Stamped ${place.title} as visited! ✈️` : 'Moved back to dreaming.' })
      if (nextStatus === 'visited') {
        void sendPushNotice({
          type: 'bucketList',
          title: `📍 Stamped ${place.title} as visited!`,
          body: 'Open Bucket List Map to celebrate.',
          url: PATHS.bucketList,
          tag: `bucket-${place.id}`,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function deletePlace(place: BucketPlaceRow) {
    if (place.created_by !== meId) return
    setConfirmDeleteId(null)
    try {
      // C2: only remove Storage file when DB delete actually deleted a row.
      const { data, error } = await supabase.from('bucket_places').delete().eq('id', place.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        if (place.photo_path) {
          void supabase.storage.from('memories').remove([place.photo_path]).catch(() => undefined)
        }
        if (selectedId === place.id) setSelectedId(null)
        show({ message: 'Place removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <ModuleHeaderAction>
        <button type="button" className="btn-primary !min-h-[44px] !px-4 text-sm" onClick={() => openAdd()}>
          + Add place
        </button>
      </ModuleHeaderAction>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm text-ink-soft">
          Dream destinations and places we&apos;ve stamped
        </p>
        <button
          type="button"
          aria-pressed={tapToPlace}
          className={tapToPlace ? 'btn-primary !min-h-[44px] !px-4 text-sm' : 'btn-soft !min-h-[44px] !px-4 text-sm'}
          onClick={() => setTapToPlace((v) => !v)}
        >
          {tapToPlace ? 'Tap the map…' : 'Tap map to place'}
        </button>
      </div>

      {/* Passport header strip (§5.3) */}
      {(() => {
        const visitedPlaces = places.filter((p) => p.status === 'visited')
        const dreamingCount = places.length - visitedPlaces.length
        return (
          <div className="card flex flex-col gap-2.5 !px-4 !py-3" aria-label="Travel passport summary">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-heading text-sm font-semibold text-ink">
                🗺️ {visitedPlaces.length} visited · {dreamingCount} dreaming
              </span>
              {visitedPlaces.length > 0 && (
                <span className="text-xs text-ink-soft">Tap a stamp to locate</span>
              )}
            </div>
            {visitedPlaces.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {visitedPlaces.map((vp, idx) => (
                  <button
                    key={`stamp-${vp.id}`}
                    type="button"
                    className={`passport-stamp ${idx % 2 === 0 ? 'passport-stamp-left' : 'passport-stamp-right'}`}
                    onClick={() => {
                      setSelectedId(vp.id)
                      mapWrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }}
                  >
                    VISITED · {vp.title.toUpperCase()} ✈️
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })()}

      {/* Filter chips */}
      <div className="segmented-tray grid grid-cols-3 sm:inline-grid sm:self-start" role="group" aria-label="Filter bucket list places">
        {(['all', 'dreaming', 'visited'] as const).map((key) => {
          const count =
            key === 'all' ? places.length : places.filter((p) => p.status === key).length
          const label = key === 'all' ? 'All' : key === 'dreaming' ? 'Dreaming' : 'Visited'
          return (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`segmented-btn !px-3 text-xs sm:text-sm ${filter === key ? 'segmented-btn-active' : ''}`}
            >
              {label} ({count})
            </button>
          )
        })}
      </div>

      {/* Offline pastel SVG world map */}
      <div ref={mapWrapRef} className="bucket-map-wrap scroll-panel card !p-3">
        <svg
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          role="img"
          aria-label="Pastel world map of bucket list places"
          className={`w-full rounded-2xl ${tapToPlace ? 'cursor-crosshair' : ''}`}
          onClick={onMapClick}
        >
          <rect x="0" y="0" width={MAP_W} height={MAP_H} className="bucket-map-ocean" />
          {[125, 250, 375].map((y) => (
            <line key={`lat-${y}`} x1="0" y1={y} x2={MAP_W} y2={y} className="bucket-map-grid" />
          ))}
          {[200, 400, 600, 800].map((x) => (
            <line key={`lng-${x}`} x1={x} y1="0" x2={x} y2={MAP_H} className="bucket-map-grid" />
          ))}
          {CONTINENT_PATHS.map((d, i) => (
            <path key={`land-${i}`} d={d} strokeLinejoin="round" className="bucket-map-land" />
          ))}
          {visitedTrailPath && (
            <path
              d={visitedTrailPath}
              fill="none"
              stroke="var(--primary)"
              strokeWidth={2}
              strokeDasharray="5 6"
              opacity={0.55}
              className="pointer-events-none"
            />
          )}
          {clusteredPins.map((cluster) => {
            if (cluster.items.length > 1) {
              return (
                <g
                  key={`cluster-${cluster.key}`}
                  transform={`translate(${cluster.x.toFixed(1)}, ${cluster.y.toFixed(1)})`}
                  className="cursor-pointer"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    setSelectedId(cluster.items[0].id)
                  }}
                >
                  <title>{cluster.items.map((i) => i.title).join(', ')}</title>
                  <circle r={13} className="bucket-pin-visited" />
                  <text y="4" textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor" className="pointer-events-none">
                    {cluster.items.length}
                  </text>
                </g>
              )
            }
            const p = cluster.items[0]
            const { x, y } = projectLatLng(p.lat, p.lng, MAP_W, MAP_H)
            const active = selectedId === p.id
            const isVisited = p.status === 'visited'
            return (
              <g
                key={p.id}
                transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}
                className="cursor-pointer"
                onClick={(ev) => {
                  ev.stopPropagation()
                  setSelectedId(p.id)
                }}
              >
                <title>{`${p.title} (${isVisited ? 'Visited' : 'Dreaming'})`}</title>
                {active && <circle r={16} className="bucket-pin-halo pointer-events-none" />}
                <circle
                  r={active ? 11.5 : 10}
                  className={active ? 'bucket-pin-selected' : isVisited ? 'bucket-pin-visited' : 'bucket-pin'}
                />
                <text y="4" textAnchor="middle" fontSize="11" fill="currentColor" className="pointer-events-none">
                  {isVisited ? '✓' : '•'}
                </text>
                {active && (
                  <g
                    transform="translate(0, -11)"
                    data-pin-marker="teardrop"
                    className="bucket-pin-teardrop pointer-events-none"
                    aria-hidden="true"
                  >
                    <path
                      d="M 0 0 C -2.4 -5 -11 -12 -11 -19 A 11 11 0 1 1 11 -19 C 11 -12 2.4 -5 0 0 Z"
                      className="bucket-pin-teardrop-body"
                    />
                    <circle cx="0" cy="-19" r="4.6" className="bucket-pin-teardrop-hole" />
                  </g>
                )}
              </g>
            )
          })}
        </svg>
        {selectedPlace && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-3 text-sm">
            <div>
              <strong className="text-ink">{selectedPlace.title}</strong>{' '}
              <span className="text-ink-soft">
                · {selectedPlace.status === 'visited' ? 'Visited ✓' : 'Dreaming 💭'}
                {selectedPlace.visited_on ? ` (${formatShortDate(selectedPlace.visited_on)})` : ''}
              </span>
            </div>
            <button type="button" className="btn-soft !min-h-[44px] !px-3 text-xs" onClick={() => setSelectedId(null)}>
              Clear pin
            </button>
          </div>
        )}
      </div>

      {filteredPlaces.length === 0 ? (
        <EmptyState title="No places pinned here yet">
          Search a city, tap the map, or add a dream spot you want to visit together!
        </EmptyState>
      ) : filter === 'all' ? (
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-5 sm:gap-x-5">
          {placeGroups.map((group) => (
            <div key={group.status} className="flex min-w-0 flex-col">
              <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
                <span className="truncate font-heading text-xs font-semibold text-ink sm:text-sm">
                  {group.emoji} {group.label}
                </span>
                <span className="shrink-0 rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-ink-soft">
                  {group.items.length}
                </span>
              </div>
              <div className="adventure-deck-wrap bucket-deck-wrap" data-deck-count={group.items.length}>
                {group.items.length >= 3 && (
                  <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-2" />
                )}
                {group.items.length >= 2 && (
                  <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-1" />
                )}
                <button
                  type="button"
                  onClick={() => setOpenDeckStatus(group.status)}
                  aria-label={`Open ${group.label} places (${group.items.length})`}
                  className="adventure-deck-front wishlist-deck-card card flex w-full flex-col justify-between gap-2 !p-3 text-left"
                >
                  <span className="w-fit rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                    {group.items.length} {group.items.length === 1 ? 'place' : 'places'}
                  </span>
                  <p className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink sm:text-sm">
                    {group.items[0].title}
                  </p>
                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary">
                    <span>Tap to open</span>
                    <ChevronRightIcon className="h-3.5 w-3.5 shrink-0" />
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {filteredPlaces.map(renderPlaceCard)}
        </div>
      )}

      {/* Status Deck Popup Window (All view) */}
      <Sheet
        open={Boolean(activeDeck)}
        onClose={() => setOpenDeckStatus(null)}
        title={activeDeck ? `${activeDeck.emoji} ${activeDeck.label}` : 'Places'}
        autoFocusField={false}
      >
        {activeDeck && (
          <div className="bucket-deck-list flex flex-col gap-3">
            {activeDeck.items.map(renderPlaceCard)}
          </div>
        )}
      </Sheet>

      <Sheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false)
          setEditingPlace(null)
        }}
        title={editingPlace ? 'Edit place' : 'Add a dream place'}
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void savePlace(e)}>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Find a place online</span>
            <PlaceSearchInput
              placeholder="Search any city or town…"
              onSelect={(res) => {
                setTitle((prev) => (!prev.trim() || prev === autoTitleRef.current ? res.name : prev))
                autoTitleRef.current = res.name
                setLatStr(String(res.lat))
                setLngStr(String(res.lng))
                setCityQuery(res.label)
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="bucket-city-search" className="text-sm font-semibold text-ink">
              Quick city lookup (offline)
            </label>
            <input
              id="bucket-city-search"
              type="text"
              className="field"
              placeholder="Search Bali, Maldives, Paris…"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
            />
            {cityMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {cityMatches.map((city) => (
                  <button
                    key={`${city.name}-${city.country}`}
                    type="button"
                    className="btn-soft !min-h-[44px] !px-3 text-xs"
                    onClick={() => applyCity(city)}
                  >
                    {city.name}, {city.country}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="bucket-title" className="text-sm font-semibold text-ink">
              Place name
            </label>
            <input
              id="bucket-title"
              type="text"
              maxLength={80}
              className="field"
              placeholder="Sunset dinner in Bali…"
              value={title}
              onChange={(e) => {
                autoTitleRef.current = null
                setTitle(e.target.value)
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="bucket-lat" className="text-sm font-semibold text-ink">
                Latitude (optional)
              </label>
              <input
                id="bucket-lat"
                type="number"
                step="any"
                min={-90}
                max={90}
                className="field"
                placeholder="35.0116"
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="bucket-lng" className="text-sm font-semibold text-ink">
                Longitude (optional)
              </label>
              <input
                id="bucket-lng"
                type="number"
                step="any"
                min={-180}
                max={180}
                className="field"
                placeholder="135.7681"
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
              />
            </div>
          </div>

          <div className="segmented-tray grid grid-cols-2 sm:inline-grid sm:self-start" role="group" aria-label="Place status">
            <button
              type="button"
              aria-pressed={status === 'dreaming'}
              className={`segmented-btn !px-4 ${status === 'dreaming' ? 'segmented-btn-active' : ''}`}
              onClick={() => setStatus('dreaming')}
            >
              Dreaming 💭
            </button>
            <button
              type="button"
              aria-pressed={status === 'visited'}
              className={`segmented-btn !px-4 ${status === 'visited' ? 'segmented-btn-active' : ''}`}
              onClick={() => setStatus('visited')}
            >
              Visited ✓
            </button>
          </div>

          {status === 'visited' && (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-ink">Visited date</span>
              <CozyDatePicker
                value={visitedOn}
                allowPast
                clearable
                placeholder="📅 Pick visited date"
                onChange={setVisitedOn}
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label htmlFor="bucket-note" className="text-sm font-semibold text-ink">
              Note (optional)
            </label>
            <textarea
              id="bucket-note"
              rows={2}
              maxLength={500}
              className="field min-h-[72px]"
              placeholder="What do we want to see or try together?…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Photo (optional)</span>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="bucket-photo" className="file-drop-pill flex-1 text-sm font-semibold text-ink">
                <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  {photoFile ? photoFile.name : 'Choose a place photo'}
                </span>
                <input
                  id="bucket-photo"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={onPickPhoto}
                />
              </label>
              {photoFile && (
                <button
                  type="button"
                  onClick={() => setPhotoFile(null)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft hover:text-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : editingPlace ? 'Save changes' : 'Pin place'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
