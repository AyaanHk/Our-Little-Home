import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { useDraft } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'

interface TodaysQuestion {
  question_id: string
  question_text: string
  category: string | null
}

interface AnswerRow {
  id: string
  question_id: string
  author_id: string
  body: string
  created_at: string
}

interface TodayData {
  question: TodaysQuestion | null
  answers: AnswerRow[]
}

interface ArchiveEntry {
  date: string
  question_id: string
  question_text: string
  myAnswer: string | null
  otherAnswer: string | null
}

const CATEGORY_LABEL: Record<string, string> = {
  gentle: 'gentle',
  fun: 'just for fun',
  deep: 'a deeper one',
  ours: 'one of ours',
}

function extractQuestionText(embed: unknown): string {
  if (!embed) return ''
  if (Array.isArray(embed)) {
    const first = embed[0] as { text?: string } | undefined
    return first?.text ?? ''
  }
  return (embed as { text?: string }).text ?? ''
}

export function QuestionTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh } = useCornerData()
  const { show } = useToast()

  const [answerText, setAnswerText, clearAnswerDraft, answerRestoredAt] = useDraft('daily-question', '')
  const [newQuestion, setNewQuestion] = useState('')
  const [busyAnswer, setBusyAnswer] = useState(false)
  const [busyQuestion, setBusyQuestion] = useState(false)
  const [archiveLimit, setArchiveLimit] = useState(5)
  const [archiveSearch, setArchiveSearch] = useState('')

  const day = corner?.day ?? (profile ? todayIn(profile.timezone) : '')
  const otherName = preferredName(other, 'your love')
  const cachedQuestionRef = useRef<{ day: string; question: TodaysQuestion } | null>(null)

  const todayLoad = useLoad<TodayData>(
    async () => {
      if (!day) return { question: null, answers: [] }
      let q = cachedQuestionRef.current?.day === day ? cachedQuestionRef.current.question : null
      if (!q) {
        const { data: qRows, error: qErr } = await supabase.rpc('todays_question', { p_day: day })
        if (qErr) throw qErr
        const list = Array.isArray(qRows) ? qRows : qRows ? [qRows] : []
        q = (list[0] as TodaysQuestion | undefined) ?? null
        if (q) cachedQuestionRef.current = { day, question: q }
      }
      if (!q) return { question: null, answers: [] }
      const { data: ansRows, error: aErr } = await supabase
        .from('question_answers')
        .select('id, question_id, author_id, body, created_at')
        .eq('question_id', q.question_id)
      if (aErr) throw aErr
      return { question: q, answers: (ansRows ?? []) as AnswerRow[] }
    },
    `today|${day}`,
    20_000,
  )

  const archiveLoad = useLoad<ArchiveEntry[]>(
    async () => {
      if (!day || !profile) return []
      const { data: assigns, error: asErr } = await supabase
        .from('daily_question_assignments')
        .select('date, question_id, questions(text)')
        .lt('date', day)
        .order('date', { ascending: false })
        .limit(60)
      if (asErr) throw asErr
      const rows = (assigns ?? []) as { date: string; question_id: string; questions: unknown }[]
      if (rows.length === 0) return []
      const ids = rows.map((r) => r.question_id)
      const { data: ans, error: ansErr } = await supabase
        .from('question_answers')
        .select('question_id, author_id, body')
        .in('question_id', ids)
      if (ansErr) throw ansErr
      const answers = (ans ?? []) as { question_id: string; author_id: string; body: string }[]
      return rows.map((r) => {
        const forQ = answers.filter((a) => a.question_id === r.question_id)
        const mine = forQ.find((a) => a.author_id === profile.id)?.body ?? null
        const theirs = forQ.find((a) => a.author_id !== profile.id)?.body ?? null
        return {
          date: r.date,
          question_id: r.question_id,
          question_text: extractQuestionText(r.questions),
          myAnswer: mine,
          otherAnswer: theirs,
        }
      })
    },
    `q-archive|${day}|${profile?.id ?? ''}`,
  )

  useRealtimeTables(['question_answers'], () => {
    void todayLoad.reload()
    void archiveLoad.reload()
  })

  if (!profile) return null

  const question = todayLoad.data?.question ?? null
  const answers = todayLoad.data?.answers ?? []
  const myAnswer = answers.find((a) => a.author_id === profile.id) ?? null
  const otherAnswer = answers.find((a) => a.author_id !== profile.id) ?? null
  const catLabel = question?.category ? (CATEGORY_LABEL[question.category] ?? question.category) : null

  async function submitAnswer(e: FormEvent) {
    e.preventDefault()
    if (!question || busyAnswer) return
    const trimmed = answerText.trim()
    if (!trimmed) return
    setBusyAnswer(true)
    const { error } = await supabase.from('question_answers').insert({
      question_id: question.question_id,
      body: trimmed,
    })
    setBusyAnswer(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    clearAnswerDraft()
    void sendPushNotice({
      type: 'questions',
      title: `${preferredName(profile, 'Someone')} answered today's question 💭`,
      body: 'Answer yours to reveal both together!',
      url: PATHS.question,
    })
    await todayLoad.reload()
    await refresh()
  }

  async function submitOwnQuestion(e: FormEvent) {
    e.preventDefault()
    const trimmed = newQuestion.trim()
    if (trimmed.length < 4 || trimmed.length > 200 || busyQuestion) return
    setBusyQuestion(true)
    const { error } = await supabase.from('questions').insert({ text: trimmed, category: 'ours' })
    setBusyQuestion(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setNewQuestion('')
    show({ message: 'Added to the question bank 💭' })
  }

  const archive = archiveLoad.data ?? []
  const needle = archiveSearch.trim().toLowerCase()
  const filteredArchive = needle
    ? archive.filter(
        (e) =>
          e.question_text.toLowerCase().includes(needle) ||
          (e.myAnswer ?? '').toLowerCase().includes(needle) ||
          (e.otherAnswer ?? '').toLowerCase().includes(needle),
      )
    : archive
  const visibleArchive = filteredArchive.slice(0, archiveLimit)

  return (
    <div className="flex flex-col gap-5">
      {/* Today's question */}
      {todayLoad.failed && !todayLoad.data ? (
        <LoadError onRetry={() => void todayLoad.reload()} />
      ) : todayLoad.loading && !todayLoad.data ? (
        <div aria-hidden="true" className="h-56 animate-pulse rounded-card bg-card" />
      ) : question ? (
        <section aria-label="Today's question" className="card flex flex-col gap-4">
          {todayLoad.failed && <LoadError compact onRetry={() => void todayLoad.reload()} />}
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">Today&apos;s question</span>
            {catLabel && (
              <span className="rounded-full border border-line bg-bg px-3 py-1 text-xs font-semibold text-ink-soft">
                {catLabel}
              </span>
            )}
          </div>
          <h2 className="font-heading text-2xl font-semibold text-ink">{question.question_text}</h2>

          {!myAnswer ? (
            <form onSubmit={submitAnswer} className="flex flex-col gap-3">
              <DraftRestoredBanner restoredAt={answerRestoredAt} onStartFresh={clearAnswerDraft} />
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Your answer
                <textarea
                  className="field field-cap min-h-[110px] py-3"
                  maxLength={1000}
                  placeholder="Write your thoughts…"
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                />
              </label>
              <p className="text-xs text-ink-soft">
                {otherName} won&apos;t see it until you&apos;ve both answered.
              </p>
              <button type="submit" className="btn-primary self-start" disabled={!answerText.trim() || busyAnswer}>
                Lock in my answer
              </button>
            </form>
          ) : !otherAnswer ? (
            <div role="status" aria-live="polite" className="flex flex-col gap-3">
              <div className="rounded-2xl bg-bg p-4">
                <p className="mb-1 text-xs font-semibold text-ink-soft">You</p>
                <p className="whitespace-pre-wrap break-words text-ink">
                  <LinkedText text={myAnswer.body} />
                </p>
              </div>
              <div className="rounded-2xl border-2 border-dashed border-line bg-card2 p-4 text-center text-sm text-ink-soft">
                Saving your spot until {otherName} gets here… Both answers will appear together once they do ☁️
              </div>
            </div>
          ) : (
            <div role="status" aria-live="polite" className="flex flex-col gap-3">
              <p className="font-heading text-base font-semibold text-ink">Both answers are in ✨</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="reveal rounded-2xl bg-bg p-4">
                  <p className="mb-1 text-xs font-semibold text-ink-soft">You</p>
                  <p className="whitespace-pre-wrap break-words text-ink">
                    <LinkedText text={myAnswer.body} />
                  </p>
                </div>
                <div className="reveal-2 rounded-2xl bg-card2 p-4">
                  <p className="mb-1 text-xs font-semibold text-ink-soft">{otherName}</p>
                  <p className="whitespace-pre-wrap break-words text-ink">
                    <LinkedText text={otherAnswer.body} />
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Past questions archive (S-14: searchable) */}
      <section aria-label="Past questions" className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Past questions</h2>
          {archive.length > 0 && (
            <input
              type="search"
              value={archiveSearch}
              onChange={(e) => {
                setArchiveSearch(e.target.value)
                setArchiveLimit(5)
              }}
              placeholder="Search past answers…"
              aria-label="Search past answers"
              className="field min-h-[38px] max-w-[240px] py-1 text-sm"
            />
          )}
        </div>
        {archiveLoad.failed && !archiveLoad.data ? (
          <LoadError onRetry={() => void archiveLoad.reload()} />
        ) : (
          <>
            {archiveLoad.failed && <LoadError compact onRetry={() => void archiveLoad.reload()} />}
            {filteredArchive.length === 0 ? (
              <p className="text-ink-soft">
                {needle ? 'No past answers match that search.' : 'Past questions will collect here day by day.'}
              </p>
            ) : (
              <>
                <ul className="flex flex-col gap-3">
                  {visibleArchive.map((entry) => (
                    <li key={`${entry.date}-${entry.question_id}`} className="flex flex-col gap-2 rounded-2xl bg-bg p-4">
                      <p className="text-xs font-semibold text-ink-soft">{formatShortDate(entry.date)}</p>
                      <p className="font-heading text-base font-semibold text-ink">{entry.question_text}</p>
                      <p className="text-sm text-ink">
                        <span className="font-semibold">You: </span>
                        {entry.myAnswer ? (
                          <LinkedText text={entry.myAnswer} />
                        ) : (
                          <span className="text-ink-soft">no answer</span>
                        )}
                      </p>
                      <p className="text-sm text-ink">
                        <span className="font-semibold">{otherName}: </span>
                        {entry.otherAnswer ? (
                          <LinkedText text={entry.otherAnswer} />
                        ) : (
                          <span className="text-ink-soft">
                            {entry.myAnswer ? 'no answer' : 'hidden until you have both answered'}
                          </span>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
                {filteredArchive.length > archiveLimit && (
                  <button
                    type="button"
                    className="btn-soft self-start text-sm"
                    onClick={() => setArchiveLimit((n) => n + 5)}
                  >
                    Show more
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>

      {/* Add a question of your own */}
      <form onSubmit={submitOwnQuestion} className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Add a question of your own</h2>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Your question
          <input
            type="text"
            className="field field-cap"
            minLength={4}
            maxLength={200}
            placeholder="Something you'd love to ask each other…"
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className="btn-primary self-start"
          disabled={newQuestion.trim().length < 4 || busyQuestion}
        >
          Add question
        </button>
      </form>
    </div>
  )
}
