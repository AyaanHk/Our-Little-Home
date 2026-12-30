import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { ChevronRightIcon, CloseIcon, PhotoUploadIcon, WheelPointerIcon } from '../../components/CuteIcons'
import {
  ADVENTURE_CATEGORIES,
  averageAdventureRating,
  computeWheelRotation,
  pickWheelWinner,
  type AdventureCategory,
  type AdventureIdeaRow,
} from '../../lib/adventures'
import { STARTER_WHEEL_IDEAS } from '../../lib/contentPack'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor, isPhotoFile } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const ADV_COLUMNS =
  'id, created_at, created_by, title, category, long_distance_ok, status, done_on, rating_a, rating_b, photo_path'

const WHEEL_R = 148
const WHEEL_C = 160
const SPIN_DURATION_MS = 3800

function secureRandomUnit(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return buf[0] / 0x100000000
  }
  return Math.random()
}

function slicePath(index: number, total: number): string {
  const startAngle = ((index / total) * 360 - 90) * (Math.PI / 180)
  const endAngle = (((index + 1) / total) * 360 - 90) * (Math.PI / 180)
  const x1 = WHEEL_C + WHEEL_R * Math.cos(startAngle)
  const y1 = WHEEL_C + WHEEL_R * Math.sin(startAngle)
  const x2 = WHEEL_C + WHEEL_R * Math.cos(endAngle)
  const y2 = WHEEL_C + WHEEL_R * Math.sin(endAngle)
  const largeArc = 360 / total > 180 ? 1 : 0
  return `M ${WHEEL_C} ${WHEEL_C} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${WHEEL_R} ${WHEEL_R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`
}

function labelCoords(index: number, total: number): { x: number; y: number; deg: number } {
  const midDeg = ((index + 0.5) / total) * 360
  const rad = (midDeg - 90) * (Math.PI / 180)
  return {
    x: WHEEL_C + WHEEL_R * 0.6 * Math.cos(rad),
    y: WHEEL_C + WHEEL_R * 0.6 * Math.sin(rad),
    deg: midDeg - 90,
  }
}

function loadExcludedIds(storageKey: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === 'string'))
  } catch {
    return new Set()
  }
}

function saveExcludedIds(storageKey: string, ids: Set<string>): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(Array.from(ids)))
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

export function AdventureWheelTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myRole = profile?.role ?? 'a'
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')
  const timeZone = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(timeZone)
  const excludedKey = `olc:wheel-excluded:${meId || 'anon'}`

  const [category, setCategory] = useState<'all' | AdventureCategory>('all')
  const [longDistanceOnly, setLongDistanceOnly] = useState(false)
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => loadExcludedIds(excludedKey))
  const [openDeckCategory, setOpenDeckCategory] = useState<AdventureCategory | null>(null)
  const [selectedMenuOpen, setSelectedMenuOpen] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [winner, setWinner] = useState<AdventureIdeaRow | null>(null)
  const [spinning, setSpinning] = useState(false)
  const spinTimerRef = useRef<number | null>(null)
  const [ratingTargetId, setRatingTargetId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)

  useEffect(() => {
    setExcludedIds(loadExcludedIds(excludedKey))
  }, [excludedKey])

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current)
    }
  }, [])

  const [addOpen, setAddOpen] = useState(false)
  const [editingIdea, setEditingIdea] = useState<AdventureIdeaRow | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [newCategory, setNewCategory] = useState<AdventureCategory>('romantic')
  const [newLd, setNewLd] = useState(false)
  const [addError, setAddError] = useState('')
  const [addBusy, setAddBusy] = useState(false)

  const [doneTarget, setDoneTarget] = useState<AdventureIdeaRow | null>(null)
  const [doneOn, setDoneOn] = useState(todayStr)
  const [doneRating, setDoneRating] = useState<number>(5)
  const [donePhoto, setDonePhoto] = useState<File | null>(null)
  const [doneError, setDoneError] = useState('')
  const [doneBusy, setDoneBusy] = useState(false)

  const loaded = useLoad<AdventureIdeaRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('adventure_ideas')
        .select(ADV_COLUMNS)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AdventureIdeaRow[]
    },
    `adventures-wheel|${meId}`,
  )

  useRealtimeTables(['adventure_ideas'], () => {
    void loaded.reload()
  })

  const allIdeas = useMemo(() => loaded.data ?? [], [loaded.data])
  const activeIdeas = useMemo(() => {
    return allIdeas.filter((idea) => {
      if (idea.status !== 'idea') return false
      if (category !== 'all' && idea.category !== category) return false
      if (longDistanceOnly && !idea.long_distance_ok) return false
      return true
    })
  }, [allIdeas, category, longDistanceOnly])

  const wheelIdeas = useMemo(
    () => activeIdeas.filter((idea) => !excludedIds.has(idea.id)),
    [activeIdeas, excludedIds],
  )

  const groupedActiveIdeas = useMemo(() => {
    const groups = new Map<AdventureCategory, AdventureIdeaRow[]>()
    for (const idea of activeIdeas) {
      const catId: AdventureCategory =
        idea.category && ADVENTURE_CATEGORIES.some((c) => c.id === idea.category)
          ? idea.category
          : 'other'
      const list = groups.get(catId) ?? []
      list.push(idea)
      groups.set(catId, list)
    }
    return ADVENTURE_CATEGORIES
      .filter((cat) => (groups.get(cat.id)?.length ?? 0) > 0)
      .map((cat) => ({ cat, items: groups.get(cat.id)! }))
  }, [activeIdeas])

  const activeDeck = useMemo(
    () => (openDeckCategory ? groupedActiveIdeas.find((g) => g.cat.id === openDeckCategory) ?? null : null),
    [groupedActiveIdeas, openDeckCategory],
  )

  useEffect(() => {
    if (openDeckCategory && !activeDeck) setOpenDeckCategory(null)
  }, [openDeckCategory, activeDeck])

  useEffect(() => {
    if (winner && !wheelIdeas.some((idea) => idea.id === winner.id)) {
      setWinner(null)
    }
  }, [winner, wheelIdeas])

  const completedIdeas = useMemo(
    () => allIdeas.filter((idea) => idea.status === 'done'),
    [allIdeas],
  )

  const ratingTarget = useMemo(
    () => (ratingTargetId ? completedIdeas.find((i) => i.id === ratingTargetId) ?? null : null),
    [completedIdeas, ratingTargetId],
  )

  const activeCategoryDef = useMemo(
    () => (category === 'all' ? null : ADVENTURE_CATEGORIES.find((c) => c.id === category) ?? null),
    [category],
  )

  const winnerCat = useMemo(
    () => (winner ? ADVENTURE_CATEGORIES.find((c) => c.id === winner.category) ?? null : null),
    [winner],
  )

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  function updateExcluded(mutator: (next: Set<string>) => void) {
    setExcludedIds((prev) => {
      const next = new Set(prev)
      mutator(next)
      saveExcludedIds(excludedKey, next)
      return next
    })
  }

  function toggleInWheel(id: string) {
    setConfirmBulkDelete(false)
    updateExcluded((next) => {
      if (next.has(id)) next.delete(id)
      else next.add(id)
    })
  }

  function setManyInWheel(ids: readonly string[], include: boolean) {
    updateExcluded((next) => {
      for (const id of ids) {
        if (include) next.delete(id)
        else next.add(id)
      }
    })
  }

  function spin() {
    if (spinning || wheelIdeas.length === 0) return
    const picked = pickWheelWinner(wheelIdeas, secureRandomUnit())
    if (!picked) return
    const extraTurns = 5 + Math.floor(secureRandomUnit() * 3)
    const nextRot = computeWheelRotation(rotation, picked.index, wheelIdeas.length, extraTurns)
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current)
      spinTimerRef.current = null
    }
    setWinner(null)
    setSpinning(true)
    setRotation(nextRot)
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    spinTimerRef.current = window.setTimeout(() => {
      spinTimerRef.current = null
      setSpinning(false)
      setWinner(picked.item)
      softHaptic()
    }, prefersReduced ? 50 : SPIN_DURATION_MS)
  }

  function openEditIdea(idea: AdventureIdeaRow) {
    setEditingIdea(idea)
    setNewTitle(idea.title)
    setNewCategory(idea.category ?? 'romantic')
    setNewLd(idea.long_distance_ok)
    setAddError('')
    setAddOpen(true)
  }

  async function addIdea(e: FormEvent) {
    e.preventDefault()
    if (addBusy) return
    const trimmed = newTitle.trim()
    if (!trimmed || trimmed.length > 100) {
      setAddError('Write an adventure idea (1–100 characters).')
      return
    }
    setAddBusy(true)
    setAddError('')
    try {
      if (editingIdea) {
        const { error } = await supabase
          .from('adventure_ideas')
          .update({ title: trimmed, category: newCategory, long_distance_ok: newLd })
          .eq('id', editingIdea.id)
        if (error) throw error
        setEditingIdea(null)
        setNewTitle('')
        setNewLd(false)
        setAddOpen(false)
        softHaptic()
        show({ message: 'Idea updated! 🎡' })
        await loaded.reload()
        return
      }
      const { error } = await supabase.from('adventure_ideas').insert({
        title: trimmed,
        category: newCategory,
        long_distance_ok: newLd,
      })
      if (error) throw error
      setNewTitle('')
      setNewLd(false)
      setAddOpen(false)
      softHaptic()
      show({ message: 'Added to the wheel! 🎡' })
      await loaded.reload()
    } catch {
      setAddError(SAVE_PROBLEM)
    } finally {
      setAddBusy(false)
    }
  }

  function openDoneSheet(idea: AdventureIdeaRow) {
    setDoneTarget(idea)
    setDoneOn(idea.done_on ?? todayStr)
    const existingMine = myRole === 'a' ? idea.rating_a : idea.rating_b
    setDoneRating(existingMine ?? 5)
    setDonePhoto(null)
    setDoneError('')
  }

  function onPickDonePhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setDoneError('')
    if (!file) {
      setDonePhoto(null)
      return
    }
    if (!isPhotoFile(file)) {
      setDoneError('Please pick a photo file.')
      return
    }
    setDonePhoto(file)
  }

  async function submitDone(e: FormEvent) {
    e.preventDefault()
    if (!doneTarget || doneBusy || !meId) return
    setDoneBusy(true)
    setDoneError('')
    let uploadedPath: string | null = null
    try {
      if (donePhoto) {
        const compressed = await compressImage(donePhoto)
        const path = `adventures/${meId}/${makeUuid()}.${imageExtensionFor(compressed)}`
        const { error: upErr } = await supabase.storage.from('memories').upload(path, compressed, {
          contentType: compressed.type || 'image/webp',
          upsert: false,
        })
        if (upErr) throw upErr
        uploadedPath = path
      }

      const patch: Record<string, unknown> = {
        status: 'done',
        done_on: doneOn || todayStr,
        ...(myRole === 'a' ? { rating_a: doneRating } : { rating_b: doneRating }),
      }
      if (uploadedPath) patch.photo_path = uploadedPath

      const { error: updErr } = await supabase.from('adventure_ideas').update(patch).eq('id', doneTarget.id)
      if (updErr) {
        if (uploadedPath) {
          void supabase.storage.from('memories').remove([uploadedPath]).catch(() => undefined)
        }
        throw updErr
      }
      if (uploadedPath && doneTarget.photo_path && doneTarget.photo_path !== uploadedPath) {
        void supabase.storage.from('memories').remove([doneTarget.photo_path]).catch(() => undefined)
      }

      const doneTitle = doneTarget.title
      const doneId = doneTarget.id
      setDoneTarget(null)
      setWinner((prev) => (prev?.id === doneId ? null : prev))
      softHaptic()
      show({ message: `We did "${doneTitle}"! ✨` })
      void sendPushNotice({
        type: 'adventureWheel',
        title: `🎡 ${myName} marked "${doneTitle}" done!`,
        body: 'Add your heart rating in Adventure Wheel.',
        url: PATHS.adventureWheel,
        tag: `adventure-${doneId}`,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      setDoneError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setDoneBusy(false)
    }
  }

  async function updateMyRating(idea: AdventureIdeaRow, rating: number) {
    try {
      const patch = myRole === 'a' ? { rating_a: rating } : { rating_b: rating }
      const { error } = await supabase.from('adventure_ideas').update(patch).eq('id', idea.id)
      if (error) throw error
      softHaptic()
      await loaded.reload()
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function deleteIdea(idea: AdventureIdeaRow) {
    setConfirmDeleteId(null)
    try {
      const { data, error } = await supabase.from('adventure_ideas').delete().eq('id', idea.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        if (idea.photo_path) {
          void supabase.storage.from('memories').remove([idea.photo_path]).catch(() => undefined)
        }
        if (winner?.id === idea.id) setWinner(null)
        if (ratingTargetId === idea.id) setRatingTargetId(null)
        show({
          message: 'Idea removed.',
          actionLabel: 'Undo',
          durationMs: 8000,
          onAction: () => {
            void (async () => {
              const { error: restoreErr } = await supabase.from('adventure_ideas').insert({
                id: idea.id,
                title: idea.title,
                category: idea.category,
                long_distance_ok: idea.long_distance_ok,
                status: idea.status,
                done_on: idea.done_on,
                rating_a: idea.rating_a,
                rating_b: idea.rating_b,
              })
              if (restoreErr) show({ message: SAVE_PROBLEM })
              else await Promise.all([loaded.reload(), refresh()])
            })()
          },
        })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function deleteIdeasBulk(targets: AdventureIdeaRow[]) {
    if (targets.length === 0 || bulkDeleting) return
    setConfirmBulkDelete(false)
    setBulkDeleting(true)
    const ids = targets.map((i) => i.id)
    try {
      const { data, error } = await supabase.from('adventure_ideas').delete().in('id', ids).select('id')
      if (error) throw error
      const deletedIdSet = new Set((data ?? []).map((r) => String((r as { id: string }).id)))
      const deletedItems = targets.filter((i) => deletedIdSet.has(i.id))
      if (deletedItems.length > 0) {
        const photoPaths = deletedItems
          .map((i) => i.photo_path)
          .filter((p): p is string => Boolean(p))
        if (photoPaths.length > 0) {
          void supabase.storage.from('memories').remove(photoPaths).catch(() => undefined)
        }
        if (winner && deletedIdSet.has(winner.id)) setWinner(null)
        if (ratingTargetId && deletedIdSet.has(ratingTargetId)) setRatingTargetId(null)
        updateExcluded((next) => {
          for (const id of deletedIdSet) next.delete(id)
        })
        if (activeDeck && activeDeck.items.every((i) => deletedIdSet.has(i.id))) {
          setOpenDeckCategory(null)
        }
        show({
          message: `${deletedItems.length} ideas removed.`,
          actionLabel: 'Undo',
          durationMs: 8000,
          onAction: () => {
            void (async () => {
              const { error: restoreErr } = await supabase.from('adventure_ideas').insert(
                deletedItems.map((idea) => ({
                  id: idea.id,
                  title: idea.title,
                  category: idea.category,
                  long_distance_ok: idea.long_distance_ok,
                  status: idea.status,
                  done_on: idea.done_on,
                  rating_a: idea.rating_a,
                  rating_b: idea.rating_b,
                })),
              )
              if (restoreErr) show({ message: SAVE_PROBLEM })
              else await Promise.all([loaded.reload(), refresh()])
            })()
          },
        })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setBulkDeleting(false)
    }
  }

  return (
    <div className="adventure-wheel-page mx-auto flex w-full max-w-5xl flex-col gap-4 text-left">
      <ModuleHeaderAction>
        <button
          type="button"
          className="btn-primary shrink-0 !min-h-[44px] !px-4 text-sm"
          onClick={() => {
            setAddError('')
            setAddOpen(true)
          }}
        >
          + Add idea
        </button>
      </ModuleHeaderAction>
      <p className="px-1 text-sm text-ink-soft">
        Spin for our next date, then rate it together.
      </p>

      {/* Filters: single scrollable row on phone, cleanly wrapped on laptop */}
      <div className="adventure-filter-strip" role="group" aria-label="Filter adventure ideas">
        <button
          type="button"
          aria-pressed={category === 'all'}
          onClick={() => setCategory('all')}
          className={`filter-chip shrink-0 !min-w-[44px] ${category === 'all' ? 'filter-chip-active' : ''}`}
        >
          All
        </button>
        {ADVENTURE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            aria-pressed={category === cat.id}
            onClick={() => setCategory(cat.id)}
            className={`filter-chip shrink-0 ${category === cat.id ? 'filter-chip-active' : ''}`}
          >
            {cat.emoji} {cat.label}
          </button>
        ))}
        <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-line sm:block" />
        <button
          type="button"
          aria-pressed={longDistanceOnly}
          onClick={() => setLongDistanceOnly((v) => !v)}
          className={`suggestion-chip shrink-0 !min-h-[44px] !px-3.5 text-sm ${longDistanceOnly ? 'suggestion-chip-active' : ''}`}
        >
          💌 Long-distance friendly
        </button>
      </div>

      {/* SVG spin wheel — stacked on phone, side-by-side on laptop */}
      <section className="card adventure-hero !p-4 sm:!p-5">
        {activeIdeas.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <EmptyState bare title="Our wheel is ready for adventures ✨">
              Start fresh or add 40 cozy &amp; romantic starter ideas in one tap!
            </EmptyState>
            <button
              type="button"
              disabled={addBusy}
              className="btn-primary !px-5 text-sm"
              onClick={() => {
                void (async () => {
                  setAddBusy(true)
                  const { error } = await supabase.from('adventure_ideas').insert(
                    STARTER_WHEEL_IDEAS.map((s) => ({
                      title: s.title,
                      category: s.category,
                      long_distance_ok: s.long_distance_ok,
                      status: 'idea',
                    })),
                  )
                  setAddBusy(false)
                  if (error) {
                    show({ message: SAVE_PROBLEM })
                    return
                  }
                  softHaptic()
                  show({ message: 'Added 40 starter ideas to our wheel! 🎉' })
                  await Promise.all([loaded.reload(), refresh()])
                })()
              }}
            >
              Add these 40 to our wheel? 🎡
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[auto_minmax(0,1fr)] md:gap-7">
            <div className="flex flex-col items-center justify-center">
              {wheelIdeas.length === 0 ? (
                <div className="flex max-w-xs flex-col items-center gap-3 py-4 text-center">
                  <EmptyState bare title="No ideas selected for the wheel">
                    Check at least one idea below (or tap a category deck) to add it to the wheel!
                  </EmptyState>
                  <button
                    type="button"
                    className="btn-primary !px-4 text-sm"
                    onClick={() => setManyInWheel(activeIdeas.map((i) => i.id), true)}
                  >
                    Select all ideas
                  </button>
                </div>
              ) : (
                <div className="adventure-wheel-wrap relative mx-auto flex items-center justify-center">
                  <span aria-hidden="true" className="adventure-wheel-pointer">
                    <WheelPointerIcon className="h-7 w-7" />
                  </span>
                  <svg
                    viewBox="0 0 320 320"
                    role="img"
                    aria-label="Adventure spin wheel"
                    className="adventure-wheel-rotor h-full w-full"
                    style={{ transform: `rotate(${rotation}deg)` }}
                  >
                    {wheelIdeas.length === 1 ? (
                      <>
                        <circle cx={WHEEL_C} cy={WHEEL_C} r={WHEEL_R} className="wheel-slice-0" />
                        <text
                          x={WHEEL_C}
                          y={WHEEL_C - 56}
                          textAnchor="middle"
                          fontSize="14"
                          fontWeight="700"
                          className="wheel-label"
                        >
                          {wheelIdeas[0].title.slice(0, 18)}
                        </text>
                      </>
                    ) : (
                      wheelIdeas.map((idea, i) => {
                        const pos = labelCoords(i, wheelIdeas.length)
                        const catEmoji = ADVENTURE_CATEGORIES.find((c) => c.id === idea.category)?.emoji ?? '✨'
                        const sliceLabel = wheelIdeas.length > 8 ? catEmoji : `${catEmoji} ${idea.title.length > 10 ? `${idea.title.slice(0, 9)}…` : idea.title}`
                        return (
                          <g key={idea.id}>
                            <title>{idea.title}</title>
                            <path d={slicePath(i, wheelIdeas.length)} className={`wheel-slice-${i % 6}`} />
                            <text
                              x={pos.x}
                              y={pos.y}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fontSize={wheelIdeas.length > 8 ? '16' : '11'}
                              fontWeight="700"
                              className="wheel-label"
                              transform={`rotate(${pos.deg.toFixed(1)} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`}
                            >
                              {sliceLabel}
                            </text>
                          </g>
                        )
                      })
                    )}
                  </svg>
                  <button
                    type="button"
                    disabled={spinning}
                    onClick={spin}
                    className="btn-primary adventure-wheel-center !min-h-[56px] !min-w-[56px] !rounded-full !px-3 text-sm"
                  >
                    {spinning ? '…' : 'Spin!'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-2.5 text-left">
              {/* Active filter summary (phone & laptop) */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-3.5 py-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink-soft">Showing:</span>
                  <span className="rounded-full bg-card2 px-2.5 py-0.5 text-xs font-semibold text-ink">
                    {activeCategoryDef ? `${activeCategoryDef.emoji} ${activeCategoryDef.label}` : 'All categories'}
                  </span>
                  {longDistanceOnly && (
                    <span className="rounded-full bg-card2 px-2.5 py-0.5 text-xs font-semibold text-primary">
                      💌 Long-distance only
                    </span>
                  )}
                </div>
                {(category !== 'all' || longDistanceOnly) && (
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-2.5 text-xs"
                    onClick={() => {
                      setCategory('all')
                      setLongDistanceOnly(false)
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>

              {/* Wheel-count (opens centered selected menu) and All / None controls */}
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-bg px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedMenuOpen(true)}
                  aria-label={`View selected ideas in wheel (${wheelIdeas.length} of ${activeIdeas.length})`}
                  className="flex min-h-[36px] min-w-0 flex-1 items-center gap-1.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-card2"
                >
                  <span className="truncate text-xs font-semibold text-ink-soft">
                    🎡 {wheelIdeas.length}/{activeIdeas.length} in wheel
                  </span>
                  <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-2.5 text-xs"
                    disabled={wheelIdeas.length === activeIdeas.length}
                    onClick={() => setManyInWheel(activeIdeas.map((i) => i.id), true)}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-2.5 text-xs"
                    disabled={wheelIdeas.length === 0}
                    onClick={() => setManyInWheel(activeIdeas.map((i) => i.id), false)}
                  >
                    None
                  </button>
                </div>
              </div>

              {/* Spin readout */}
              {spinning && (
                <div className="quiz-reveal-card rounded-2xl px-4 py-3 text-center" aria-live="polite">
                  <p className="text-sm font-semibold text-ink-soft">Spinning the wheel…</p>
                </div>
              )}

              {!spinning && winner && (
                <div
                  className="quiz-reveal-card flex w-full flex-col items-center gap-1.5 rounded-2xl px-4 py-3 text-center"
                  aria-live="polite"
                >
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">
                      Picked for us
                    </span>
                    {winnerCat && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink">
                        <span aria-hidden="true">{winnerCat.emoji}</span>
                        {winnerCat.label}
                      </span>
                    )}
                    {winner.long_distance_ok && (
                      <span
                        className="inline-flex items-center rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-primary"
                        title="Long-distance friendly"
                        aria-label="Long-distance friendly"
                      >
                        💌
                      </span>
                    )}
                  </div>
                  <p className="font-heading text-base font-semibold leading-snug text-ink sm:text-lg">
                    {winner.title}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link
                      to={`${PATHS.datePlanner}?title=${encodeURIComponent(winner.title)}&ideaId=${encodeURIComponent(winner.id)}`}
                      className="btn-primary !min-h-[38px] !px-3.5 text-xs"
                    >
                      Let&apos;s do it 📅
                    </Link>
                    <button type="button" onClick={spin} disabled={spinning} className="btn-soft !min-h-[38px] !px-3 text-xs">
                      Spin again
                    </button>
                    <button type="button" onClick={() => setWinner(null)} className="btn-soft !min-h-[38px] !px-3 text-xs">
                      Not today
                    </button>
                  </div>
                </div>
              )}

              {!spinning && !winner && wheelIdeas.length > 0 && (
                <div className="hidden flex-col gap-1 rounded-2xl bg-bg px-4 py-3 text-left md:flex">
                  <p className="font-heading text-sm font-semibold text-ink">Ready to spin ✨</p>
                  <p className="text-xs text-ink-soft">
                    Tap Spin! on the wheel to pick our next little adventure.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Next to try — corner-fanned category decks in All view, individual cards in single category */}
      {activeIdeas.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Idea list">
          <h3 className="text-left font-heading text-lg font-semibold text-ink">
            Next to try ({activeIdeas.length})
          </h3>

          {category === 'all' ? (
            <div className="grid grid-cols-2 items-stretch gap-x-3.5 gap-y-5 md:grid-cols-3 md:gap-x-5">
              {groupedActiveIdeas.map(({ cat, items }) => {
                const selectedInGroup = items.filter((i) => !excludedIds.has(i.id)).length
                const hasLd = items.some((i) => i.long_distance_ok)
                return (
                  <div key={cat.id} className="flex h-full min-w-0 flex-col">
                    <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                      <span className="min-w-0 truncate text-left font-heading text-xs font-semibold text-ink sm:text-sm">
                        <span aria-hidden="true" className="mr-1">{cat.emoji}</span>
                        {cat.label}
                      </span>
                      <span className="shrink-0 rounded-full bg-card2 px-2 py-0.5 text-right text-xs font-semibold text-ink-soft">
                        {selectedInGroup}/{items.length}
                      </span>
                    </div>
                    <div className="adventure-deck-wrap flex-1" data-deck-count={items.length}>
                      {items.length >= 3 && (
                        <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-2" />
                      )}
                      {items.length >= 2 && (
                        <span aria-hidden="true" className="adventure-deck-layer adventure-deck-layer-1" />
                      )}
                      <button
                        type="button"
                        onClick={() => setOpenDeckCategory(cat.id)}
                        aria-label={`Open ${cat.label} ideas (${items.length})`}
                        className="adventure-deck-front adventure-idea-card card flex h-full w-full flex-col justify-between gap-2 !p-3 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                            {items.length} {items.length === 1 ? 'idea' : 'ideas'}
                          </span>
                          <span className="rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-ink-soft">
                            🎡 {selectedInGroup}
                          </span>
                          {hasLd && (
                            <span
                              className="inline-flex items-center rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-primary"
                              title="Includes long-distance friendly ideas"
                              aria-label="Long-distance friendly"
                            >
                              💌
                            </span>
                          )}
                        </div>
                        <p className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink sm:text-sm">
                          {items[0].title}
                        </p>
                        <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary">
                          <span>Tap to open</span>
                          <ChevronRightIcon className="h-3.5 w-3.5 shrink-0" />
                        </span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 items-stretch gap-3 md:grid-cols-3">
              {activeIdeas.map((idea) => {
                const cat = ADVENTURE_CATEGORIES.find((c) => c.id === idea.category)
                const checked = !excludedIds.has(idea.id)
                return (
                  <article
                    key={idea.id}
                    className={`adventure-idea-card card flex h-full flex-col justify-between gap-1.5 !p-3 text-left transition-opacity ${
                      checked ? '' : 'opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        {cat && (
                          <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft sm:text-xs">
                            <span aria-hidden="true">{cat.emoji}</span>
                            <span className="truncate">{cat.label}</span>
                          </span>
                        )}
                        {idea.long_distance_ok && (
                          <span
                            className="inline-flex items-center rounded-full bg-card2 px-1.5 py-0.5 text-xs font-semibold text-primary"
                            title="Long-distance friendly"
                            aria-label="Long-distance friendly"
                          >
                            💌
                          </span>
                        )}
                      </div>
                      <label className="flex shrink-0 cursor-pointer items-center justify-center rounded-full p-0.5" title={checked ? 'On the wheel' : 'Not on the wheel'}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInWheel(idea.id)}
                          aria-label={`Include ${idea.title} on the wheel`}
                          className="h-4 w-4 accent-[var(--primary)]"
                        />
                      </label>
                    </div>
                    <p className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink sm:text-sm">
                      {idea.title}
                    </p>
                    <div className="flex flex-col gap-1 pt-0.5 sm:flex-row sm:flex-wrap">
                      <button
                        type="button"
                        className="btn-primary !min-h-[44px] w-full !px-2 text-xs sm:w-auto sm:flex-1 sm:text-xs"
                        onClick={() => openDoneSheet(idea)}
                      >
                        We did this!
                      </button>
                      <button
                        type="button"
                        className="btn-soft !min-h-[44px] w-full !px-2 text-xs sm:w-auto sm:text-xs"
                        aria-label={`Edit ${idea.title}`}
                        onClick={() => openEditIdea(idea)}
                      >
                        Edit
                      </button>
                      {confirmDeleteId === idea.id ? (
                        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Confirm delete ${idea.title}`}>
                          <button
                            type="button"
                            className="btn-primary !min-h-[44px] !px-2.5 text-xs"
                            onClick={() => void deleteIdea(idea)}
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            className="btn-soft !min-h-[44px] !px-2.5 text-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn-soft !min-h-[44px] w-full !px-2 text-xs sm:w-auto sm:text-xs"
                          aria-label={`Delete ${idea.title}`}
                          onClick={() => setConfirmDeleteId(idea.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Floating centered menu for currently selected wheel ideas */}
      <Sheet
        open={selectedMenuOpen}
        onClose={() => setSelectedMenuOpen(false)}
        title={`🎡 In the wheel (${wheelIdeas.length})`}
        placement="center"
        autoFocusField={false}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card2 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-ink-soft">
              {wheelIdeas.length} of {activeIdeas.length} selected
            </span>
            {wheelIdeas.length > 0 ? (
              <button
                type="button"
                className="btn-soft !min-h-[44px] !px-3 text-xs"
                onClick={() => setManyInWheel(activeIdeas.map((i) => i.id), false)}
              >
                Clear all
              </button>
            ) : activeIdeas.length > 0 ? (
              <button
                type="button"
                className="btn-soft !min-h-[44px] !px-3 text-xs"
                onClick={() => setManyInWheel(activeIdeas.map((i) => i.id), true)}
              >
                Select all
              </button>
            ) : null}
          </div>

          {wheelIdeas.length === 0 ? (
            <EmptyState bare title="No ideas in the wheel right now">
              Pick ideas below or tap Select all to fill the wheel.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-2.5">
              {wheelIdeas.map((idea) => {
                const cat = ADVENTURE_CATEGORIES.find((c) => c.id === idea.category)
                return (
                  <article key={idea.id} className="card flex flex-col gap-2.5 !p-3.5 text-left">
                    <div className="flex items-start gap-3">
                      <label className="mt-0.5 flex min-h-[28px] min-w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-bg">
                        <input
                          type="checkbox"
                          checked
                          onChange={() => toggleInWheel(idea.id)}
                          aria-label={`Remove ${idea.title} from the wheel`}
                          className="h-4 w-4 accent-[var(--primary)]"
                        />
                      </label>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="break-words text-sm font-semibold leading-snug text-ink">
                          {idea.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cat && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                              <span aria-hidden="true">{cat.emoji}</span>
                              {cat.label}
                            </span>
                          )}
                          {idea.long_distance_ok && (
                            <span className="inline-flex items-center rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-primary">
                              💌 Long-distance
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        className="btn-primary !min-h-[44px] !px-3.5 text-xs"
                        onClick={() => {
                          setSelectedMenuOpen(false)
                          openDoneSheet(idea)
                        }}
                      >
                        We did this!
                      </button>
                      {confirmDeleteId === idea.id ? (
                        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete ${idea.title}`}>
                          <button
                            type="button"
                            className="btn-primary !min-h-[44px] !px-3 text-xs"
                            onClick={() => void deleteIdea(idea)}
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
                          aria-label={`Delete ${idea.title}`}
                          onClick={() => setConfirmDeleteId(idea.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </Sheet>

      {/* Category deck popup window */}
      <Sheet
        open={Boolean(activeDeck)}
        onClose={() => {
          setOpenDeckCategory(null)
          setConfirmBulkDelete(false)
        }}
        title={activeDeck ? `${activeDeck.cat.emoji} ${activeDeck.cat.label}` : 'Ideas'}
        autoFocusField={false}
      >
        {activeDeck && (() => {
          const deckIds = activeDeck.items.map((i) => i.id)
          const selectedIdeas = activeDeck.items.filter((i) => !excludedIds.has(i.id))
          const selectedCount = selectedIdeas.length
          const allSelected = selectedCount === activeDeck.items.length
          return (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card2 px-3.5 py-2.5">
                <span className="text-xs font-semibold text-ink-soft">
                  🎡 {selectedCount} of {activeDeck.items.length} in wheel
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn-soft !min-h-[40px] !px-3 text-xs"
                    onClick={() => {
                      setConfirmBulkDelete(false)
                      setManyInWheel(deckIds, !allSelected)
                    }}
                  >
                    {allSelected ? 'Unselect all' : 'Select all'}
                  </button>
                  {selectedCount > 1 && (
                    confirmBulkDelete ? (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label={`Confirm delete ${selectedCount} selected ideas`}
                      >
                        <button
                          type="button"
                          disabled={bulkDeleting}
                          className="btn-primary !min-h-[40px] !px-3 text-xs"
                          onClick={() => void deleteIdeasBulk(selectedIdeas)}
                        >
                          {bulkDeleting ? 'Deleting…' : `Delete ${selectedCount}`}
                        </button>
                        <button
                          type="button"
                          disabled={bulkDeleting}
                          className="btn-soft !min-h-[40px] !px-3 text-xs"
                          onClick={() => setConfirmBulkDelete(false)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={bulkDeleting}
                        className="btn-soft !min-h-[40px] !px-3 text-xs"
                        aria-label={`Delete ${selectedCount} selected ideas`}
                        onClick={() => setConfirmBulkDelete(true)}
                      >
                        Delete selected ({selectedCount})
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="adventure-deck-list flex flex-col gap-2.5">
                {activeDeck.items.map((idea) => {
                  const checked = !excludedIds.has(idea.id)
                  return (
                    <article
                      key={idea.id}
                      className={`card flex flex-col gap-2.5 !p-3.5 transition-opacity ${
                        checked ? '' : 'opacity-75'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <label className="mt-0.5 flex min-h-[28px] min-w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-bg">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleInWheel(idea.id)}
                            aria-label={`Include ${idea.title} on the wheel`}
                            className="h-4 w-4 accent-[var(--primary)]"
                          />
                        </label>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <p className="break-words text-sm font-semibold leading-snug text-ink">
                            {idea.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium text-ink-soft">
                              {checked ? 'On the wheel' : 'Paused from wheel'}
                            </span>
                            {idea.long_distance_ok && (
                              <span className="inline-flex items-center rounded-full bg-card2 px-2 py-0.5 text-xs font-semibold text-primary">
                                💌 Long-distance
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          className="btn-primary !min-h-[44px] !px-3.5 text-xs"
                          onClick={() => {
                            setOpenDeckCategory(null)
                            openDoneSheet(idea)
                          }}
                        >
                          We did this!
                        </button>
                        {confirmDeleteId === idea.id ? (
                          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete ${idea.title}`}>
                            <button
                              type="button"
                              className="btn-primary !min-h-[44px] !px-3 text-xs"
                              onClick={() => void deleteIdea(idea)}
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
                            aria-label={`Delete ${idea.title}`}
                            onClick={() => setConfirmDeleteId(idea.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          )
        })()}
      </Sheet>

      {/* Completed history — ultra-compact tap-to-rate cards */}
      {completedIdeas.length > 0 && (
        <section className="flex flex-col gap-2.5" aria-label="Completed adventures">
          <h3 className="text-left font-heading text-lg font-semibold text-ink">
            Done together ({completedIdeas.length})
          </h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {completedIdeas.map((idea) => {
              const avg = averageAdventureRating(idea)
              const myRating = myRole === 'a' ? idea.rating_a : idea.rating_b
              const otherRating = myRole === 'a' ? idea.rating_b : idea.rating_a
              return (
                <button
                  key={idea.id}
                  type="button"
                  onClick={() => setRatingTargetId(idea.id)}
                  aria-label={`Open rating for ${idea.title}`}
                  className="adventure-done-card card flex h-full w-full flex-col justify-between gap-1.5 !px-3.5 !py-2.5 text-left"
                >
                  <div className="flex w-full items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                      <span aria-hidden="true" className="mr-1 text-primary">✓</span>
                      {idea.title}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-right text-xs font-semibold text-primary">
                      {avg !== null ? `💗 ${avg}/5` : 'Unrated'}
                    </span>
                  </div>
                  <div className="flex w-full items-center justify-between gap-3 text-xs text-ink-soft">
                    <span className="min-w-0 flex-1 truncate">
                      {idea.done_on ? formatShortDate(idea.done_on) : 'Done'}
                      {idea.photo_path ? ' · 📷' : ''}
                      {myRating !== null || otherRating !== null
                        ? ` · You ${myRating ?? '–'} · ${otherName} ${otherRating ?? '–'}`
                        : ''}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-semibold text-primary">
                      <span>Tap to rate</span>
                      <ChevronRightIcon className="h-3.5 w-3.5 shrink-0" />
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Completed adventure tap-to-rate sheet */}
      <Sheet
        open={Boolean(ratingTarget)}
        onClose={() => setRatingTargetId(null)}
        title={ratingTarget ? ratingTarget.title : 'Rate adventure'}
        autoFocusField={false}
      >
        {ratingTarget && (() => {
          const avg = averageAdventureRating(ratingTarget)
          const myRating = myRole === 'a' ? ratingTarget.rating_a : ratingTarget.rating_b
          const otherRating = myRole === 'a' ? ratingTarget.rating_b : ratingTarget.rating_a
          return (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="quiz-badge-match">Done ✓</span>
                  {ratingTarget.done_on && (
                    <span className="text-xs text-ink-soft">{formatShortDate(ratingTarget.done_on)}</span>
                  )}
                </div>
                {avg !== null && <span className="day-of-us-stamp">Avg {avg}/5</span>}
              </div>

              {ratingTarget.photo_path && (
                <SignedImage
                  bucket="memories"
                  path={ratingTarget.photo_path}
                  alt={ratingTarget.title}
                  fit="contain"
                  expandable
                  downloadName={`adventure-${ratingTarget.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webp`}
                />
              )}

              <div className="flex flex-col gap-1.5 rounded-2xl bg-bg p-3">
                <span className="text-xs font-semibold text-ink-soft">Your rating</span>
                <div className="grid grid-cols-5 gap-1.5" role="group" aria-label={`Rate ${ratingTarget.title}`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={myRating === n}
                      aria-label={`Rate ${n} out of 5 hearts`}
                      className={`btn-soft !min-h-[44px] !min-w-0 !px-1 text-base ${
                        myRating !== null && n <= myRating ? 'border-2 border-primary' : ''
                      }`}
                      onClick={() => void updateMyRating(ratingTarget, n)}
                    >
                      {myRating !== null && n <= myRating ? '💗' : '🤍'}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-ink-soft">
                  {otherName}&apos;s rating: {otherRating !== null ? `${otherRating}/5 💗` : 'Not rated yet'}
                </p>
              </div>

              <div className="flex flex-wrap justify-between gap-2 pt-1">
                {confirmDeleteId === ratingTarget.id ? (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete ${ratingTarget.title}`}>
                    <button
                      type="button"
                      className="btn-primary !min-h-[44px] !px-3.5 text-xs"
                      onClick={() => void deleteIdea(ratingTarget)}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                    onClick={() => setConfirmDeleteId(ratingTarget.id)}
                  >
                    Delete
                  </button>
                )}
                <button type="button" className="btn-primary !px-4 text-sm" onClick={() => setRatingTargetId(null)}>
                  Done
                </button>
              </div>
            </div>
          )
        })()}
      </Sheet>

      {/* Add / Edit idea sheet */}
      <Sheet
        open={addOpen}
        onClose={() => {
          setAddOpen(false)
          setEditingIdea(null)
        }}
        title={editingIdea ? 'Edit adventure idea' : 'Add an adventure idea'}
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void addIdea(e)}>
          <div className="flex flex-col gap-1">
            <label htmlFor="adv-new-title" className="text-sm font-semibold text-ink">
              Idea
            </label>
            <input
              id="adv-new-title"
              type="text"
              maxLength={100}
              className="field"
              placeholder="Candlelit rooftop dinner or stargazing…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Category</span>
            <div className="flex flex-wrap gap-2">
              {ADVENTURE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={newCategory === cat.id}
                  className={newCategory === cat.id ? 'btn-primary !px-3 text-sm' : 'btn-soft !px-3 text-sm'}
                  onClick={() => setNewCategory(cat.id)}
                >
                  {cat.emoji} {cat.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            aria-pressed={newLd}
            className={newLd ? 'btn-primary !px-4 text-sm w-fit' : 'btn-soft !px-4 text-sm w-fit'}
            onClick={() => setNewLd((v) => !v)}
          >
            💌 Long-distance friendly: {newLd ? 'Yes' : 'No'}
          </button>

          {addError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {addError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setAddOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={addBusy} className="btn-primary">
              {addBusy ? 'Saving…' : editingIdea ? 'Save changes' : 'Add idea'}
            </button>
          </div>
        </form>
      </Sheet>

      {/* "We did this!" sheet */}
      <Sheet
        open={Boolean(doneTarget)}
        onClose={() => setDoneTarget(null)}
        title={doneTarget ? `We did: ${doneTarget.title}` : 'We did this!'}
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void submitDone(e)}>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Date</span>
            <CozyDatePicker value={doneOn} allowPast clearable placeholder="📅 Pick date" onChange={setDoneOn} />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Your rating (1–5 hearts)</span>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={doneRating === n}
                  className={
                    doneRating >= n
                      ? 'btn-primary !min-h-[44px] !min-w-0 !px-1 text-sm'
                      : 'btn-soft !min-h-[44px] !min-w-0 !px-1 text-sm'
                  }
                  onClick={() => setDoneRating(n)}
                >
                  {doneRating >= n ? '💗' : '🤍'} {n}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Photo (optional)</span>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="adv-done-photo" className="file-drop-pill flex-1 text-sm font-semibold text-ink">
                <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  {donePhoto ? donePhoto.name : 'Choose a memory photo'}
                </span>
                <input
                  id="adv-done-photo"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={onPickDonePhoto}
                />
              </label>
              {donePhoto && (
                <button
                  type="button"
                  onClick={() => setDonePhoto(null)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft hover:text-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          {doneError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {doneError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setDoneTarget(null)}>
              Cancel
            </button>
            <button type="submit" disabled={doneBusy} className="btn-primary">
              {doneBusy ? 'Saving…' : 'Save memory ✨'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
