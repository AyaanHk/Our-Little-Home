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

/** Everything the home screen, top bar and Today page need, gathered in one place. */
export interface CornerData {
  day: string
  moods: CornerMood[]
  selfies: { author_id: string; status: string }[]
  hasQuestionToday: boolean
  answers: { author_id: string }[]
  pet: { name: string; last_fed_at: string | null } | null
  surprise: { content: Record<string, unknown> } | null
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

export async function loadCornerData(meId: string, timeZone: string, now: Date = new Date()): Promise<CornerData> {
  const day = todayIn(timeZone, now)
  const nowIso = now.toISOString()
  const since = new Date(now.getTime() - 86_400_000).toISOString()

  try {
    await supabase.rpc('todays_question', { p_day: day })
  } catch {
    // Ignore: home screen remains tolerant if the RPC fails or is unavailable.
  }

  const assignment = (await rows<{ question_id: string }>(
    supabase.from('daily_question_assignments').select('question_id').eq('date', day).limit(1),
  ))[0]

  const [
    moods,
    selfies,
    answers,
    pet,
    surprise,
    feelings,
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
    assignment
      ? rows<{ author_id: string }>(supabase.from('question_answers').select('author_id').eq('question_id', assignment.question_id))
      : Promise.resolve([] as { author_id: string }[]),
    rows<{ name: string; last_fed_at: string | null }>(supabase.from('pet_state').select('name, last_fed_at').limit(1)),
    rows<{ content: Record<string, unknown> }>(supabase.from('daily_surprises').select('content').eq('day', day).limit(1)),
    rows<{ id: string }>(supabase.from('feelings').select('id').eq('to_id', meId).is('seen_at', null)),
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

  return {
    day,
    moods,
    selfies,
    hasQuestionToday: Boolean(assignment),
    answers,
    pet: pet[0] ?? null,
    surprise: surprise[0] ?? null,
    feelingsUnseen: feelings.length,
    recentFeelings,
    lettersWaiting: letters.length,
    capsulesWaiting: capsules.filter((c) => c.author_id !== meId && !c.opened_at).length,
    recentNotes: notes.length,
    events,
    upcomingLetters: upLetters,
    upcomingCapsules: upCapsules,
  }
}
