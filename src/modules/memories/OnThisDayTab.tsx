import { useAuth } from '../../app/AuthProvider'
import { useRealtimeTables } from '../../app/CornerData'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SignedImage } from '../../components/SignedImage'
import { groupOnThisDay, matchOnThisDay, type OnThisDayItem } from '../../lib/memories'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

interface SelfieHistRow {
  id: string
  author_id: string
  day: string
  storage_path: string | null
  image_expires_at: string | null
  reaction: string | null
}

interface NoteHistRow {
  id: string
  author_id: string
  created_at: string
  kind: string
  body: string
  photo_path: string | null
}

interface TimelineHistRow {
  id: string
  created_by: string | null
  title: string
  event_date: string
  emoji: string | null
  description: string | null
  photo_path: string | null
}

interface AnswerHistRow {
  id: string
  author_id: string
  question_id: string
  created_at: string
  body: string
}

interface QuestionRow {
  id: string
  text: string
}

function ordinalDay(isoDay: string): string {
  const day = Number(isoDay.slice(8, 10))
  if (!Number.isInteger(day) || day < 1) return isoDay
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  if (day % 10 === 1) return `${day}st`
  if (day % 10 === 2) return `${day}nd`
  if (day % 10 === 3) return `${day}rd`
  return `${day}th`
}

export function OnThisDayTab() {
  const { profile, other } = useAuth()
  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(timeZone)

  const loaded = useLoad<OnThisDayItem[]>(
    async () => {
      if (!meId) return []
      const [selfiesRes, notesRes, timelineRes, answersRes, questionsRes] = await Promise.all([
        supabase
          .from('selfies')
          .select('id, author_id, day, storage_path, image_expires_at, reaction')
          .eq('status', 'confirmed')
          .limit(400),
        supabase
          .from('notes')
          .select('id, author_id, created_at, kind, body, photo_path')
          .eq('is_draft', false)
          .is('deleted_at', null)
          .limit(400),
        supabase
          .from('timeline_events')
          .select('id, created_by, title, event_date, emoji, description, photo_path')
          .is('deleted_at', null)
          .limit(400),
        supabase
          .from('question_answers')
          .select('id, author_id, question_id, created_at, body')
          .limit(400),
        supabase.from('questions').select('id, text').limit(400),
      ])

      if (selfiesRes.error) throw selfiesRes.error
      if (notesRes.error) throw notesRes.error
      if (timelineRes.error) throw timelineRes.error
      if (answersRes.error) throw answersRes.error

      const qMap = new Map<string, string>()
      for (const q of (questionsRes.data ?? []) as QuestionRow[]) {
        if (q?.id && q.text) qMap.set(q.id, q.text)
      }

      const matched: OnThisDayItem[] = []
      const nowMs = Date.now()

      for (const s of (selfiesRes.data ?? []) as SelfieHistRow[]) {
        const match = s?.day ? matchOnThisDay(todayStr, s.day) : null
        if (!match) continue
        const unexpired =
          s.storage_path &&
          (!s.image_expires_at || Date.parse(s.image_expires_at) > nowMs)
        matched.push({
          id: `selfie-${s.id}`,
          kind: 'selfie',
          date: s.day,
          match,
          authorId: s.author_id,
          emoji: s.reaction || '📸',
          title: 'Daily selfie',
          photoPath: unexpired ? s.storage_path : null,
          bucket: 'selfies',
        })
      }

      for (const n of (notesRes.data ?? []) as NoteHistRow[]) {
        if (!n?.created_at) continue
        const day = todayIn(timeZone, new Date(n.created_at))
        const match = matchOnThisDay(todayStr, day)
        if (!match) continue
        matched.push({
          id: `note-${n.id}`,
          kind: 'note',
          date: day,
          match,
          authorId: n.author_id,
          emoji: n.kind === 'wish' ? '🌱' : '🌸',
          title: n.kind === 'wish' ? 'Little wish' : 'Sweet note',
          body: n.body,
          photoPath: n.photo_path,
          bucket: 'memories',
        })
      }

      for (const te of (timelineRes.data ?? []) as TimelineHistRow[]) {
        const match = te?.event_date ? matchOnThisDay(todayStr, te.event_date) : null
        if (!match) continue
        matched.push({
          id: `timeline-${te.id}`,
          kind: 'timeline',
          date: te.event_date,
          match,
          authorId: te.created_by,
          emoji: te.emoji || '✨',
          title: te.title,
          body: te.description,
          photoPath: te.photo_path,
          bucket: 'memories',
        })
      }

      for (const qa of (answersRes.data ?? []) as AnswerHistRow[]) {
        if (!qa?.created_at) continue
        const day = todayIn(timeZone, new Date(qa.created_at))
        const match = matchOnThisDay(todayStr, day)
        if (!match) continue
        matched.push({
          id: `answer-${qa.id}`,
          kind: 'answer',
          date: day,
          match,
          authorId: qa.author_id,
          emoji: '💭',
          title: 'Question of the day',
          questionText: qMap.get(qa.question_id) ?? null,
          body: qa.body,
        })
      }

      return matched
    },
    `on-this-day|${meId}|${todayStr}`,
  )

  useRealtimeTables(['selfies', 'notes', 'timeline_events', 'question_answers'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'Someone')
  const whoLabel = (authorId?: string | null) => {
    if (!authorId) return null
    return authorId === meId ? 'You' : otherName
  }

  const groups = groupOnThisDay(loaded.data ?? [])
  const ordinal = ordinalDay(todayStr)

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-col gap-1">
        <h2 className="font-heading text-xl font-semibold text-ink">On This Day</h2>
        <p className="text-sm text-ink-soft">
          Sweet little echoes from every {ordinal} across months and years gone by.
        </p>
      </div>

      {groups.length === 0 && !loaded.loading && (
        <EmptyState title="Quiet skies for today's date">
          Biscuit checked every past {ordinal}, and nothing is tucked away for this day of the month yet. Every note, selfie, and milestone you add today will bloom back here later.
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.label} aria-label={group.label} className="flex flex-col gap-3">
          <h3 className="font-heading text-lg font-semibold text-primary">✨ {group.label}</h3>
          <div className="flex flex-col gap-3">
            {group.items.map((item) => {
              const who = whoLabel(item.authorId)
              return (
                <article
                  key={item.id}
                  className="on-this-day-strip card flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-xl">
                        {item.emoji || '✨'}
                      </span>
                      <span className="font-heading text-base font-semibold text-ink">
                        {item.title || 'Memory'}
                      </span>
                    </div>
                    <span className="text-xs text-ink-soft">
                      {who ? `${who} · ` : ''}
                      {formatShortDate(item.date)} {item.date.slice(0, 4)}
                    </span>
                  </div>

                  {item.questionText && (
                    <p className="text-xs font-semibold italic text-ink-soft">
                      “{item.questionText}”
                    </p>
                  )}

                  {item.body && (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                      {item.body}
                    </p>
                  )}

                  {item.photoPath && item.bucket && (
                    <SignedImage
                      bucket={item.bucket}
                      path={item.photoPath}
                      alt={item.title || 'Memory photo'}
                      fit="contain"
                      expandable
                      downloadName={`memory-${item.date}.webp`}
                    />
                  )}
                </article>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
