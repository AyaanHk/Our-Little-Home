import { useCallback, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { PlayIcon } from '../../components/CuteIcons'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { MoodOrb } from '../../components/MoodOrb'
import { truncateAtWord } from '../../lib/romantic'
import { moodFor } from '../../lib/moods'
import { feelingMetaFor } from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { YearInReviewStory, type StorySlide } from './YearInReviewStory'

interface YearInReviewData {
  year: number
  current_year: number
  start_year: number
  sweet_notes_count: number
  wishes_fulfilled_count: number
  gratitude_count: number
  feelings_count: number
  top_feeling: string | null
  selfie_days: number
  best_streak: number
  days_showed_up?: number
  top_mood: string | null
  letters_opened: number
  capsules_opened: number
  voice_notes_count: number
  timeline_count: number
  corkboard_count: number
  places_visited: number
  adventures_done: number
  goals_bloomed: number
  stars_earned: number
  badges_earned: number
  playlist_songs: number
  favorite_note: { id: string; author_id: string; body: string; created_at: string } | null
  saved_timeline_id: string | null
}

function isMissingRpc(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string | null; message?: string | null }
  return e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? '')
}

/**
 * Our Year in Review annual recap tab inside Time Capsule & Memories.
 * Aggregates strictly unlocked, published, non-deleted items server-side via `year_in_review(p_year)`.
 */
export function YearInReviewTab() {
  const { profile, other, settings } = useAuth()
  const { show } = useToast()

  const tz = profile?.timezone ?? 'UTC'
  const fallbackYear = (() => {
    try {
      return Number(
        new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric' }).format(new Date()),
      ) || new Date().getUTCFullYear()
    } catch {
      return new Date().getUTCFullYear()
    }
  })()

  const [selectedYear, setSelectedYear] = useState<number>(fallbackYear)
  const [saving, setSaving] = useState(false)
  const [storyOpen, setStoryOpen] = useState(false)
  const [fullNoteOpen, setFullNoteOpen] = useState(false)
  const [savedIdOverride, setSavedIdOverride] = useState<Record<number, string>>({})
  const [missingMigration, setMissingMigration] = useState(false)

  const loader = useCallback(async () => {
    const { data, error } = await supabase.rpc('year_in_review', { p_year: selectedYear })
    if (error) {
      if (isMissingRpc(error)) {
        setMissingMigration(true)
        return null
      }
      throw error
    }
    setMissingMigration(false)
    return data && typeof data === 'object' ? (data as YearInReviewData) : null
  }, [selectedYear])

  const { data: recap, loading, failed, reload } = useLoad(loader, `yir:${selectedYear}`)

  const startYear = (() => {
    if (recap?.start_year) return recap.start_year
    const parsed = settings?.start_date ? Number(settings.start_date.slice(0, 4)) : fallbackYear
    return Number.isFinite(parsed) && parsed >= 2000 && parsed <= fallbackYear ? parsed : fallbackYear
  })()
  const currentYear = recap?.current_year ?? fallbackYear
  const years: number[] = []
  for (let y = currentYear; y >= Math.min(startYear, currentYear); y -= 1) {
    years.push(y)
  }

  const savedTimelineId = savedIdOverride[selectedYear] ?? recap?.saved_timeline_id ?? null

  const localMonthDay = (() => {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date())
      const m = Number(parts.find((p) => p.type === 'month')?.value ?? 0)
      const d = Number(parts.find((p) => p.type === 'day')?.value ?? 0)
      return { month: m, day: d }
    } catch {
      const now = new Date()
      return { month: now.getUTCMonth() + 1, day: now.getUTCDate() }
    }
  })()

  const isYearFinished =
    selectedYear < currentYear ||
    (selectedYear === currentYear && localMonthDay.month === 12 && localMonthDay.day === 31)

  async function saveToTimeline() {
    if (saving || !isYearFinished) return
    setSaving(true)
    const { data: row, error: saveErr } = await supabase.rpc('save_year_in_review_to_timeline', {
      p_year: selectedYear,
    })
    setSaving(false)
    if (saveErr) {
      show({ message: saveErr.message?.includes('31 December') ? saveErr.message : SAVE_PROBLEM })
      return
    }
    const id = (row as { id?: string } | null)?.id ?? 'saved'
    const wasRefresh = Boolean(savedTimelineId)
    setSavedIdOverride((prev) => ({ ...prev, [selectedYear]: id }))
    softHaptic()
    playSoftSound('chime')
    show({
      message: wasRefresh
        ? `Refreshed Our ${selectedYear} in Review on the Timeline 💗`
        : `Saved Our ${selectedYear} in Review to the Timeline 💗`,
    })
    void reload()
  }

  const topMood = recap?.top_mood ? moodFor(recap.top_mood) : null
  const topFeeling = recap?.top_feeling ? feelingMetaFor(recap.top_feeling) : null
  const fullNoteBody = recap?.favorite_note?.body?.trim() ?? ''
  const noteFirstLine = fullNoteBody
    ? truncateAtWord(fullNoteBody.split('\n')[0], 180)
    : null
  const isNoteTruncated = Boolean(fullNoteBody && noteFirstLine && fullNoteBody !== noteFirstLine)
  const isEmptyYear =
    recap != null &&
    recap.sweet_notes_count === 0 &&
    recap.feelings_count === 0 &&
    recap.selfie_days === 0 &&
    recap.stars_earned === 0 &&
    recap.playlist_songs === 0 &&
    recap.timeline_count === 0

  return (
    <div className="flex flex-col gap-4">
      {years.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a year">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setSelectedYear(y)}
              aria-pressed={selectedYear === y}
              className={`filter-chip ${selectedYear === y ? 'filter-chip-active' : ''}`}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      {missingMigration && (
        <div role="status" className="card bg-card2 text-sm text-ink-soft">
          <p>This part of our home is still being built 🧱</p>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer font-semibold text-ink">Details</summary>
            <p className="mt-1">
              Ask whoever set up Our Little Home to apply migration <code>0037_v091_cozy_extras.sql</code> and <code>0038_stage1_year_review_fix.sql</code>.
            </p>
          </details>
        </div>
      )}

      {failed && <LoadError onRetry={() => void reload()} compact={Boolean(recap)} />}

      {!failed && loading && !recap && !missingMigration && (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-card bg-card" />
      )}

      {!failed && !missingMigration && recap && (
        <>
          <section className="card milestone-sparkles flex flex-col gap-4 bg-card2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-hand text-3xl leading-tight text-ink">
                  {recap.year === recap.current_year
                    ? `Our ${recap.year} so far 💗`
                    : `Our ${recap.year} in review ✨`}
                </h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Every unlocked note, smile, warmth tap, and milestone we shared in {recap.year}.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!isEmptyYear && (
                  <button
                    type="button"
                    onClick={() => setStoryOpen(true)}
                    className="btn-soft !min-h-[44px] !px-4 text-sm"
                  >
                    <PlayIcon className="h-3.5 w-3.5" />
                    <span>Watch our story</span>
                  </button>
                )}
                {isYearFinished ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveToTimeline()}
                    className={savedTimelineId ? 'btn-soft !min-h-[44px] !px-4 text-sm' : 'btn-primary !min-h-[44px] !px-4 text-sm'}
                  >
                    {saving
                      ? 'Saving…'
                      : savedTimelineId
                        ? 'Refresh our recap'
                        : `Save ${recap.year} to Timeline 💗`}
                  </button>
                ) : (
                  <p className="rounded-full bg-bg px-4 py-2 text-sm font-semibold text-ink-soft">
                    We can tuck this year away on 31 December 💗
                  </p>
                )}
              </div>
              {storyOpen && (
                <YearInReviewStory
                  year={recap.year}
                  petName={settings?.pet_name?.trim() || 'Biscuit'}
                  onClose={() => setStoryOpen(false)}
                  slides={(
                    [
                      { id: 'cover', emoji: '💗', title: 'We shared so much love', big: String(recap.feelings_count), subtitle: `Warmth taps sent throughout ${recap.year}` },
                      { id: 'notes', emoji: '📝', title: 'Sweet little notes', big: String(recap.sweet_notes_count), subtitle: 'Every word tucked away to re-read' },
                      { id: 'selfies', emoji: '📸', title: 'Days we both smiled', big: String(recap.selfie_days), subtitle: 'Showing up for each other every day' },
                      { id: 'streak', emoji: '🔥', title: 'Longest streak', big: `${recap.best_streak}d`, subtitle: 'Little habits that kept us close' },
                      { id: 'letters', emoji: '💌', title: 'Letters opened', big: String(recap.letters_opened), subtitle: 'Wax seals broken with happy sighs' },
                      { id: 'places', emoji: '🗺️', title: 'Places stamped', big: String(recap.places_visited), subtitle: 'Adventures we pinned together' },
                      { id: 'goals', emoji: '🌷', title: 'Goals bloomed', big: String(recap.goals_bloomed), subtitle: 'Dreams we grew side by side' },
                      { id: 'stars', emoji: '⭐', title: 'Stars gathered', big: String(recap.stars_earned), subtitle: 'Every shared smile counted together' },
                    ] as StorySlide[]
                  ).filter((s) => s.big !== '0' && s.big !== '0d')}
                />
              )}
            </div>

            {isEmptyYear ? (
              <EmptyState bare title={`Our ${recap.year} story is just beginning 🌱`}>
                As soon as you share notes, selfies, feelings, or songs in {recap.year}, they will bloom right here.
              </EmptyState>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl bg-bg p-3 text-center">
                    <dt className="text-xs font-semibold text-ink-soft">Warmth sent</dt>
                    <dd className="mt-0.5 font-heading text-2xl font-semibold text-ink">{recap.feelings_count}</dd>
                  </div>
                  <div className="rounded-2xl bg-bg p-3 text-center">
                    <dt className="text-xs font-semibold text-ink-soft">Sweet notes</dt>
                    <dd className="mt-0.5 font-heading text-2xl font-semibold text-ink">{recap.sweet_notes_count}</dd>
                  </div>
                  <div className="rounded-2xl bg-bg p-3 text-center">
                    <dt className="text-xs font-semibold text-ink-soft">Days we both smiled</dt>
                    <dd className="mt-0.5 font-heading text-2xl font-semibold text-ink">{recap.selfie_days}</dd>
                  </div>
                  <div className="rounded-2xl bg-bg p-3 text-center">
                    <dt className="text-xs font-semibold text-ink-soft">Best streak</dt>
                    <dd className="mt-0.5 font-heading text-2xl font-semibold text-ink">{recap.best_streak}d</dd>
                    {typeof recap.days_showed_up === 'number' && recap.days_showed_up > 0 && (
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {recap.days_showed_up} days we showed up here
                      </p>
                    )}
                  </div>
                </dl>

                {noteFirstLine && recap.favorite_note && (
                  isNoteTruncated ? (
                    <button
                      type="button"
                      onClick={() => setFullNoteOpen(true)}
                      className="w-full cursor-pointer rounded-2xl bg-bg p-4 text-left transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <p className="flex items-center justify-between gap-2 text-xs font-semibold text-ink-soft">
                        <span>
                          A sweet note from this year · {formatShortDate(recap.favorite_note.created_at, tz)}
                        </span>
                        <span className="shrink-0 font-semibold text-primary">Read full note ↗</span>
                      </p>
                      <p className="mt-1 font-hand text-2xl leading-snug text-ink">
                        &ldquo;{noteFirstLine}&rdquo;
                      </p>
                    </button>
                  ) : (
                    <div className="rounded-2xl bg-bg p-4">
                      <p className="text-xs font-semibold text-ink-soft">
                        A sweet note from this year · {formatShortDate(recap.favorite_note.created_at, tz)}
                      </p>
                      <p className="mt-1 font-hand text-2xl leading-snug text-ink">
                        &ldquo;{noteFirstLine}&rdquo;
                      </p>
                    </div>
                  )
                )}
              </>
            )}
          </section>

          {!isEmptyYear && (
            <section className="card flex flex-col gap-3" aria-label={`More ${recap.year} highlights`}>
              <h3 className="font-heading text-lg font-semibold text-ink">Little chapters from {recap.year}</h3>
              <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Stars gathered</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">⭐ {recap.stars_earned}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Wishes fulfilled</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🌟 {recap.wishes_fulfilled_count}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Gratitude hearts</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🌸 {recap.gratitude_count}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Letters opened</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">💌 {recap.letters_opened}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Capsules opened</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🔮 {recap.capsules_opened}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Voice notes</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🎙️ {recap.voice_notes_count}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Timeline &amp; corkboard</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">
                    📌 {recap.timeline_count + recap.corkboard_count}
                  </dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Playlist songs</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🎵 {recap.playlist_songs}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Places &amp; adventures</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">
                    🗺️ {recap.places_visited + recap.adventures_done}
                  </dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Goals bloomed</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🌷 {recap.goals_bloomed}</dd>
                </div>
                <div className="rounded-2xl bg-bg p-3">
                  <dt className="text-xs font-semibold text-ink-soft">Badges earned</dt>
                  <dd className="mt-0.5 font-heading text-lg font-semibold text-ink">🏅 {recap.badges_earned}</dd>
                </div>
                {(topMood || topFeeling) && (
                  <div className="rounded-2xl bg-bg p-3">
                    <dt className="text-xs font-semibold text-ink-soft">Top mood / warmth</dt>
                    <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                      {topMood && (
                        <>
                          <MoodOrb color={topMood.color} size={20} label={topMood.label} />
                          <span>{topMood.label}</span>
                        </>
                      )}
                      {topMood && topFeeling ? ' · ' : ''}
                      {topFeeling ? `${topFeeling.emoji} ${topFeeling.label}` : ''}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </>
      )}
      <Sheet
        open={fullNoteOpen && Boolean(recap?.favorite_note)}
        onClose={() => setFullNoteOpen(false)}
        title="A sweet note from this year 💗"
        placement="center"
      >
        {recap?.favorite_note && (
          <div className="flex flex-col gap-3">
            <p className="text-xs font-semibold text-ink-soft">
              {recap.favorite_note.author_id === profile?.id ? 'You' : preferredName(other, 'Your love')} ·{' '}
              {formatShortDate(recap.favorite_note.created_at, tz)}
            </p>
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl leading-relaxed text-ink">
              <LinkedText text={fullNoteBody} />
            </p>
          </div>
        )}
      </Sheet>
    </div>
  )
}
