import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  QUIZ_CATEGORIES,
  isQuizAnswerMatch,
  scoreQuizPairs,
  type QuizAnswerRow,
  type QuizCategory,
  type QuizQuestionRow,
} from '../../lib/play'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const QUIZ_REACTION_STICKERS = ['🥰', '😂', '🥹'] as const

function loadQuizReactions(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {}
  } catch {
    return {}
  }
}

function saveQuizReactions(key: string, map: Record<string, string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify(map))
  } catch {
    // ignore storage errors
  }
}

interface QuizPayload {
  questions: QuizQuestionRow[]
  answers: QuizAnswerRow[]
}

const QUESTION_COLUMNS = 'id, created_at, created_by, text, category'
const ANSWER_COLUMNS = 'id, created_at, question_id, about_id, answered_by, answer, guess'

export function KnowMeQuizTab() {
  const { profile, other } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const otherId = other?.id ?? ''
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'the other person')

  const [mode, setMode] = useState<'about-me' | 'guess-other'>('about-me')
  const [category, setCategory] = useState<'all' | QuizCategory>('all')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [submittingKey, setSubmittingKey] = useState<string | null>(null)
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [hugSentIds, setHugSentIds] = useState<Record<string, boolean>>({})
  const reactionStorageKey = `olc-quiz-reactions|${meId || 'anon'}`
  const [reactions, setReactions] = useState<Record<string, string>>(() =>
    typeof window !== 'undefined' ? loadQuizReactions(`olc-quiz-reactions|${meId || 'anon'}`) : {},
  )
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [showCompleted, setShowCompleted] = useState(false)
  const [sessionAnsweredIds, setSessionAnsweredIds] = useState<Record<string, boolean>>({})
  const [newText, setNewText] = useState('')
  const [newCategory, setNewCategory] = useState<QuizCategory>('romantic')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<QuizPayload>(
    async () => {
      if (!meId) return { questions: [], answers: [] }
      const [qRes, aRes] = await Promise.all([
        supabase.from('quiz_questions').select(QUESTION_COLUMNS).order('created_at', { ascending: true }),
        supabase.from('quiz_answers').select(ANSWER_COLUMNS),
      ])
      if (qRes.error) throw qRes.error
      if (aRes.error) throw aRes.error
      return {
        questions: (qRes.data ?? []) as QuizQuestionRow[],
        answers: (aRes.data ?? []) as QuizAnswerRow[],
      }
    },
    `play-quiz|${meId}`,
  )

  useRealtimeTables(['quiz_questions', 'quiz_answers'], () => {
    void loaded.reload()
  })

  const questions = useMemo(() => loaded.data?.questions ?? [], [loaded.data?.questions])
  const answers = useMemo(() => loaded.data?.answers ?? [], [loaded.data?.answers])
  const score = useMemo(() => scoreQuizPairs(answers), [answers])

  const filteredQuestions = useMemo(() => {
    if (category === 'all') return questions
    return questions.filter((q) => q.category === category)
  }, [questions, category])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading Know-Me Quiz">
        <div className="card skeleton-pulse h-24 rounded-3xl" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="card skeleton-pulse h-40 rounded-3xl" />
          <div className="card skeleton-pulse h-40 rounded-3xl" />
        </div>
      </div>
    )
  }

  const targetId = mode === 'about-me' ? meId : otherId
  const canSubmitForTarget = Boolean(targetId)

  function toggleReaction(pairKey: string, emoji: string) {
    setReactions((prev) => {
      const next = { ...prev }
      if (next[pairKey] === emoji) delete next[pairKey]
      else next[pairKey] = emoji
      saveQuizReactions(reactionStorageKey, next)
      return next
    })
    softHaptic()
  }

  async function sendHugForAnswer(pairKey: string) {
    if (!otherId || hugSentIds[pairKey]) return
    try {
      const { error } = await supabase.from('feelings').insert({ to_id: otherId, type: 'hug' })
      if (error) throw error
      setHugSentIds((prev) => ({ ...prev, [pairKey]: true }))
      softHaptic()
      show({ message: `Hug sent to ${otherName}! 🤗` })
      void sendPushNotice({
        type: 'feelings',
        title: `🫶 ${myName} sent you a hug`,
        body: 'For your Know-Me Quiz answer 💕',
        url: PATHS.sendFeeling,
      })
      await refresh()
    } catch {
      show({ message: SAVE_PROBLEM })
    }
  }

  async function submitEntry(e: FormEvent, q: QuizQuestionRow) {
    e.preventDefault()
    const fieldKey = `${mode}:${q.id}`
    if (!canSubmitForTarget || submittingKey) return
    const text = (drafts[fieldKey] ?? '').trim()
    if (!text) {
      setRowError((prev) => ({
        ...prev,
        [fieldKey]: mode === 'about-me' ? 'Write your answer first.' : `Write your guess about ${otherName}.`,
      }))
      return
    }
    if (text.length > 300) {
      setRowError((prev) => ({ ...prev, [fieldKey]: 'Please keep it under 300 characters.' }))
      return
    }

    setSubmittingKey(fieldKey)
    setRowError((prev) => ({ ...prev, [fieldKey]: '' }))
    try {
      const payload: { question_id: string; about_id: string; answer: string | null; guess: string | null } =
        mode === 'about-me'
          ? { question_id: q.id, about_id: meId, answer: text, guess: null }
          : { question_id: q.id, about_id: otherId, answer: null, guess: text }
      const { error } = await supabase.from('quiz_answers').insert(payload)
      if (error) throw error
      setDrafts((prev) => ({ ...prev, [fieldKey]: '' }))
      setSessionAnsweredIds((prev) => ({ ...prev, [fieldKey]: true }))
      softHaptic()
      show({ message: mode === 'about-me' ? 'Answer tucked in ✨' : 'Guess locked in 🎲' })
      void sendPushNotice({
        type: 'quiz',
        title: `🎲 ${myName} played Know-Me Quiz`,
        body: mode === 'about-me' ? `Try guessing ${myName}'s answer!` : `${myName} guessed your answer — peek inside!`,
        url: PATHS.quiz,
        tag: `quiz-${q.id}`,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      setRowError((prev) => ({ ...prev, [fieldKey]: SAVE_PROBLEM }))
    } finally {
      setSubmittingKey(null)
    }
  }

  async function addQuestion(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const trimmed = newText.trim()
    if (!trimmed) {
      setFormError('Write a question first.')
      return
    }
    if (trimmed.length > 200) {
      setFormError('Please keep the question under 200 characters.')
      return
    }

    setBusy(true)
    setFormError('')
    try {
      const { error } = await supabase
        .from('quiz_questions')
        .insert({ text: trimmed, category: newCategory })
        .select('id')
        .single()
      if (error) throw error
      setNewText('')
      setSheetOpen(false)
      softHaptic()
      show({ message: 'Question added to our quiz ✨' })
      await loaded.reload()
    } catch {
      setFormError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function deleteQuestion(q: QuizQuestionRow) {
    if (q.created_by !== meId) return
    setConfirmDeleteId(null)
    try {
      const { data, error } = await supabase.from('quiz_questions').delete().eq('id', q.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Question removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch (err) {
      const msg = (err as { message?: string } | null)?.message ?? ''
      show({
        message: /answered/i.test(msg)
          ? `${otherName} already answered this question, so it can't be deleted.`
          : SAVE_PROBLEM,
      })
    }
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
          + Add question
        </button>
      </ModuleHeaderAction>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="min-w-0 flex-1 text-sm text-ink-soft">
          Answers stay hidden until both of you submit for the same question and person.
        </p>
        <span className="day-of-us-stamp shrink-0" aria-label="Revealed quiz score">
          Score: {score.matched}/{score.totalRevealed}
        </span>
      </div>

      {/* Mode toggle */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quiz mode">
        <button
          type="button"
          aria-pressed={mode === 'about-me'}
          onClick={() => setMode('about-me')}
          className={mode === 'about-me' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          About me
        </button>
        <button
          type="button"
          aria-pressed={mode === 'guess-other'}
          onClick={() => setMode('guess-other')}
          className={mode === 'guess-other' ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
        >
          Guess {otherName}
        </button>
      </div>

      {/* Category filter (scrollable rail on phones, wraps neatly on larger screens) */}
      <div className="adventure-filter-strip flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap" role="group" aria-label="Filter by category">
        <button
          type="button"
          aria-pressed={category === 'all'}
          onClick={() => setCategory('all')}
          className={
            category === 'all'
              ? 'pill-tab shrink-0 bg-primary text-on-primary shadow-soft'
              : 'pill-tab shrink-0 bg-card2'
          }
        >
          All ({questions.length})
        </button>
        {QUIZ_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            aria-pressed={category === cat.id}
            onClick={() => setCategory(cat.id)}
            className={
              category === cat.id
                ? 'pill-tab shrink-0 bg-primary text-on-primary shadow-soft'
                : 'pill-tab shrink-0 bg-card2'
            }
          >
            {cat.emoji} {cat.label}
          </button>
        ))}
      </div>

      {filteredQuestions.length === 0 ? (
        <EmptyState title="No quiz questions here yet">
          Add a cozy question about your favorites, memories, or silly habits to start playing!
        </EmptyState>
      ) : (() => {
        const isDoneForMe = (q: QuizQuestionRow) =>
          Boolean(answers.find((a) => a.question_id === q.id && a.about_id === targetId && a.answered_by === meId))
        const activeQuestions = filteredQuestions.filter((q) => !isDoneForMe(q) || sessionAnsweredIds[`${mode}:${q.id}`])
        const completedQuestions = filteredQuestions.filter((q) => isDoneForMe(q) && !sessionAnsweredIds[`${mode}:${q.id}`])
        const renderQuizCard = (q: QuizQuestionRow) => {
            const catMeta = QUIZ_CATEGORIES.find((c) => c.id === q.category)
            const mine = answers.find((a) => a.question_id === q.id && a.about_id === targetId && a.answered_by === meId)
            const theirs = answers.find((a) => a.question_id === q.id && a.about_id === targetId && a.answered_by !== meId)
            const bothHere = Boolean(mine && theirs)
            const realText = mode === 'about-me' ? mine?.answer : theirs?.answer
            const guessText = mode === 'about-me' ? theirs?.guess : mine?.guess
            const isMatch = bothHere && isQuizAnswerMatch(realText, guessText)
            const fieldKey = `${mode}:${q.id}`
            const inputId = `quiz-input-${mode}-${q.id}`
            const err = rowError[fieldKey]
            const activeReaction = reactions[fieldKey]

            return (
              <article key={q.id} className="card flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    {catMeta && (
                      <span className="inline-flex w-fit items-center rounded-full bg-card2 px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                        {catMeta.emoji} {catMeta.label}
                      </span>
                    )}
                    <h3 className="text-base font-semibold text-ink">{q.text}</h3>
                  </div>
                  {q.created_by === meId &&
                    !answers.some((a) => a.question_id === q.id && a.answered_by !== meId) &&
                    (confirmDeleteId === q.id ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5" role="group" aria-label={`Confirm delete question: ${q.text}`}>
                        <button
                          type="button"
                          className="btn-primary !min-h-[44px] !px-3 text-xs"
                          onClick={() => void deleteQuestion(q)}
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
                        className="btn-soft !min-h-[44px] shrink-0 !px-3 text-xs"
                        aria-label={`Delete question: ${q.text}`}
                        onClick={() => setConfirmDeleteId(q.id)}
                      >
                        Delete
                      </button>
                    ))}
                </div>

                {bothHere ? (
                  <div className="quiz-reveal-card flex flex-col gap-3 rounded-2xl p-4" aria-live="polite">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">
                        {mode === 'about-me' ? `About ${myName}` : `About ${otherName}`}
                      </span>
                      <span className={isMatch ? 'quiz-badge-match' : 'quiz-badge-close'}>
                        {isMatch ? 'Match! 💞' : 'So close! ✨'}
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-bg p-3">
                        <p className="text-xs font-semibold text-ink-soft">Real answer</p>
                        <p className="mt-1 font-medium text-ink">{realText}</p>
                      </div>
                      <div className="rounded-xl bg-bg p-3">
                        <p className="text-xs font-semibold text-ink-soft">
                          {mode === 'about-me' ? `${otherName}'s guess` : 'Your guess'}
                        </p>
                        <p className="mt-1 font-medium text-ink">{guessText}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                      <div className="flex items-center gap-1.5" role="group" aria-label="React to this answer">
                        {QUIZ_REACTION_STICKERS.map((sticker) => (
                          <button
                            key={sticker}
                            type="button"
                            aria-pressed={activeReaction === sticker}
                            aria-label={`React with ${sticker}`}
                            onClick={() => toggleReaction(fieldKey, sticker)}
                            className={
                              activeReaction === sticker
                                ? 'quiz-reaction-btn quiz-reaction-btn-active'
                                : 'quiz-reaction-btn'
                            }
                          >
                            {sticker}
                          </button>
                        ))}
                      </div>
                      {otherId && (
                        <button
                          type="button"
                          disabled={Boolean(hugSentIds[fieldKey])}
                          onClick={() => void sendHugForAnswer(fieldKey)}
                          className="btn-soft !min-h-[36px] !px-3 text-xs"
                        >
                          {hugSentIds[fieldKey] ? 'Hug sent 💕' : 'Send a hug 🤗'}
                        </button>
                      )}
                    </div>
                  </div>
                ) : mine ? (
                  <div className="rounded-2xl bg-card2 p-3 text-sm">
                    <p className="font-semibold text-ink">
                      {mode === 'about-me' ? `Your answer: ${mine.answer}` : `Your guess: ${mine.guess}`}
                    </p>
                    <p className="mt-1 text-ink-soft">
                      Saving your spot until {otherName} gets here — hidden until both submit ☁️
                    </p>
                  </div>
                ) : !canSubmitForTarget ? (
                  <p className="text-sm text-ink-soft">Once the second account signs in, you can guess their answers here.</p>
                ) : (
                  <form
                    data-typing-box="true"
                    className="flex flex-col gap-2"
                    onSubmit={(e) => void submitEntry(e, q)}
                  >
                    <label htmlFor={inputId} className="text-sm font-semibold text-ink-soft">
                      {mode === 'about-me' ? 'Your real answer' : `Your guess about ${otherName}`}
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id={inputId}
                        type="text"
                        maxLength={300}
                        className="field flex-1"
                        placeholder={mode === 'about-me' ? 'Write something true…' : `What would ${otherName} say?`}
                        value={drafts[fieldKey] ?? ''}
                        onChange={(e) => {
                          setDrafts((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                          if (err) setRowError((prev) => ({ ...prev, [fieldKey]: '' }))
                        }}
                      />
                      <button
                        type="submit"
                        disabled={submittingKey === fieldKey}
                        className="btn-primary shrink-0 !px-5 text-sm"
                      >
                        {submittingKey === fieldKey ? 'Saving…' : mode === 'about-me' ? 'Lock answer' : 'Lock guess'}
                      </button>
                    </div>
                    {err && (
                      <p role="alert" className="text-sm font-semibold text-primary">
                        {err}
                      </p>
                    )}
                  </form>
                )}
              </article>
            )
        }
        const expandCompleted = showCompleted || activeQuestions.length === 0
        return (
          <div className="flex flex-col gap-4">
            {activeQuestions.length > 0 && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
                {activeQuestions.map(renderQuizCard)}
              </div>
            )}
            {completedQuestions.length > 0 && (
              <section className="flex flex-col gap-3">
                {activeQuestions.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={expandCompleted}
                    onClick={() => setShowCompleted((v) => !v)}
                    className="btn-soft self-start !min-h-[44px] !px-4 text-sm"
                  >
                    {expandCompleted
                      ? `Hide answered questions (${completedQuestions.length}) ▲`
                      : `Past answered questions (${completedQuestions.length}) ▾`}
                  </button>
                )}
                {expandCompleted && (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
                    {completedQuestions.map(renderQuizCard)}
                  </div>
                )}
              </section>
            )}
          </div>
        )
      })()}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Add a quiz question"
        autoFocusField={false}
      >
        <form data-typing-box="true" className="flex flex-col gap-4" onSubmit={(e) => void addQuestion(e)}>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="quiz-new-text" className="text-sm font-semibold text-ink">
              Question
            </label>
            <textarea
              id="quiz-new-text"
              rows={3}
              maxLength={200}
              className="field min-h-[88px] resize-y"
              placeholder="What little thing makes me blush the fastest?…"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
            />
            <span className="text-xs text-ink-soft">{newText.trim().length}/200</span>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Category</span>
            <div className="flex flex-wrap gap-2">
              {QUIZ_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={newCategory === cat.id}
                  onClick={() => setNewCategory(cat.id)}
                  className={newCategory === cat.id ? 'btn-primary !px-4 text-sm' : 'btn-soft !px-4 text-sm'}
                >
                  {cat.emoji} {cat.label}
                </button>
              ))}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" className="btn-soft" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Adding…' : 'Add question'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
