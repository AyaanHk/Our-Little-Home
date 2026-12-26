import { useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { matchThisOrThat, type ThisOrThatChoiceRow, type ThisOrThatPairRow } from '../../lib/play'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

interface TotPayload {
  pairs: ThisOrThatPairRow[]
  choices: ThisOrThatChoiceRow[]
}

const SWIPE_THRESHOLD = 60

export function ThisOrThatTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [view, setView] = useState<'play' | 'all'>('play')
  const [cardIndex, setCardIndex] = useState(0)
  const [pickingId, setPickingId] = useState<string | null>(null)
  const [burstPairId, setBurstPairId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [optionA, setOptionA] = useState('')
  const [optionB, setOptionB] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const dragStartX = useRef<number | null>(null)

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

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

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
      const theirs = choicePairFor(pair.id).theirs
      if (theirs && theirs.choice === choice) {
        setBurstPairId(pair.id)
      }
      show({ message: `Picked ${choice === 'a' ? pair.option_a : pair.option_b} ✨` })
      void sendPushNotice({
        type: 'thisOrThat',
        title: `💞 ${myName} played This or That`,
        body: `${pair.option_a} or ${pair.option_b}? Pick yours to reveal!`,
        url: PATHS.thisOrThat,
        tag: `tot-${pair.id}`,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      show({ message: SAVE_PROBLEM })
    } finally {
      setPickingId(null)
    }
  }

  function onCardPointerDown(e: ReactPointerEvent<HTMLElement>) {
    dragStartX.current = e.clientX
  }

  function onCardPointerUp(e: ReactPointerEvent<HTMLElement>, pair: ThisOrThatPairRow) {
    if (dragStartX.current === null) return
    const dx = e.clientX - dragStartX.current
    dragStartX.current = null
    if (choicePairFor(pair.id).mine) return
    if (dx <= -SWIPE_THRESHOLD) void pick(pair, 'a')
    else if (dx >= SWIPE_THRESHOLD) void pick(pair, 'b')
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
    try {
      const { data, error } = await supabase.from('this_or_that_pairs').delete().eq('id', pair.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Pair removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  function renderResult(pair: ThisOrThatPairRow) {
    const { mine, theirs } = choicePairFor(pair.id)
    if (!mine) return null
    const myOpt = mine.choice === 'a' ? pair.option_a : pair.option_b
    if (!theirs) {
      return (
        <p className="rounded-2xl bg-card2 px-4 py-3 text-center text-sm text-ink-soft">
          You picked <strong className="text-ink">{myOpt}</strong> — waiting for {otherName} to choose ✨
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
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">This or That</h2>
          <p className="text-sm text-ink-soft">
            Tap or swipe left/right to pick your favorite. Choices stay hidden until you both decide.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="day-of-us-stamp">Matches: {summary.matches}</span>
          <span className="inline-flex items-center rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
            Revealed: {summary.bothAnswered}/{summary.totalPairs}
          </span>
          <button
            type="button"
            className="btn-primary !px-4 text-sm"
            onClick={() => {
              setFormError('')
              setSheetOpen(true)
            }}
          >
            + Add pair
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="View mode">
        <button
          type="button"
          aria-pressed={view === 'play'}
          onClick={() => setView('play')}
          className={view === 'play' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          Play card
        </button>
        <button
          type="button"
          aria-pressed={view === 'all'}
          onClick={() => setView('all')}
          className={view === 'all' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          All pairs ({pairs.length})
        </button>
      </div>

      {pairs.length === 0 ? (
        <EmptyState title="No pairs to pick yet">
          Add two fun choices like Chai vs Coffee to start matching!
        </EmptyState>
      ) : view === 'play' && activePair ? (
        (() => {
          const { mine } = choicePairFor(activePair.id)
          return (
            <article
              className="card flex flex-col gap-4"
              onPointerDown={onCardPointerDown}
              onPointerUp={(e) => onCardPointerUp(e, activePair)}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ink-soft">
                <span>
                  Card {Math.min(cardIndex, pairs.length - 1) + 1} of {pairs.length}
                </span>
                {activePair.created_by === meId && (
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-3 text-xs"
                    onClick={() => void deletePair(activePair)}
                  >
                    Delete
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={Boolean(mine) || pickingId === activePair.id}
                  aria-pressed={mine?.choice === 'a'}
                  onClick={() => void pick(activePair, 'a')}
                  className={
                    mine?.choice === 'a'
                      ? 'btn-primary min-h-[72px] rounded-2xl px-5 text-lg'
                      : 'btn-soft min-h-[72px] rounded-2xl px-5 text-lg'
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
                      ? 'btn-primary min-h-[72px] rounded-2xl px-5 text-lg'
                      : 'btn-soft min-h-[72px] rounded-2xl px-5 text-lg'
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
                  ← Previous
                </button>
                <button
                  type="button"
                  className="btn-soft !px-4 text-sm"
                  disabled={cardIndex >= pairs.length - 1}
                  onClick={() => setCardIndex((i) => Math.min(pairs.length - 1, i + 1))}
                >
                  Next →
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
                  {pair.created_by === meId && (
                    <button
                      type="button"
                      className="btn-soft !min-h-[44px] !px-3 text-xs"
                      onClick={() => void deletePair(pair)}
                    >
                      Delete
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(mine) || pickingId === pair.id}
                    aria-pressed={mine?.choice === 'a'}
                    onClick={() => void pick(pair, 'a')}
                    className={
                      mine?.choice === 'a'
                        ? 'btn-primary min-h-[48px] rounded-2xl !px-3 text-sm'
                        : 'btn-soft min-h-[48px] rounded-2xl !px-3 text-sm'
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
                        ? 'btn-primary min-h-[48px] rounded-2xl !px-3 text-sm'
                        : 'btn-soft min-h-[48px] rounded-2xl !px-3 text-sm'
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
