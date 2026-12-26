import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDatePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import {
  ADVENTURE_CATEGORIES,
  averageAdventureRating,
  computeWheelRotation,
  pickWheelWinner,
  type AdventureCategory,
  type AdventureIdeaRow,
} from '../../lib/adventures'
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

  const [category, setCategory] = useState<'all' | AdventureCategory>('all')
  const [longDistanceOnly, setLongDistanceOnly] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [winner, setWinner] = useState<AdventureIdeaRow | null>(null)
  const [spinning, setSpinning] = useState(false)
  const spinTimerRef = useRef<number | null>(null)
  const [ratingTargetId, setRatingTargetId] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current)
    }
  }, [])

  const [addOpen, setAddOpen] = useState(false)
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

  const completedIdeas = useMemo(
    () => allIdeas.filter((idea) => idea.status === 'done'),
    [allIdeas],
  )

  const ratingTarget = useMemo(
    () => (ratingTargetId ? completedIdeas.find((i) => i.id === ratingTargetId) ?? null : null),
    [completedIdeas, ratingTargetId],
  )

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  function spin() {
    if (spinning || activeIdeas.length === 0) return
    const picked = pickWheelWinner(activeIdeas, secureRandomUnit())
    if (!picked) return
    const extraTurns = 5 + Math.floor(secureRandomUnit() * 3)
    const nextRot = computeWheelRotation(rotation, picked.index, activeIdeas.length, extraTurns)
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
    try {
      const { data, error } = await supabase.from('adventure_ideas').delete().eq('id', idea.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        if (idea.photo_path) {
          void supabase.storage.from('memories').remove([idea.photo_path]).catch(() => undefined)
        }
        if (winner?.id === idea.id) setWinner(null)
        if (ratingTargetId === idea.id) setRatingTargetId(null)
        show({ message: 'Idea removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Adventure Wheel</h2>
          <p className="text-sm text-ink-soft">
            Can&apos;t pick what to do next? Spin the wheel, then rate it together after!
          </p>
        </div>
        <button
          type="button"
          className="btn-primary !px-4 text-sm"
          onClick={() => {
            setAddError('')
            setAddOpen(true)
          }}
        >
          + Add idea
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter adventure ideas">
        <button
          type="button"
          aria-pressed={category === 'all'}
          onClick={() => setCategory('all')}
          className={category === 'all' ? 'pill-tab bg-primary text-on-primary shadow-soft' : 'pill-tab bg-card2'}
        >
          All
        </button>
        {ADVENTURE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            aria-pressed={category === cat.id}
            onClick={() => setCategory(cat.id)}
            className={category === cat.id ? 'pill-tab bg-primary text-on-primary shadow-soft' : 'pill-tab bg-card2'}
          >
            {cat.emoji} {cat.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={longDistanceOnly}
          onClick={() => setLongDistanceOnly((v) => !v)}
          className={longDistanceOnly ? 'pill-tab bg-primary text-on-primary shadow-soft' : 'pill-tab bg-card2'}
        >
          💌 Long-distance friendly
        </button>
      </div>

      {/* SVG spin wheel */}
      <section className="card flex flex-col items-center gap-4">
        {activeIdeas.length === 0 ? (
          <EmptyState bare title="No ideas match right now">
            Add a romantic, cozy, food, outdoors, or other idea to spin!
          </EmptyState>
        ) : (
          <>
            <div className="adventure-wheel-wrap relative flex items-center justify-center">
              <span aria-hidden="true" className="adventure-wheel-pointer">
                ▼
              </span>
              <svg
                viewBox="0 0 320 320"
                role="img"
                aria-label="Adventure spin wheel"
                className="adventure-wheel-rotor h-full w-full"
                style={{ transform: `rotate(${rotation}deg)` }}
              >
                {activeIdeas.length === 1 ? (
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
                      {activeIdeas[0].title.slice(0, 18)}
                    </text>
                  </>
                ) : (
                  activeIdeas.map((idea, i) => {
                    const pos = labelCoords(i, activeIdeas.length)
                    const shortLabel = idea.title.length > 14 ? `${idea.title.slice(0, 13)}…` : idea.title
                    return (
                      <g key={idea.id}>
                        <path d={slicePath(i, activeIdeas.length)} className={`wheel-slice-${i % 6}`} />
                        <text
                          x={pos.x}
                          y={pos.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="11"
                          fontWeight="700"
                          className="wheel-label"
                          transform={`rotate(${pos.deg.toFixed(1)} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`}
                        >
                          {shortLabel}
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

            {spinning && (
              <p className="text-sm font-semibold text-ink-soft" aria-live="polite">
                Spinning the wheel…
              </p>
            )}

            {!spinning && winner && (
              <div className="quiz-reveal-card flex w-full max-w-md flex-wrap items-center justify-between gap-3 rounded-2xl p-4" aria-live="polite">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Picked for us</p>
                  <p className="font-heading text-lg font-semibold text-ink">{winner.title}</p>
                </div>
                <button type="button" className="btn-primary !px-4 text-sm" onClick={() => openDoneSheet(winner)}>
                  We did this! ✨
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Active ideas list */}
      {activeIdeas.length > 0 && (
        <section className="flex flex-col gap-2.5" aria-label="Idea list">
          <h3 className="font-heading text-lg font-semibold">Up next ({activeIdeas.length})</h3>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {activeIdeas.map((idea) => {
              const cat = ADVENTURE_CATEGORIES.find((c) => c.id === idea.category)
              return (
                <article
                  key={idea.id}
                  className="adventure-idea-card card flex flex-col justify-between gap-1.5 !p-3"
                >
                  <div className="flex flex-wrap items-center gap-1">
                    {cat && (
                      <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-card2 px-2 py-0.5 text-[10px] font-semibold text-ink-soft sm:text-xs">
                        <span aria-hidden="true">{cat.emoji}</span>
                        <span className="truncate">{cat.label}</span>
                      </span>
                    )}
                    {idea.long_distance_ok && (
                      <span
                        className="inline-flex items-center rounded-full bg-card2 px-1.5 py-0.5 text-[10px] font-semibold text-primary"
                        title="Long-distance friendly"
                        aria-label="Long-distance friendly"
                      >
                        💌
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink sm:text-sm">
                    {idea.title}
                  </p>
                  <div className="flex flex-col gap-1 pt-0.5 sm:flex-row sm:flex-wrap">
                    <button
                      type="button"
                      className="btn-primary !min-h-[34px] w-full !px-2 text-[11px] sm:!min-h-[36px] sm:w-auto sm:flex-1 sm:text-xs"
                      onClick={() => openDoneSheet(idea)}
                    >
                      We did this!
                    </button>
                    <button
                      type="button"
                      className="btn-soft !min-h-[32px] w-full !px-2 text-[11px] sm:!min-h-[36px] sm:w-auto sm:text-xs"
                      aria-label={`Delete ${idea.title}`}
                      onClick={() => void deleteIdea(idea)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}

      {/* Completed history — ultra-compact tap-to-rate cards */}
      {completedIdeas.length > 0 && (
        <section className="flex flex-col gap-2.5" aria-label="Completed adventures">
          <h3 className="font-heading text-lg font-semibold">Done together ({completedIdeas.length})</h3>
          <div className="grid gap-2 sm:grid-cols-2">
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
                  className="adventure-done-card card flex w-full flex-col gap-1 !px-3.5 !py-2.5 text-left"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-ink">
                      <span aria-hidden="true" className="mr-1 text-primary">✓</span>
                      {idea.title}
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold text-primary">
                      {avg !== null ? `💗 ${avg}/5` : 'Tap to rate'}
                    </span>
                  </div>
                  <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-ink-soft">
                    <span className="truncate">
                      {idea.done_on ? formatShortDate(idea.done_on) : 'Done'}
                      {idea.photo_path ? ' · 📷' : ''}
                      {myRating !== null || otherRating !== null
                        ? ` · You ${myRating ?? '–'} · ${otherName} ${otherRating ?? '–'}`
                        : ''}
                    </span>
                    <span className="shrink-0 font-semibold text-ink-soft">Tap to rate ▸</span>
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
                <div className="flex flex-wrap gap-1" role="group" aria-label={`Rate ${ratingTarget.title}`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={myRating === n}
                      aria-label={`Rate ${n} out of 5 hearts`}
                      className={`btn-soft !min-h-[44px] !min-w-[44px] !px-2 text-base ${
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
                <button
                  type="button"
                  className="btn-soft !px-3.5 text-xs"
                  onClick={() => void deleteIdea(ratingTarget)}
                >
                  Delete
                </button>
                <button type="button" className="btn-primary !px-4 text-sm" onClick={() => setRatingTargetId(null)}>
                  Done
                </button>
              </div>
            </div>
          )
        })()}
      </Sheet>

      {/* Add idea sheet */}
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add an adventure idea" autoFocusField={false}>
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
              {addBusy ? 'Adding…' : 'Add idea'}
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
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={doneRating === n}
                  className={doneRating >= n ? 'btn-primary !min-w-[44px] !px-2' : 'btn-soft !min-w-[44px] !px-2'}
                  onClick={() => setDoneRating(n)}
                >
                  {doneRating >= n ? '💗' : '🤍'} {n}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="adv-done-photo" className="text-sm font-semibold text-ink">
              Photo (optional)
            </label>
            <input
              id="adv-done-photo"
              type="file"
              accept="image/*"
              className="field !py-2.5 text-sm"
              onChange={onPickDonePhoto}
            />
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
