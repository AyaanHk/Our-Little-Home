import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { ChevronLeftIcon, ChevronRightIcon } from '../../components/CuteIcons'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { QUIZ_PUSH_COOLDOWN_MS, shouldSendThrottledPush } from '../../lib/pushThrottle'
import { todayIn } from '../../lib/time'
import { PATHS } from '../../lib/paths'
import { matchThisOrThat, type ThisOrThatChoiceRow, type ThisOrThatPairRow } from '../../lib/play'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

interface TotPayload {
  pairs: ThisOrThatPairRow[]
  choices: ThisOrThatChoiceRow[]
}

const SWIPE_THRESHOLD = 72
const SWIPE_RATIO = 1.8

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function ThisOrThatTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [view, setView] = useState<'play' | 'all' | 'mismatches'>('play')
  const [cardIndex, setCardIndex] = useState(0)
  const initializedIndexRef = useRef(false)
  const [pickingId, setPickingId] = useState<string | null>(null)
  const [burstPairId, setBurstPairId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [optionA, setOptionA] = useState('')
  const [optionB, setOptionB] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const dragStart = useRef<{ x: number; y: number } | null>(null)

  const loaded = useLoad<TotPayload>(
    async () => {
      if (!meId) return { pairs: [], choices: [] }
      const [pRes, cRes] = await Promise.all([
        supabase.from('this_or_that_pairs').select('id, created_at, created_by, option_a, option_b').order('created_at', { ascending: true }),
        supabase.from('this_or_that_choices').select('id, created_at, pair_id, user_id, choice'),
      ])
      if (pRes.error) throw pRes.error
      if (cRes.error) throw cRes.error
      return {
        pairs: (pRes.data ?? []) as ThisOrThatPairRow[],
        choices: (cRes.data ?? []) as ThisOrThatChoiceRow[],
      }
    },
    `play-tot|${meId}`,
  )

  useRealtimeTables(['this_or_that_pairs', 'this_or_that_choices'], () => {
    void loaded.reload()
  })

  const pairs = useMemo(() => loaded.data?.pairs ?? [], [loaded.data?.pairs])
  const choices = useMemo(() => loaded.data?.choices ?? [], [loaded.data?.choices])
  const summary = useMemo(() => matchThisOrThat(pairs, choices, meId), [pairs, choices, meId])

  // S-34: start on the first unanswered card once loaded
  useEffect(() => {
    if (initializedIndexRef.current || pairs.length === 0) return
    initializedIndexRef.current = true
    const firstUnanswered = pairs.findIndex((p) => !choices.some((c) => c.pair_id === p.id && c.user_id === meId))
    if (firstUnanswered >= 0) setCardIndex(firstUnanswered)
  }, [pairs, choices, meId])
  const mismatchPairs = useMemo(() => {
    return pairs.filter((pair) => {
      const list = choices.filter((c) => c.pair_id === pair.id)
      const mine = list.find((c) => c.user_id === meId)
      const theirs = list.find((c) => c.user_id !== meId)
      return Boolean(mine && theirs && mine.choice !== theirs.choice)
    })
  }, [pairs, choices, meId])
  const syncPct =
    summary.bothAnswered >= 5 ? Math.round((summary.matches / summary.bothAnswered) * 100) : null

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading This or That">
        <div className="card skeleton-pulse h-24 rounded-3xl" />
        <div className="card skeleton-pulse h-52 rounded-3xl" />
      </div>
    )
  }

  const activePair = pairs.length > 0 ? pairs[Math.min(cardIndex, pairs.length - 1)] : null

  function choicePairFor(pairId: string) {
    const list = choices.filter((c) => c.pair_id === pairId)
    return {
      mine: list.find((c) => c.user_id === meId),
      theirs: list.find((c) => c.user_id !== meId),
    }
  }

  async function pick(pair: ThisOrThatPairRow, choice: 'a' | 'b') {
    if (pickingId) return
    const existing = choicePairFor(pair.id).mine
    if (existing) return

    setPickingId(pair.id)
    try {
      const { error } = await supabase.from('this_or_that_choices').insert({ pair_id: pair.id, choice })
      if (error) throw error
      softHaptic()
      // Under hidden-until-both RLS, partner's row is only visible AFTER our insert succeeds.
      const pairChoicesRes = await supabase
        .from('this_or_that_choices')
        .select('user_id, choice')
        .eq('pair_id', pair.id)
      const partnerChoice = ((pairChoicesRes.data ?? []) as { user_id: string; choice: string }[]).find(
        (c) => c.user_id !== meId,
      )
      if (partnerChoice && partnerChoice.choice === choice) {
        setBurstPairId(pair.id)
        window.setTimeout(() => {
          setBurstPairId((cur) => (cur === pair.id ? null : cur))
        }, 1600)
        // S-34: gently advance after a match celebration
        window.setTimeout(() => {
          setCardIndex((i) => (i + 1 < pairs.length ? i + 1 : i))
        }, 1200)
      }
      show({ message: `Picked ${choice === 'a' ? pair.option_a : pair.option_b} ✨` })
      if (shouldSendThrottledPush(`tot|${meId}`, QUIZ_PUSH_COOLDOWN_MS)) {
        void sendPushNotice({
          type: 'thisOrThat',
          title: `💞 ${myName} is playing This or That`,
          body: `${pair.option_a} or ${pair.option_b}? Pick yours to reveal!`,
          url: PATHS.thisOrThat,
          tag: `tot-${todayIn(profile?.timezone ?? 'UTC')}`,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setPickingId(null)
    }
  }

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false
    return Boolean(target.closest('button, a, input, textarea, select, label'))
  }

  function onCardPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (isInteractiveTarget(e.target)) {
      dragStart.current = null
      return
    }
    dragStart.current = { x: e.clientX, y: e.clientY }
    setDragOffset(0)
  }

  function onCardPointerMove(e: ReactPointerEvent<HTMLElement>, pair: ThisOrThatPairRow) {
    if (!dragStart.current || choicePairFor(pair.id).mine || prefersReducedMotion()) return
    const dx = e.clientX - dragStart.current.x
    const dy = e.clientY - dragStart.current.y
    if (Math.abs(dx) > Math.abs(dy) * 1.4 && Math.abs(dx) > 10) {
      setDragOffset(Math.max(-44, Math.min(44, dx * 0.35)))
    } else if (Math.abs(dy) > Math.abs(dx)) {
      setDragOffset(0)
    }
  }

  function onCardPointerUp(e: ReactPointerEvent<HTMLElement>, pair: ThisOrThatPairRow) {
    if (!dragStart.current) {
      setDragOffset(0)
      return
    }
    const dx = e.clientX - dragStart.current.x
    const dy = e.clientY - dragStart.current.y
    dragStart.current = null
    setDragOffset(0)
    if (choicePairFor(pair.id).mine) return
    if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO) {
      if (dx < 0) void pick(pair, 'a')
      else void pick(pair, 'b')
    }
  }

  function onCardPointerCancel() {
    dragStart.current = null
    setDragOffset(0)
  }

  async function addPair(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const a = optionA.trim()
    const b = optionB.trim()
    if (!a || !b) {
      setFormError('Write both options first.')
      return
    }
    if (a.length > 80 || b.length > 80) {
      setFormError('Keep each option under 80 characters.')
      return
    }
    setBusy(true)
    setFormError('')
    try {
      const { error } = await supabase.from('this_or_that_pairs').insert({ option_a: a, option_b: b })
      if (error) throw error
      setOptionA('')
      setOptionB('')
      setSheetOpen(false)
      softHaptic()
      show({ message: 'Pair added ✨' })
      await loaded.reload()
    } catch {
      setFormError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function deletePair(pair: ThisOrThatPairRow) {
    if (pair.created_by !== meId) return
    setConfirmDeleteId(null)
    try {
      const { data, error } = await supabase.from('this_or_that_pairs').delete().eq('id', pair.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Pair removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch (err) {
      const msg = (err as { message?: string } | null)?.message ?? ''
      show({
        message: /answered/i.test(msg)
          ? `${otherName} already picked on this pair, so it can't be deleted.`
          : SAVE_PROBLEM,
      })
    }
  }

  function renderResult(pair: ThisOrThatPairRow) {
    const { mine, theirs } = choicePairFor(pair.id)
    if (!mine) return null
    const myOpt = mine.choice === 'a' ? pair.option_a : pair.option_b
    if (!theirs) {
      return (
        <p className="rounded-2xl bg-card2 px-4 py-3 text-center text-sm text-ink-soft">
          You picked <strong className="text-ink">{myOpt}</strong> — saving your spot until {otherName} gets here ☁️
        </p>
      )
    }
    const otherOpt = theirs.choice === 'a' ? pair.option_a : pair.option_b
    const isMatch = mine.choice === theirs.choice
    return (
      <div
        aria-live="polite"
        className={`relative rounded-2xl px-4 py-3 text-center ${
          isMatch ? 'quiz-reveal-card' : 'bg-card2'
        }`}
      >
        {isMatch && burstPairId === pair.id && (
          <span aria-hidden="true" className="tot-heart-burst pointer-events-none">
            💞
          </span>
        )}
        <p className="font-heading text-base font-semibold text-ink">
          {isMatch
            ? `Match! You both picked ${myOpt} 💞`
            : `Opposites attract! You picked ${myOpt}, ${otherName} picked ${otherOpt} 😄`}
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <ModuleHeaderAction>
        <button
          type="button"
          className="btn-primary !min-h-[44px] !px-4 text-sm"
          onClick={() => {
            setFormError('')
            setSheetOpen(true)
          }}
        >
          + Add pair
        </button>
      </ModuleHeaderAction>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="min-w-0 flex-1 text-sm text-ink-soft">
          Tap or swipe left/right to pick your favorite. Choices stay hidden until you both decide.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="day-of-us-stamp">Matches: {summary.matches}</span>
          {syncPct !== null && (
            <span className="sync-meter-pill" aria-label={`Sync meter ${syncPct} percent`}>
              <span className="whitespace-nowrap">{syncPct}% same brain 💞</span>
              <span className="sync-meter-bar" aria-hidden="true">
                <span className="sync-meter-fill" style={{ width: `${syncPct}%` }} />
              </span>
            </span>
          )}
          <span className="inline-flex items-center rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
            Revealed: {summary.bothAnswered}/{summary.totalPairs}
          </span>
        </div>
      </div>

      <div className="segmented-tray grid grid-cols-3 sm:inline-grid sm:self-start" role="group" aria-label="View mode">
        <button
          type="button"
          aria-pressed={view === 'play'}
          onClick={() => setView('play')}
          className={`segmented-btn !px-3 text-xs sm:text-sm ${view === 'play' ? 'segmented-btn-active' : ''}`}
        >
          Play card
        </button>
        <button
          type="button"
          aria-pressed={view === 'all'}
          onClick={() => setView('all')}
          className={`segmented-btn !px-3 text-xs sm:text-sm ${view === 'all' ? 'segmented-btn-active' : ''}`}
        >
          All pairs ({pairs.length})
        </button>
        <button
          type="button"
          aria-pressed={view === 'mismatches'}
          onClick={() => setView('mismatches')}
          className={`segmented-btn !px-3 text-xs sm:text-sm ${view === 'mismatches' ? 'segmented-btn-active' : ''}`}
        >
          Mismatches 😄 ({mismatchPairs.length})
        </button>
      </div>

      {pairs.length === 0 ? (
        <EmptyState title="No pairs to pick yet">
          Add two fun choices like Chai vs Coffee to start matching!
        </EmptyState>
      ) : view === 'mismatches' ? (
        mismatchPairs.length === 0 ? (
          <EmptyState title="No mismatches yet">
            You two are either totally in sync or still waiting to reveal more picks!
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold text-ink-soft">Opposites we&apos;ll laugh about 😄</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {mismatchPairs.map((pair) => (
                <article key={pair.id} className="card flex flex-col gap-2">
                  <p className="text-sm font-semibold text-ink">
                    {pair.option_a} <span className="text-ink-soft">or</span> {pair.option_b}
                  </p>
                  {renderResult(pair)}
                </article>
              ))}
            </div>
          </div>
        )
      ) : view === 'play' && activePair ? (
        (() => {
          const { mine } = choicePairFor(activePair.id)
          const swipeStyle = dragOffset ? { transform: `translateX(${dragOffset}px)` } : undefined
          return (
            <article
              className="card flex flex-col gap-4 transition-transform duration-100"
              style={swipeStyle}
              onPointerDown={onCardPointerDown}
              onPointerMove={(e) => onCardPointerMove(e, activePair)}
              onPointerUp={(e) => onCardPointerUp(e, activePair)}
              onPointerCancel={onCardPointerCancel}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ink-soft">
                <span>
                  Card {Math.min(cardIndex, pairs.length - 1) + 1} of {pairs.length}
                </span>
                {activePair.created_by === meId &&
                  !choices.some((c) => c.pair_id === activePair.id && c.user_id !== meId) &&
                  (confirmDeleteId === activePair.id ? (
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Confirm delete pair">
                      <button
                        type="button"
                        className="btn-primary !min-h-[44px] !px-3 text-xs"
                        onClick={() => void deletePair(activePair)}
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
                      onClick={() => setConfirmDeleteId(activePair.id)}
                    >
                      Delete
                    </button>
                  ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  disabled={Boolean(mine) || pickingId === activePair.id}
                  aria-pressed={mine?.choice === 'a'}
                  onClick={() => void pick(activePair, 'a')}
                  className={
                    mine?.choice === 'a'
                      ? 'btn-primary min-h-[72px] rounded-2xl px-3 text-base sm:px-5 sm:text-lg'
                      : 'btn-soft min-h-[72px] rounded-2xl px-3 text-base sm:px-5 sm:text-lg'
                  }
                >
                  {activePair.option_a}
                </button>
                <button
                  type="button"
                  disabled={Boolean(mine) || pickingId === activePair.id}
                  aria-pressed={mine?.choice === 'b'}
                  onClick={() => void pick(activePair, 'b')}
                  className={
                    mine?.choice === 'b'
                      ? 'btn-primary min-h-[72px] rounded-2xl px-3 text-base sm:px-5 sm:text-lg'
                      : 'btn-soft min-h-[72px] rounded-2xl px-3 text-base sm:px-5 sm:text-lg'
                  }
                >
                  {activePair.option_b}
                </button>
              </div>

              {renderResult(activePair)}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="btn-soft !px-4 text-sm"
                  disabled={cardIndex === 0}
                  onClick={() => setCardIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeftIcon className="h-4 w-4" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="btn-soft !px-4 text-sm"
                  disabled={cardIndex >= pairs.length - 1}
                  onClick={() => setCardIndex((i) => Math.min(pairs.length - 1, i + 1))}
                >
                  <span>Next</span>
                  <ChevronRightIcon className="h-4 w-4" />
                </button>
              </div>
            </article>
          )
        })()
      ) : (
        <div className="flex flex-col gap-3">
          {pairs.map((pair) => {
            const { mine } = choicePairFor(pair.id)
            return (
              <article key={pair.id} className="card flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {pair.option_a} <span className="text-ink-soft">or</span> {pair.option_b}
                  </span>
                  {pair.created_by === meId &&
                    !choices.some((c) => c.pair_id === pair.id && c.user_id !== meId) &&
                    (confirmDeleteId === pair.id ? (
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Confirm delete pair">
                        <button
                          type="button"
                          className="btn-primary !min-h-[44px] !px-3 text-xs"
                          onClick={() => void deletePair(pair)}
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
                        onClick={() => setConfirmDeleteId(pair.id)}
                      >
                        Delete
                      </button>
                    ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(mine) || pickingId === pair.id}
                    aria-pressed={mine?.choice === 'a'}
                    onClick={() => void pick(pair, 'a')}
                    className={
                      mine?.choice === 'a'
                        ? 'btn-primary min-h-[48px] rounded-2xl !px-3 py-2.5 text-xs leading-snug sm:text-sm'
                        : 'btn-soft min-h-[48px] rounded-2xl !px-3 py-2.5 text-xs leading-snug sm:text-sm'
                    }
                  >
                    {pair.option_a}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(mine) || pickingId === pair.id}
                    aria-pressed={mine?.choice === 'b'}
                    onClick={() => void pick(pair, 'b')}
                    className={
                      mine?.choice === 'b'
                        ? 'btn-primary min-h-[48px] rounded-2xl !px-3 py-2.5 text-xs leading-snug sm:text-sm'
                        : 'btn-soft min-h-[48px] rounded-2xl !px-3 py-2.5 text-xs leading-snug sm:text-sm'
                    }
                  >
                    {pair.option_b}
                  </button>
                </div>
                {renderResult(pair)}
              </article>
            )
          })}
        </div>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Add a This or That pair"
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void addPair(e)}>
          <div className="flex flex-col gap-1">
            <label htmlFor="tot-option-a" className="text-sm font-semibold text-ink">
              Option A
            </label>
            <input
              id="tot-option-a"
              type="text"
              maxLength={80}
              className="field"
              placeholder="Forehead kisses…"
              value={optionA}
              onChange={(e) => setOptionA(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tot-option-b" className="text-sm font-semibold text-ink">
              Option B
            </label>
            <input
              id="tot-option-b"
              type="text"
              maxLength={80}
              className="field"
              placeholder="Long cuddles…"
              value={optionB}
              onChange={(e) => setOptionB(e.target.value)}
            />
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
              {busy ? 'Saving…' : 'Add pair'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
