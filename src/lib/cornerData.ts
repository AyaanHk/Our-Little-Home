import { supabase } from './supabase'
import { todayIn } from './time'

export interface FeedEvent {
  id: string
  type: string
  actor_id: string | null
  payload: Record<string, unknown>
  created_at: string
}

export interface CornerMood {
  author_id: string
  orb_color: string | null
  orb_shape: string | null
  note: string | null
  weather: string | null
  battery: number | null
  battery_note: string | null
}

export interface RecentFeeling {
  id: string
  from_id: string
  type: string
  item: string | null
  note: string | null
  created_at: string
  seen_at: string | null
}

export interface CachedQuestion {
  day: string
  questionId: string
}

export interface CornerPet {
  name: string
  species: string
  fullness: number
  happiness: number
  sleepiness: number
  level: number
  xp: number
  last_fed_at: string | null
  accessories: string[]
}

/** Everything the home screen, top bar and Today page need, gathered in one place. */
export interface CornerData {
  day: string
  moods: CornerMood[]
  selfies: { author_id: string; status: string }[]
  hasQuestionToday: boolean
  todayQuestionId?: string | null
  answers: { author_id: string }[]
  pet: CornerPet | null
  totalStars: number
  unlockedItems: string[]
  surprise: { content: Record<string, unknown> } | null
  carePackagesUnseen: number
  feelingsUnseen: number
  recentFeelings: RecentFeeling[]
  lettersWaiting: number
  capsulesWaiting: number
  recentNotes: number
  events: FeedEvent[]
  upcomingLetters: { id: string; from_id: string; deliver_at: string }[]
  upcomingCapsules: { id: string; author_id: string; unlock_at: string }[]
}

type Result<T> = PromiseLike<{ data: T[] | null; error: unknown }>

/** A missing table or a hiccup never breaks the home screen: it just counts as "nothing yet". */
async function rows<T>(query: Result<T>): Promise<T[]> {
  try {
    const { data, error } = await query
    return error || !data ? [] : data
  } catch {
    return []
  }
}

async function resolveTodayQuestionId(day: string, cached?: CachedQuestion | null): Promise<string | null> {
  if (cached && cached.day === day && cached.questionId) {
    return cached.questionId
  }
  try {
    const { data, error } = await supabase.rpc('todays_question', { p_day: day })
    if (error || !data) return null
    const list = Array.isArray(data) ? data : [data]
    const first = list[0] as { question_id?: string } | undefined
    return first?.question_id ?? null
  } catch {
    return null
  }
}

async function loadQuestionAndAnswers(
  day: string,
  cached?: CachedQuestion | null,
): Promise<{ questionId: string | null; answers: { author_id: string }[] }> {
  const questionId = await resolveTodayQuestionId(day, cached)
  if (!questionId) return { questionId: null, answers: [] }
  const answers = await rows<{ author_id: string }>(
    supabase.from('question_answers').select('author_id').eq('question_id', questionId),
  )
  return { questionId, answers }
}

export async function loadCornerData(
  meId: string,
  timeZone: string,
  now: Date = new Date(),
  cachedQuestion?: CachedQuestion | null,
): Promise<CornerData> {
  const day = todayIn(timeZone, now)
  const nowIso = now.toISOString()
  const since = new Date(now.getTime() - 86_400_000).toISOString()

  const [
    moods,
    selfies,
    questionInfo,
    pet,
    stars,
    unlocks,
    surprise,
    unseenFeelings,
    recentFeelings,
    letters,
    capsules,
    notes,
    events,
    upLetters,
    upCapsules,
  ] = await Promise.all([
    rows<CornerMood>(
      supabase.from('moods').select('author_id, orb_color, orb_shape, note, weather, battery, battery_note').eq('day', day),
    ),
    rows<CornerData['selfies'][number]>(supabase.from('selfies').select('author_id, status').eq('day', day)),
    loadQuestionAndAnswers(day, cachedQuestion),
    rows<CornerPet>(
      supabase
        .from('pet_state')
        .select('name, species, fullness, happiness, sleepiness, level, xp, last_fed_at, accessories')
        .limit(1),
    ),
    rows<{ amount: number }>(supabase.from('star_ledger').select('amount')),
    rows<{ item_key: string }>(supabase.from('room_unlocks').select('item_key')),
    rows<{ content: Record<string, unknown> }>(supabase.from('daily_surprises').select('content').eq('day', day).limit(1)),
    rows<{ id: string; type: string }>(supabase.from('feelings').select('id, type').eq('to_id', meId).is('seen_at', null)),
    rows<RecentFeeling>(
      supabase
        .from('feelings')
        .select('id, from_id, type, item, note, created_at, seen_at')
        .eq('to_id', meId)
        .order('created_at', { ascending: false })
        .limit(10),
    ),
    rows<{ id: string }>(supabase.from('letters').select('id').eq('to_id', meId).is('opened_at', null).lte('deliver_at', nowIso)),
    rows<{ id: string; author_id: string; unlock_at: string; opened_at: string | null }>(
      supabase.from('capsules').select('id, author_id, unlock_at, opened_at').lte('unlock_at', nowIso),
    ),
    rows<{ id: string }>(supabase.from('notes').select('id').neq('author_id', meId).eq('is_draft', false).is('deleted_at', null).gte('created_at', since)),
    rows<FeedEvent>(supabase.from('events_feed').select('id, type, actor_id, payload, created_at').order('created_at', { ascending: false }).limit(8)),
    rows<CornerData['upcomingLetters'][number]>(supabase.rpc('upcoming_letters')),
    rows<CornerData['upcomingCapsules'][number]>(supabase.rpc('upcoming_capsules')),
  ])

  const carePackagesUnseen = unseenFeelings.filter((f) => f.type === 'care-package').length
  const feelingsUnseen = unseenFeelings.length - carePackagesUnseen
  const rawPet = pet[0]
  const normalizedPet: CornerPet | null = rawPet
    ? {
        ...rawPet,
        accessories: Array.isArray(rawPet.accessories)
          ? rawPet.accessories.filter((a): a is string => typeof a === 'string')
          : [],
      }
    : null
  const totalStars = stars.reduce((acc, s) => acc + (Number.isFinite(Number(s.amount)) ? Number(s.amount) : 0), 0)
  const unlockedItems = unlocks.map((u) => u.item_key).filter((k): k is string => typeof k === 'string')

  return {
    day,
    moods,
    selfies,
    hasQuestionToday: Boolean(questionInfo.questionId),
    todayQuestionId: questionInfo.questionId,
    answers: questionInfo.answers,
    pet: normalizedPet,
    totalStars,
    unlockedItems,
    surprise: surprise[0] ?? null,
    carePackagesUnseen,
    feelingsUnseen,
    recentFeelings,
    lettersWaiting: letters.length,
    capsulesWaiting: capsules.filter((c) => c.author_id !== meId && !c.opened_at).length,
    recentNotes: notes.length,
    events,
    upcomingLetters: upLetters,
    upcomingCapsules: upCapsules,
  }
}
