import { reviewWeek, weekStartFor } from './review'
import { buildWeeklyRecap, type SelfieRow, type ServerStreakSummary, type WeeklyRecap } from './showUp'
import { supabase } from './supabase'
import { todayIn } from './time'
import type { RoomUnlock } from './world'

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
  id?: string
  name: string
  species: string
  fullness: number
  happiness: number
  sleepiness: number
  level: number
  xp: number
  last_fed_at: string | null
  last_pet_at?: string | null
  last_played_at?: string | null
  accessories: string[]
}

/** Everything the home screen, top bar, Today page, and Phase 4 tabs need, gathered in one place. */
export interface CornerData {
  day: string
  moods: CornerMood[]
  selfies: { author_id: string; status: string }[]
  todaySelfies?: SelfieRow[]
  hasQuestionToday: boolean
  todayQuestionId?: string | null
  answers: { author_id: string }[]
  pet: CornerPet | null
  totalStars: number
  unlockedItems: string[]
  roomUnlocks?: RoomUnlock[]
  roomUnlocksError?: boolean
  streakSummary?: ServerStreakSummary | null
  weeklyRecap?: WeeklyRecap | null
  surprise: { content: Record<string, unknown> } | null
  carePackagesUnseen: number
  feelingsUnseen: number
  recentFeelings: RecentFeeling[]
  lettersWaiting: number
  deliveredLettersWaiting?: { id: string; from_id: string; deliver_at: string }[]
  unredeemedPromisesForMe?: number
  activePromisesForMe?: { id: string; from_id: string; title: string; created_at: string; expires_at: string | null }[]
  recentVoiceNotes?: { id: string; from_id: string; duration_s: number; caption: string | null; created_at: string }[]
  latestUnseenFeeling?: RecentFeeling | null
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

async function rowsWithStatus<T>(query: Result<T>): Promise<{ data: T[]; failed: boolean }> {
  try {
    const { data, error } = await query
    if (error) return { data: [], failed: true }
    return { data: data ?? [], failed: false }
  } catch {
    return { data: [], failed: true }
  }
}

async function loadStarTotal(): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('star_total')
    if (error || data === null || data === undefined) return 0
    const n = Number(data)
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

async function loadStreakSummary(): Promise<ServerStreakSummary | null> {
  try {
    const { data, error } = await supabase.rpc('show_up_streak_summary')
    if (error || !data || typeof data !== 'object') return null
    const raw = data as Record<string, unknown>
    if (typeof raw.current !== 'number' || typeof raw.activeCutoff !== 'string') return null
    return {
      current: Number(raw.current) || 0,
      best: Number(raw.best) || 0,
      graceUsedThisWeek: Boolean(raw.graceUsedThisWeek),
      graceDays: Array.isArray(raw.graceDays) ? raw.graceDays.filter((d): d is string => typeof d === 'string') : [],
      totalBothDays: Number(raw.totalBothDays) || 0,
      activeCutoff: raw.activeCutoff,
      recentDays: Array.isArray(raw.recentDays)
        ? (raw.recentDays as ServerStreakSummary['recentDays']).filter(
            (r) => r && typeof r.day === 'string' && (r.kind === 'both' || r.kind === 'grace' || r.kind === 'open'),
          )
        : [],
    }
  } catch {
    return null
  }
}

async function loadSundayRecap(day: string): Promise<WeeklyRecap | null> {
  if (!reviewWeek(day).isSunday) return null
  const weekStart = weekStartFor(day)
  // Pad by 1 day for timezone offset when querying timestamptz star_ledger rows.
  const starSince = new Date(Date.parse(`${weekStart}T00:00:00Z`) - 86_400_000).toISOString()
  const [weekSelfies, weekStars] = await Promise.all([
    rows<Pick<SelfieRow, 'author_id' | 'day' | 'status' | 'reaction'>>(
      supabase
        .from('selfies')
        .select('author_id, day, status, reaction')
        .gte('day', weekStart)
        .lte('day', day),
    ),
    rows<{ amount: number }>(supabase.from('star_ledger').select('amount').gte('created_at', starSince)),
  ])
  return buildWeeklyRecap(weekSelfies, weekStars)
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
    todaySelfies,
    questionInfo,
    pet,
    totalStars,
    unlocksResult,
    streakSummary,
    weeklyRecap,
    surprise,
    unseenFeelings,
    recentFeelings,
    letters,
    promises,
    voiceNotes,
    capsules,
    notes,
    events,
    upLetters,
    upCapsules,
  ] = await Promise.all([
    rows<CornerMood>(
      supabase
        .from('moods')
        .select('author_id, orb_color, orb_shape, note, weather, battery, battery_note')
        .eq('day', day),
    ),
    rows<SelfieRow>(supabase.from('selfies').select('*').eq('day', day)),
    loadQuestionAndAnswers(day, cachedQuestion),
    rows<CornerPet>(
      supabase
        .from('pet_state')
        .select('id, name, species, fullness, happiness, sleepiness, level, xp, last_fed_at, last_pet_at, last_played_at, accessories')
        .limit(1),
    ),
    loadStarTotal(),
    rowsWithStatus<RoomUnlock>(supabase.from('room_unlocks').select('*')),
    loadStreakSummary(),
    loadSundayRecap(day),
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
    rows<{ id: string; from_id: string; deliver_at: string }>(
      supabase
        .from('letters')
        .select('id, from_id, deliver_at')
        .eq('to_id', meId)
        .is('opened_at', null)
        .lte('deliver_at', nowIso)
        .order('deliver_at', { ascending: false }),
    ),
    rows<{ id: string; from_id: string; title: string; created_at: string; expires_at: string | null }>(
      supabase
        .from('promises')
        .select('id, from_id, title, created_at, expires_at')
        .eq('to_id', meId)
        .is('redeemed_at', null)
        .order('created_at', { ascending: false })
        .limit(20),
    ),
    rows<{ id: string; from_id: string; duration_s: number; caption: string | null; created_at: string }>(
      supabase
        .from('voice_notes')
        .select('id, from_id, duration_s, caption, created_at')
        .eq('to_id', meId)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(5),
    ),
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
  const nowMs = now.getTime()
  const activePromisesForMe = promises.filter((p) => !p.expires_at || Date.parse(p.expires_at) > nowMs)
  const latestUnseenFeeling = recentFeelings.find((f) => f.type !== 'care-package' && !f.seen_at) ?? null
  const rawPet = pet[0]
  const normalizedPet: CornerPet | null = rawPet
    ? {
        ...rawPet,
        id: rawPet.id ?? '',
        last_pet_at: rawPet.last_pet_at ?? null,
        last_played_at: rawPet.last_played_at ?? null,
        accessories: Array.isArray(rawPet.accessories)
          ? rawPet.accessories.filter((a): a is string => typeof a === 'string')
          : [],
      }
    : null
  const roomUnlocks = unlocksResult.data
  const unlockedItems = roomUnlocks.map((u) => u.item_key).filter((k): k is string => typeof k === 'string')
  const selfies = todaySelfies.map((s) => ({ author_id: s.author_id, status: s.status }))

  return {
    day,
    moods,
    selfies,
    todaySelfies,
    hasQuestionToday: Boolean(questionInfo.questionId),
    todayQuestionId: questionInfo.questionId,
    answers: questionInfo.answers,
    pet: normalizedPet,
    totalStars,
    unlockedItems,
    roomUnlocks,
    roomUnlocksError: unlocksResult.failed,
    streakSummary,
    weeklyRecap,
    surprise: surprise[0] ?? null,
    carePackagesUnseen,
    feelingsUnseen,
    recentFeelings,
    lettersWaiting: letters.length,
    deliveredLettersWaiting: letters,
    unredeemedPromisesForMe: activePromisesForMe.length,
    activePromisesForMe,
    recentVoiceNotes: voiceNotes,
    latestUnseenFeeling,
    capsulesWaiting: capsules.filter((c) => c.author_id !== meId && !c.opened_at).length,
    recentNotes: notes.length,
    events,
    upcomingLetters: upLetters,
    upcomingCapsules: upCapsules,
  }
}
