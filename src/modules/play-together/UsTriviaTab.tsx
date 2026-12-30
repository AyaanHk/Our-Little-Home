import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { preferredName } from '../../lib/names'
import { PATHS } from '../../lib/paths'
import { buildUsTrivia, type UsTriviaSources } from '../../lib/play'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ArrowRightIcon } from '../../components/CuteIcons'

export function UsTriviaTab() {
  const { profile, other } = useAuth()
  const meId = profile?.id ?? ''

  const [seed, setSeed] = useState(1)
  const [index, setIndex] = useState(0)
  const [pickedIndex, setPickedIndex] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [finished, setFinished] = useState(false)

  const loaded = useLoad<UsTriviaSources>(
    async () => {
      if (!meId) return {}
      const [tlRes, bpRes, wlRes, qqRes, qaRes] = await Promise.all([
        supabase.from('timeline_events').select('id, title, event_date, emoji').is('deleted_at', null),
        supabase.from('bucket_places').select('id, title, status, visited_on'),
        supabase.from('wishlist_items').select('id, title, revealed, occasion, owner_id').eq('revealed', true),
        supabase.from('quiz_questions').select('id, text'),
        supabase.from('quiz_answers').select('id, question_id, about_id, answered_by, answer'),
      ])
      if (tlRes.error) throw tlRes.error
      if (bpRes.error) throw bpRes.error
      if (wlRes.error) throw wlRes.error
      if (qqRes.error) throw qqRes.error
      if (qaRes.error) throw qaRes.error
      return {
        timelineEvents: tlRes.data ?? [],
        bucketPlaces: bpRes.data ?? [],
        revealedWishlist: wlRes.data ?? [],
        quizQuestions: qqRes.data ?? [],
        quizAnswers: qaRes.data ?? [],
      }
    },
    `play-trivia|${meId}`,
  )

  useRealtimeTables(
    ['timeline_events', 'bucket_places', 'wishlist_items', 'quiz_questions', 'quiz_answers'],
    () => {
      if (!finished && pickedIndex === null && index === 0) {
        void loaded.reload()
      }
    },
  )

  const names = useMemo(() => {
    const map: Record<string, string> = {}
    if (profile) map[profile.id] = preferredName(profile, 'Sunny')
    if (other) map[other.id] = preferredName(other, 'Moonie')
    return map
  }, [profile, other])

  const questions = useMemo(() => {
    if (!loaded.data) return []
    return buildUsTrivia({ ...loaded.data, names }, { seed, maxQuestions: 10 })
  }, [loaded.data, names, seed])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />
  if (loaded.loading && !loaded.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading Us Trivia">
        <div className="card skeleton-pulse h-24 rounded-3xl" />
        <div className="card skeleton-pulse h-48 rounded-3xl" />
      </div>
    )
  }

  if (questions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3">
        <EmptyState title="Almost ready for Us Trivia">
          Add at least 3 facts across Timeline Path, Bucket List Map, revealed Wishlist items, or Know-Me Quiz answers to unlock your personalized trivia deck!
        </EmptyState>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={PATHS.timeline} className="btn-primary text-xs">Add a milestone ✨</Link>
          <Link to={PATHS.quiz} className="btn-soft text-xs">Answer a quiz question 🎯</Link>
        </div>
      </div>
    )
  }

  function replay() {
    setSeed((s) => s + 1)
    setIndex(0)
    setPickedIndex(null)
    setScore(0)
    setFinished(false)
  }

  if (finished) {
    return (
      <article className="card pop-in mx-auto flex max-w-lg flex-col items-center gap-4 text-center" aria-live="polite">
        <p className="text-4xl" aria-hidden="true">
          ✨
        </p>
        <h2 className="text-2xl font-semibold">Round complete!</h2>
        <p className="text-lg font-medium text-ink">
          We know us <strong className="text-primary">{score}</strong> out of {questions.length} 💞
        </p>
        <p className="text-sm text-ink-soft">
          Every question came right from your shared milestones, dream places, revealed wishes, and quiz answers.
        </p>
        <button type="button" className="btn-primary" onClick={replay}>
          Play again 🔄
        </button>
      </article>
    )
  }

  const current = questions[Math.min(index, questions.length - 1)]
  const answered = pickedIndex !== null
  const isCorrect = pickedIndex === current.correctIndex

  function pickOption(optIdx: number) {
    if (answered) return
    setPickedIndex(optIdx)
    if (optIdx === current.correctIndex) {
      setScore((s) => s + 1)
    }
    softHaptic()
  }

  function nextQuestion() {
    if (index + 1 >= questions.length) {
      setFinished(true)
      const roundTable = supabase.from('trivia_rounds')
      if (typeof roundTable?.insert === 'function') {
        void Promise.resolve(roundTable.insert({ score, total: questions.length })).catch(() => undefined)
      }
    } else {
      setIndex((i) => i + 1)
      setPickedIndex(null)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm text-ink-soft">Auto-built from your own memories and favorites.</p>
        <span className="day-of-us-stamp shrink-0">
          Question {Math.min(index + 1, questions.length)} of {questions.length} · Score {score}
        </span>
      </div>

      <article className="card flex flex-col gap-4">
        <h3 className="text-lg font-semibold text-ink">{current.prompt}</h3>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {current.options.map((opt, optIdx) => {
            const selected = pickedIndex === optIdx
            const right = answered && optIdx === current.correctIndex
            const cls = right
              ? 'btn-primary min-h-[48px] rounded-2xl !px-4 text-left text-sm'
              : selected && !right
                ? 'btn-soft min-h-[48px] rounded-2xl !px-4 text-left text-sm border-2 border-primary'
                : 'btn-soft min-h-[48px] rounded-2xl !px-4 text-left text-sm'
            return (
              <button
                key={`${current.id}-${optIdx}`}
                type="button"
                disabled={answered}
                aria-pressed={selected}
                onClick={() => pickOption(optIdx)}
                className={cls}
              >
                {opt}
              </button>
            )
          })}
        </div>

        {answered && (
          <div className="quiz-reveal-card flex flex-col gap-3 rounded-2xl p-4" aria-live="polite">
            <p className="font-heading text-base font-semibold text-ink">
              {isCorrect ? 'Spot on! 🌟' : 'Good guess! Next one is yours ✨'}
            </p>
            <p className="text-sm text-ink-soft">{current.detail}</p>
            <div className="flex justify-end">
              <button type="button" className="btn-primary group !px-5 text-sm" onClick={nextQuestion}>
                <span>{index + 1 >= questions.length ? 'See score' : 'Next question'}</span>
                <ArrowRightIcon className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        )}
      </article>
    </div>
  )
}
