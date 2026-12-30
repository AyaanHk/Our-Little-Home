import { CITY_PRESETS } from './adventures'

export type QuizCategory = 'romantic' | 'favorites' | 'memories' | 'what_would_i_do' | 'silly'

export interface QuizCategoryDef {
  id: QuizCategory
  label: string
  emoji: string
}

export const QUIZ_CATEGORIES: readonly QuizCategoryDef[] = [
  { id: 'romantic', label: 'Romantic', emoji: '💞' },
  { id: 'favorites', label: 'Favorites', emoji: '💗' },
  { id: 'memories', label: 'Memories', emoji: '✨' },
  { id: 'what_would_i_do', label: 'What would I do', emoji: '🤔' },
  { id: 'silly', label: 'Silly', emoji: '😄' },
]

export interface QuizQuestionRow {
  id: string
  created_at: string
  created_by: string | null
  text: string
  category: QuizCategory | null
}

export interface QuizAnswerRow {
  id: string
  created_at: string
  question_id: string
  about_id: string
  answered_by: string
  answer: string | null
  guess: string | null
}

export interface QuizPairResult {
  questionId: string
  aboutId: string
  realAnswer: string
  guess: string
  matched: boolean
}

export interface QuizScoreSummary {
  totalRevealed: number
  matched: number
  pairs: QuizPairResult[]
}

export interface ThisOrThatPairRow {
  id: string
  created_at: string
  created_by: string | null
  option_a: string
  option_b: string
}

export interface ThisOrThatChoiceRow {
  id: string
  created_at: string
  pair_id: string
  user_id: string
  choice: 'a' | 'b'
}

export interface ThisOrThatMatchSummary {
  totalPairs: number
  bothAnswered: number
  matches: number
  mismatches: number
  waitingForMe: number
  waitingForOther: number
}

export type UsTriviaSourceKind = 'timeline' | 'bucket' | 'wishlist' | 'quiz'

export interface UsTriviaQuestion {
  id: string
  source: UsTriviaSourceKind
  prompt: string
  options: [string, string, string, string]
  correctIndex: number
  detail: string
}

export interface UsTriviaSources {
  timelineEvents?: readonly { id: string; title: string; event_date: string; emoji?: string | null }[]
  bucketPlaces?: readonly { id: string; title: string; status: string; visited_on?: string | null }[]
  revealedWishlist?: readonly { id: string; title: string; revealed: boolean; occasion?: string | null; owner_id?: string }[]
  quizQuestions?: readonly { id: string; text: string }[]
  quizAnswers?: readonly { id: string; question_id: string; about_id: string; answered_by: string; answer: string | null }[]
  names?: Record<string, string>
}

export const MIN_TRIVIA_FACTS = 3

/** Normalizes free-text quiz answers for forgiving match checks. */
export function normalizeAnswerText(raw: string | null | undefined): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const QUIZ_STOP_WORDS = new Set([
  'the', 'a', 'an', 'my', 'your', 'our', 'me', 'you', 'i', 'we', 'us', 'it', 'is',
  'and', 'or', 'to', 'of', 'in', 'on', 'at', 'with', 'for', 'when', 'that', 'this',
])

/**
 * Checks whether a quiz guess matches the real answer without letting stop words
 * (like "the" or "your") or tiny substrings trigger a false match (C-09).
 */
export function isQuizAnswerMatch(real: string | null | undefined, guess: string | null | undefined): boolean {
  const realNorm = normalizeAnswerText(real)
  const guessNorm = normalizeAnswerText(guess)
  if (!realNorm || !guessNorm) return false
  if (realNorm === guessNorm) return true
  if (realNorm.length < 3 || guessNorm.length < 3) return false

  const realMeaningful = Array.from(
    new Set(realNorm.split(' ').filter((t) => t && !QUIZ_STOP_WORDS.has(t))),
  )
  const guessMeaningful = Array.from(
    new Set(guessNorm.split(' ').filter((t) => t && !QUIZ_STOP_WORDS.has(t))),
  )
  if (realMeaningful.length === 0 || guessMeaningful.length === 0) return false

  const realClean = realMeaningful.join(' ')
  const guessClean = guessMeaningful.join(' ')
  if (realClean === guessClean) return true

  const [shorter, longer] = realClean.length <= guessClean.length ? [realClean, guessClean] : [guessClean, realClean]
  if (shorter.length >= 3) {
    const boundaryRe = new RegExp(`(^|\\s)${escapeRegExp(shorter)}(\\s|$)`)
    if (boundaryRe.test(longer)) return true
  }

  const shorterTokens = realMeaningful.length <= guessMeaningful.length ? realMeaningful : guessMeaningful
  const longerSet = new Set(realMeaningful.length <= guessMeaningful.length ? guessMeaningful : realMeaningful)
  const overlap = shorterTokens.filter((t) => longerSet.has(t))
  const hasMeaningfulToken = overlap.some((t) => t.length >= 3)
  return hasMeaningfulToken && overlap.length / Math.max(1, shorterTokens.length) >= 0.5
}

/** Scores revealed Know-Me Quiz pairs where BOTH the real answer and the guess exist. */
export function scoreQuizPairs(rows: readonly QuizAnswerRow[]): QuizScoreSummary {
  const realMap = new Map<string, QuizAnswerRow>()
  const guessMap = new Map<string, QuizAnswerRow>()

  for (const row of rows) {
    const key = `${row.question_id}::${row.about_id}`
    if (row.answered_by === row.about_id && row.answer && row.answer.trim()) {
      realMap.set(key, row)
    } else if (row.answered_by !== row.about_id && row.guess && row.guess.trim()) {
      guessMap.set(key, row)
    }
  }

  const pairs: QuizPairResult[] = []
  let matched = 0

  for (const [key, real] of realMap.entries()) {
    const guess = guessMap.get(key)
    if (!guess) continue
    const isMatch = isQuizAnswerMatch(real.answer, guess.guess)
    if (isMatch) matched += 1
    pairs.push({
      questionId: real.question_id,
      aboutId: real.about_id,
      realAnswer: real.answer!.trim(),
      guess: guess.guess!.trim(),
      matched: isMatch,
    })
  }

  return { totalRevealed: pairs.length, matched, pairs }
}

/** Summarizes This or That matches, mismatches, and waiting counts from the current member's view. */
export function matchThisOrThat(
  pairs: readonly ThisOrThatPairRow[],
  choices: readonly ThisOrThatChoiceRow[],
  meId: string,
): ThisOrThatMatchSummary {
  const byPair = new Map<string, ThisOrThatChoiceRow[]>()
  for (const c of choices) {
    const list = byPair.get(c.pair_id) ?? []
    list.push(c)
    byPair.set(c.pair_id, list)
  }

  let bothAnswered = 0
  let matches = 0
  let mismatches = 0
  let waitingForMe = 0
  let waitingForOther = 0

  for (const pair of pairs) {
    const list = byPair.get(pair.id) ?? []
    const mine = list.find((c) => c.user_id === meId)
    const other = list.find((c) => c.user_id !== meId)

    if (mine && other) {
      bothAnswered += 1
      if (mine.choice === other.choice) matches += 1
      else mismatches += 1
    } else if (other && !mine) {
      waitingForMe += 1
    } else if (mine && !other) {
      waitingForOther += 1
    }
  }

  return {
    totalPairs: pairs.length,
    bothAnswered,
    matches,
    mismatches,
    waitingForMe,
    waitingForOther,
  }
}

function seededUnit(seed: number, step: number): number {
  const x = Math.sin((seed + 1) * 12.9898 + (step + 1) * 78.233) * 43758.5453
  return x - Math.floor(x)
}

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(seededUnit(seed, i) * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const FALLBACK_PLACES = ['Kyoto', 'Reykjavik', 'Paris', 'Istanbul', 'Lisbon', 'Santorini']
const FALLBACK_DATES = ['2024-02-14', '2025-05-03', '2025-09-18', '2026-01-22', '2026-06-11', '2026-10-08']
const FALLBACK_WISHES = ['Hand-knit scarf', 'Ceramic tea mug', 'Polaroid album', 'Cozy slippers', 'Paper lantern']
const FALLBACK_ANSWERS = ['Hot cocoa', 'Rainy afternoons', 'Garlic noodles', 'Sunflower', 'Midnight stroll']

function pickFourOptions(
  correct: string,
  pool: readonly string[],
  fallbacks: readonly string[],
  seed: number,
): { options: [string, string, string, string]; correctIndex: number } {
  const cleanCorrect = correct.trim()
  const seen = new Set<string>([cleanCorrect.toLowerCase()])
  const distractors: string[] = []

  const candidates = [...seededShuffle(pool, seed + 17), ...seededShuffle(fallbacks, seed + 41)]
  for (const raw of candidates) {
    const item = raw.trim()
    if (!item || seen.has(item.toLowerCase())) continue
    seen.add(item.toLowerCase())
    distractors.push(item)
    if (distractors.length === 3) break
  }

  const ordered = seededShuffle([cleanCorrect, ...distractors], seed + 73) as [string, string, string, string]
  return {
    options: ordered,
    correctIndex: ordered.indexOf(cleanCorrect),
  }
}

/**
 * Builds 4-option multiple-choice "Us Trivia" questions from real app data.
 * Only uses REVEALED wishlist items and revealed self-answered quiz rows.
 * Returns [] cleanly when fewer than MIN_TRIVIA_FACTS (3) facts exist.
 */
export function buildUsTrivia(
  sources: UsTriviaSources,
  opts: { seed?: number; maxQuestions?: number } = {},
): UsTriviaQuestion[] {
  const seed = opts.seed ?? 1
  const maxQuestions = Math.max(1, opts.maxQuestions ?? 12)
  const names = sources.names ?? {}

  const timeline = (sources.timelineEvents ?? []).filter((t) => t.title.trim() && t.event_date.trim())
  const bucket = (sources.bucketPlaces ?? []).filter((b) => b.title.trim())
  // Never include unrevealed wishlist items.
  const wishlist = (sources.revealedWishlist ?? []).filter((w) => w.revealed === true && w.title.trim())
  const qTextById = new Map<string, string>()
  for (const q of sources.quizQuestions ?? []) {
    if (q.id && q.text.trim()) qTextById.set(q.id, q.text.trim())
  }
  const selfAnswers = (sources.quizAnswers ?? []).filter(
    (a) => a.answered_by === a.about_id && a.answer && a.answer.trim() && qTextById.has(a.question_id),
  )

  const totalFacts = timeline.length + bucket.length + wishlist.length + selfAnswers.length
  if (totalFacts < MIN_TRIVIA_FACTS) return []

  const allDates = timeline.map((t) => t.event_date.trim())
  const allPlacesNorm = new Set(bucket.map((b) => b.title.trim().toLowerCase()))
  const visitedPlacesNorm = new Set(
    bucket.filter((b) => b.status === 'visited').map((b) => b.title.trim().toLowerCase()),
  )
  const dreamingPlaces = bucket.filter((b) => b.status !== 'visited').map((b) => b.title.trim())
  const nonBucketPlaces = [
    ...CITY_PRESETS.map((c) => c.name),
    ...FALLBACK_PLACES,
  ].filter((name) => !allPlacesNorm.has(name.trim().toLowerCase()))
  const nonVisitedPlaces = [
    ...dreamingPlaces,
    ...nonBucketPlaces,
  ].filter((name) => !visitedPlacesNorm.has(name.trim().toLowerCase()))
  const allQuizAnswers = selfAnswers.map((a) => a.answer!.trim())

  const questions: UsTriviaQuestion[] = []
  let idx = 0

  for (const ev of timeline) {
    const title = ev.title.trim()
    const emoji = ev.emoji?.trim() ? `${ev.emoji.trim()} ` : ''
    const { options, correctIndex } = pickFourOptions(ev.event_date.trim(), allDates, FALLBACK_DATES, seed + idx * 11)
    questions.push({
      id: `trivia-tl-${ev.id}`,
      source: 'timeline',
      prompt: `When did ${emoji}"${title}" happen?`,
      options,
      correctIndex,
      detail: `${emoji}${title} — ${ev.event_date.trim()}`,
    })
    idx += 1
  }

  for (const place of bucket) {
    const title = place.title.trim()
    const isVisited = place.status === 'visited'
    // Never pull another real bucket-list (or visited) place as a "wrong" distractor.
    const pool = isVisited ? nonVisitedPlaces : nonBucketPlaces
    const safeFallbacks = FALLBACK_PLACES.filter((name) =>
      isVisited ? !visitedPlacesNorm.has(name.toLowerCase()) : !allPlacesNorm.has(name.toLowerCase()),
    )
    const { options, correctIndex } = pickFourOptions(title, pool, safeFallbacks, seed + idx * 13)
    const prompt = isVisited
      ? 'Which of these places have we already stamped as visited?'
      : 'Which of these dream places is pinned on our bucket list?'
    questions.push({
      id: `trivia-bp-${place.id}`,
      source: 'bucket',
      prompt,
      options,
      correctIndex,
      detail: place.visited_on ? `${title} (visited ${place.visited_on})` : `${title} (${place.status})`,
    })
    idx += 1
  }

  for (const item of wishlist) {
    const title = item.title.trim()
    const owner = item.owner_id && names[item.owner_id] ? names[item.owner_id] : 'one of us'
    const occ = item.occasion?.trim() ? ` for ${item.occasion.trim()}` : ''
    // Exclude ALL revealed wishes owned by the same person so there is only one right answer.
    const sameOwnerNorm = new Set(
      wishlist
        .filter((w) => (item.owner_id ? w.owner_id === item.owner_id : w.id === item.id))
        .map((w) => w.title.trim().toLowerCase()),
    )
    const otherOwnerWishes = wishlist
      .filter((w) => item.owner_id && w.owner_id && w.owner_id !== item.owner_id)
      .map((w) => w.title.trim())
      .filter((t) => !sameOwnerNorm.has(t.toLowerCase()))
    const safeWishFallbacks = FALLBACK_WISHES.filter((t) => !sameOwnerNorm.has(t.toLowerCase()))
    const { options, correctIndex } = pickFourOptions(
      title,
      otherOwnerWishes,
      safeWishFallbacks,
      seed + idx * 17,
    )
    questions.push({
      id: `trivia-wl-${item.id}`,
      source: 'wishlist',
      prompt: `Which revealed wish did ${owner} add${occ}?`,
      options,
      correctIndex,
      detail: `${owner}'s wishlist: ${title}`,
    })
    idx += 1
  }

  for (const ans of selfAnswers) {
    const qText = qTextById.get(ans.question_id)!
    const who = names[ans.about_id] ?? 'Someone'
    const { options, correctIndex } = pickFourOptions(ans.answer!.trim(), allQuizAnswers, FALLBACK_ANSWERS, seed + idx * 19)
    questions.push({
      id: `trivia-qz-${ans.id}`,
      source: 'quiz',
      prompt: `For ${who}: "${qText}"`,
      options,
      correctIndex,
      detail: `${who} answered: ${ans.answer!.trim()}`,
    })
    idx += 1
  }

  return seededShuffle(questions, seed).slice(0, maxQuestions)
}
