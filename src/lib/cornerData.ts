import { canUnsealCapsule, isCapsuleOpenedBy, matchOnThisDay, type CapsuleRecipient } from './memories'
import { reviewWeek, weekStartFor } from './review'
import { buildWeeklyRecap, type SelfieRow, type ServerStreakSummary, type WeeklyRecap } from './showUp'
import { supabase } from './supabase'
import { isSurpriseOpenedBy } from './surprises'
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

export interface GoodnightTuckRow {
  id: string
  night_day: string
  from_id: string
  to_id: string
  created_at: string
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
  deliveredLettersWaiting?: { id: string; from_id: string; deliver_at: string; open_together?: boolean }[]
  unredeemedPromisesForMe?: number
  activePromisesForMe?: { id: string; from_id: string; title: string; created_at: string; expires_at: string | null }[]
  recentVoiceNotes?: {
    id: string
    from_id: string
    duration_s: number
    caption: string | null
    created_at: string
    listened_at?: string | null
    play_count?: number
  }[]
  latestUnseenFeeling?: RecentFeeling | null
  totalFeelingsCount?: number
  usedLegacyFallback?: boolean
  capsulesWaiting: number
  unlockedCapsulesWaiting?: { id: string; author_id: string; title?: string | null; to?: string | null; unlock_at: string }[]
  onThisDayCount?: number
  quizWaiting?: number
  thisOrThatWaiting?: number
  activeGoals?: number
  bucketDreaming?: number
  revealedWishlistForMe?: number
  wishlistFulfillPending?: number
  badgesCount?: number
  unlockablesCount?: number
  dailySurpriseOpenedByMe?: boolean
  latestPartnerNoteAt?: string | null
  goodnightTucks?: GoodnightTuckRow[]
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

function parseStreakSummary(data: unknown): ServerStreakSummary | null {
  if (!data || typeof data !== 'object') return null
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
}

async function loadStreakSummary(): Promise<ServerStreakSummary | null> {
  try {
    const { data, error } = await supabase.rpc('show_up_streak_summary')
    if (error) return null
    return parseStreakSummary(data)
  } catch {
    return null
  }
}

async function loadSundayRecap(day: string): Promise<WeeklyRecap | null> {
  if (!reviewWeek(day).isSunday) return null
  const weekStart = weekStartFor(day)
  // Pad by 1 day for timezone offset when querying timestamptz star_ledger rows.
  const starSince = new Date(Date.parse(`${weekStart}T00:00:00Z`) - 86_400_000).toISOString()
  const [weekSelfies, weekStars, weekFeelings] = await Promise.all([
    rows<Pick<SelfieRow, 'author_id' | 'day' | 'status' | 'reaction'>>(
      supabase
        .from('selfies')
        .select('author_id, day, status, reaction')
        .gte('day', weekStart)
        .lte('day', day),
    ),
    rows<{ amount: number }>(supabase.from('star_ledger').select('amount').gte('created_at', starSince)),
    rows<{ id: string }>(
      supabase.from('feelings').select('id').neq('type', 'care-package').gte('created_at', starSince),
    ),
  ])
  return buildWeeklyRecap(weekSelfies, weekStars, weekFeelings.length)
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

interface AssembleInput {
  meId: string
  myRole?: 'a' | 'b' | null
  day: string
  now: Date
  moods: CornerMood[]
  todaySelfies: SelfieRow[]
  todayQuestionId: string | null
  answers: { author_id: string }[]
  rawPet: CornerPet | null | undefined
  totalStars: number
  roomUnlocks: RoomUnlock[]
  roomUnlocksError: boolean
  streakSummary: ServerStreakSummary | null
  weeklyRecap: WeeklyRecap | null
  surprise: { content: Record<string, unknown> } | null
  unseenFeelings: { id: string; type: string }[]
  recentFeelings: RecentFeeling[]
  totalFeelingsCount?: number
  usedLegacyFallback?: boolean
  letters: { id: string; from_id: string; deliver_at: string; open_together?: boolean }[]
  promises: { id: string; from_id: string; title: string; created_at: string; expires_at: string | null }[]
  voiceNotes: {
    id: string
    from_id: string
    duration_s: number
    caption: string | null
    created_at: string
    listened_at?: string | null
    play_count?: number
  }[]
  capsules: {
    id: string
    author_id: string
    title?: string | null
    to?: string | null
    unlock_at: string
    opened_at: string | null
    opened_a_at?: string | null
    opened_b_at?: string | null
  }[]
  onThisDayCount?: number
  quizWaiting?: number
  thisOrThatWaiting?: number
  activeGoals?: number
  bucketDreaming?: number
  revealedWishlistForMe?: number
  wishlistFulfillPending?: number
  badgesCount?: number
  unlockablesCount?: number
  dailySurpriseOpenedByMe?: boolean
  latestPartnerNoteAt?: string | null
  goodnightTucks?: GoodnightTuckRow[]
  recentNotes: number
  events: FeedEvent[]
  upcomingLetters: CornerData['upcomingLetters']
  upcomingCapsules: CornerData['upcomingCapsules']
}

function assembleCornerData(input: AssembleInput): CornerData {
  const carePackagesUnseen = input.unseenFeelings.filter((f) => f.type === 'care-package').length
  const feelingsUnseen = input.unseenFeelings.length - carePackagesUnseen
  const nowMs = input.now.getTime()
  const activePromisesForMe = input.promises.filter((p) => !p.expires_at || Date.parse(p.expires_at) > nowMs)
  const latestUnseenFeeling = input.recentFeelings.find((f) => f.type !== 'care-package' && !f.seen_at) ?? null
  const normalizedPet: CornerPet | null = input.rawPet
    ? {
        ...input.rawPet,
        id: input.rawPet.id ?? '',
        last_pet_at: input.rawPet.last_pet_at ?? null,
        last_played_at: input.rawPet.last_played_at ?? null,
        accessories: Array.isArray(input.rawPet.accessories)
          ? input.rawPet.accessories.filter((a): a is string => typeof a === 'string')
          : [],
      }
    : null
  const unlockedItems = input.roomUnlocks.map((u) => u.item_key).filter((k): k is string => typeof k === 'string')
  const selfies = input.todaySelfies.map((s) => ({ author_id: s.author_id, status: s.status }))
  // C5: include own 'self' ("For future me") and 'both' capsules alongside ones addressed to me.
  const unlockedCapsulesWaiting = input.capsules
    .filter((c) => {
      const to = (c.to ?? (c.author_id === input.meId ? 'self' : 'both')) as CapsuleRecipient
      const row = {
        author_id: c.author_id,
        to,
        opened_at: c.opened_at,
        opened_a_at: c.opened_a_at ?? null,
        opened_b_at: c.opened_b_at ?? null,
      }
      return canUnsealCapsule(row, input.meId, input.myRole) && !isCapsuleOpenedBy(row, input.myRole)
    })
    .map((c) => ({
      id: c.id,
      author_id: c.author_id,
      title: c.title ?? null,
      to: c.to ?? null,
      unlock_at: c.unlock_at,
    }))

  return {
    day: input.day,
    moods: input.moods,
    selfies,
    todaySelfies: input.todaySelfies,
    hasQuestionToday: Boolean(input.todayQuestionId),
    todayQuestionId: input.todayQuestionId,
    answers: input.answers,
    pet: normalizedPet,
    totalStars: input.totalStars,
    unlockedItems,
    roomUnlocks: input.roomUnlocks,
    roomUnlocksError: input.roomUnlocksError,
    streakSummary: input.streakSummary,
    weeklyRecap: input.weeklyRecap,
    surprise: input.surprise,
    carePackagesUnseen,
    feelingsUnseen,
    recentFeelings: input.recentFeelings,
    lettersWaiting: input.letters.length,
    deliveredLettersWaiting: input.letters,
    unredeemedPromisesForMe: activePromisesForMe.length,
    activePromisesForMe,
    recentVoiceNotes: input.voiceNotes,
    latestUnseenFeeling,
    totalFeelingsCount: input.totalFeelingsCount ?? input.recentFeelings.filter((f) => f.type !== 'care-package').length,
    usedLegacyFallback: input.usedLegacyFallback ?? false,
    capsulesWaiting: unlockedCapsulesWaiting.length,
    unlockedCapsulesWaiting,
    onThisDayCount: input.onThisDayCount ?? 0,
    quizWaiting: input.quizWaiting ?? 0,
    thisOrThatWaiting: input.thisOrThatWaiting ?? 0,
    activeGoals: input.activeGoals ?? 0,
    bucketDreaming: input.bucketDreaming ?? 0,
    revealedWishlistForMe: input.revealedWishlistForMe ?? 0,
    wishlistFulfillPending: input.wishlistFulfillPending ?? 0,
    badgesCount: input.badgesCount ?? 0,
    unlockablesCount: input.unlockablesCount ?? input.roomUnlocks.length,
    dailySurpriseOpenedByMe: input.dailySurpriseOpenedByMe ?? isSurpriseOpenedBy(input.surprise, input.meId),
    latestPartnerNoteAt: input.latestPartnerNoteAt ?? null,
    goodnightTucks: input.goodnightTucks ?? [],
    recentNotes: input.recentNotes,
    events: input.events,
    upcomingLetters: input.upcomingLetters,
    upcomingCapsules: input.upcomingCapsules,
  }
}

function isMissingRpcError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: string | null; message?: string | null }
  if (err.code === 'PGRST202' || err.code === '42883') return true
  if (typeof err.message === 'string' && /could not find the function|does not exist/i.test(err.message)) return true
  return false
}

function asArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : []
}

async function loadOnThisDayCountLegacy(day: string, timeZone: string): Promise<number> {
  try {
    const rpcRes = await supabase.rpc('on_this_day_count', { p_day: day, p_tz: timeZone })
    if (!rpcRes.error && typeof rpcRes.data === 'number') return Math.max(0, Math.floor(rpcRes.data))
  } catch {
    // Fall back to direct table reads if 0022 is not applied yet.
  }
  const [pastNotes, pastTimeline] = await Promise.all([
    rows<{ created_at?: string | null }>(supabase.from('notes').select('created_at').eq('is_draft', false).is('deleted_at', null)),
    rows<{ event_date?: string | null }>(supabase.from('timeline_events').select('event_date').is('deleted_at', null)),
  ])

  let count = 0
  for (const n of pastNotes) {
    if (typeof n.created_at === 'string') {
      const ms = Date.parse(n.created_at)
      if (Number.isFinite(ms) && matchOnThisDay(day, todayIn(timeZone, new Date(ms)))) count += 1
    }
  }
  for (const te of pastTimeline) {
    if (typeof te.event_date === 'string' && matchOnThisDay(day, te.event_date)) count += 1
  }
  return count
}

async function loadCornerDataLegacy(
  meId: string,
  timeZone: string,
  day: string,
  now: Date,
  nowIso: string,
  since: string,
  cachedQuestion?: CachedQuestion | null,
  myRole?: 'a' | 'b' | null,
): Promise<CornerData> {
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
    onThisDayCount,
    goals,
    bucketPlaces,
    wishlistItems,
    badgesEarned,
    moduleSeenRows,
    latestNoteRows,
    goodnightTucks,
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
    rows<{ id: string; from_id: string; deliver_at: string; open_together?: boolean }>(
      supabase
        .from('letters')
        .select('id, from_id, deliver_at, open_together')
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
    rows<{
      id: string
      from_id: string
      duration_s: number
      caption: string | null
      created_at: string
      listened_at?: string | null
      play_count?: number
    }>(
      supabase
        .from('voice_notes')
        .select('id, from_id, duration_s, caption, created_at, listened_at, play_count')
        .eq('to_id', meId)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(5),
    ),
    rows<{
      id: string
      author_id: string
      title?: string | null
      to?: string | null
      unlock_at: string
      opened_at: string | null
      opened_a_at?: string | null
      opened_b_at?: string | null
    }>(
      supabase
        .from('capsules')
        .select('id, author_id, title, to, unlock_at, opened_at, opened_a_at, opened_b_at')
        .lte('unlock_at', nowIso),
    ),
    rows<{ id: string; created_at?: string }>(supabase.from('notes').select('id, created_at').neq('author_id', meId).eq('is_draft', false).is('deleted_at', null).gte('created_at', since)),
    rows<FeedEvent>(supabase.from('events_feed').select('id, type, actor_id, payload, created_at').neq('type', 'capsule_sealed').order('created_at', { ascending: false }).limit(8)),
    rows<CornerData['upcomingLetters'][number]>(supabase.rpc('upcoming_letters')),
    rows<CornerData['upcomingCapsules'][number]>(supabase.rpc('upcoming_capsules')),
    loadOnThisDayCountLegacy(day, timeZone),
    rows<{ id: string; completed_at?: string | null }>(supabase.from('goals').select('id, completed_at')),
    rows<{ id: string; status: string }>(supabase.from('bucket_places').select('id, status')),
    rows<{ id: string; owner_id: string; revealed: boolean; got_it: boolean; fulfill_requested_by?: string | null; revealed_at?: string | null; created_at?: string | null }>(
      supabase.from('wishlist_items').select('id, owner_id, revealed, got_it, fulfill_requested_by, revealed_at, created_at'),
    ),
    rows<{ id: string }>(supabase.from('badges_earned').select('id')),
    rows<{ module_key: string; seen_at: string }>(
      supabase.from('module_seen').select('module_key, seen_at').eq('user_id', meId),
    ),
    rows<{ created_at: string }>(
      supabase
        .from('notes')
        .select('created_at')
        .neq('author_id', meId)
        .eq('is_draft', false)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(1),
    ),
    rows<GoodnightTuckRow>(
      supabase
        .from('goodnight_tucks')
        .select('id, night_day, from_id, to_id, created_at')
        .order('created_at', { ascending: false })
        .limit(10),
    ),
  ])

  const seenMap = new Map(moduleSeenRows.map((r) => [r.module_key, Date.parse(r.seen_at)]))
  const notesSeenMs = seenMap.get('daily_notes')
  const promisesSeenMs = seenMap.get('promises')
  const wishlistSeenMs = seenMap.get('wishlist')
  const filteredPromises = Number.isFinite(promisesSeenMs)
    ? promises.filter((p) => Date.parse(p.created_at) > promisesSeenMs!)
    : promises
  const filteredNotes = Number.isFinite(notesSeenMs)
    ? notes.filter((n) => !n.created_at || Date.parse(n.created_at) > notesSeenMs!)
    : notes

  return assembleCornerData({
    meId,
    myRole,
    day,
    now,
    moods,
    todaySelfies,
    todayQuestionId: questionInfo.questionId,
    answers: questionInfo.answers,
    rawPet: pet[0],
    totalStars,
    roomUnlocks: unlocksResult.data,
    roomUnlocksError: unlocksResult.failed,
    streakSummary,
    weeklyRecap,
    surprise: surprise[0] ?? null,
    unseenFeelings,
    recentFeelings,
    usedLegacyFallback: true,
    letters,
    promises: filteredPromises,
    voiceNotes,
    capsules,
    onThisDayCount,
    quizWaiting: 0,
    thisOrThatWaiting: 0,
    activeGoals: goals.filter((g) => !g.completed_at).length,
    bucketDreaming: bucketPlaces.filter((b) => b.status === 'dreaming').length,
    revealedWishlistForMe: wishlistItems.filter((w) => {
      if (w.owner_id === meId || !w.revealed || w.got_it) return false
      if (!Number.isFinite(wishlistSeenMs)) return true
      const ts = Date.parse(w.revealed_at ?? w.created_at ?? '')
      return Number.isFinite(ts) ? ts > wishlistSeenMs! : true
    }).length,
    wishlistFulfillPending: wishlistItems.filter(
      (w) => w.owner_id === meId && w.revealed && !w.got_it && Boolean(w.fulfill_requested_by),
    ).length,
    badgesCount: badgesEarned.length,
    unlockablesCount: unlocksResult.data.length,
    dailySurpriseOpenedByMe: isSurpriseOpenedBy(surprise[0] ?? null, meId),
    latestPartnerNoteAt: latestNoteRows[0]?.created_at ?? null,
    goodnightTucks,
    recentNotes: filteredNotes.length,
    events,
    upcomingLetters: upLetters,
    upcomingCapsules: upCapsules,
  })
}

export async function loadCornerData(
  meId: string,
  timeZone: string,
  now: Date = new Date(),
  cachedQuestion?: CachedQuestion | null,
  myRole?: 'a' | 'b' | null,
): Promise<CornerData> {
  const day = todayIn(timeZone, now)
  const nowIso = now.toISOString()
  const since = new Date(now.getTime() - 86_400_000).toISOString()
  const cachedQuestionId = cachedQuestion && cachedQuestion.day === day && cachedQuestion.questionId ? cachedQuestion.questionId : null
  const isSunday = reviewWeek(day).isSunday
  const weekStart = isSunday ? weekStartFor(day) : null
  const starSince = weekStart ? new Date(Date.parse(`${weekStart}T00:00:00Z`) - 86_400_000).toISOString() : null

  const { data, error } = await supabase.rpc('get_corner_snapshot', {
    p_day: day,
    p_now: nowIso,
    p_since: since,
    p_question_id: cachedQuestionId,
    p_week_start: weekStart,
    p_star_since: starSince,
  })

  if (error) {
    if (isMissingRpcError(error)) {
      return loadCornerDataLegacy(meId, timeZone, day, now, nowIso, since, cachedQuestion, myRole)
    }
    throw error
  }

  if (data && typeof data === 'object' && !Array.isArray(data) && 'moods' in data) {
    const snap = data as Record<string, unknown>
    const starsNum = Number(snap.totalStars)
    const weekSelfies = asArray<Pick<SelfieRow, 'author_id' | 'day' | 'status' | 'reaction'>>(snap.weekSelfies)
    const weekStars = asArray<{ amount: number }>(snap.weekStars)
    const weekFeelingsCount = typeof snap.weekFeelingsCount === 'number' ? snap.weekFeelingsCount : undefined
    const totalFeelingsCount = typeof snap.totalFeelingsCount === 'number' ? snap.totalFeelingsCount : undefined
    const weeklyRecap = isSunday ? buildWeeklyRecap(weekSelfies, weekStars, weekFeelingsCount) : null
    const rawSurprise = snap.surprise && typeof snap.surprise === 'object' && !Array.isArray(snap.surprise)
      ? (snap.surprise as { content: Record<string, unknown> })
      : null

    return assembleCornerData({
      meId,
      myRole,
      day,
      now,
      moods: asArray<CornerMood>(snap.moods),
      todaySelfies: asArray<SelfieRow>(snap.todaySelfies),
      todayQuestionId: typeof snap.todayQuestionId === 'string' ? snap.todayQuestionId : null,
      answers: asArray<{ author_id: string }>(snap.answers),
      rawPet: snap.pet && typeof snap.pet === 'object' && !Array.isArray(snap.pet) ? (snap.pet as CornerPet) : null,
      totalStars: Number.isFinite(starsNum) ? starsNum : 0,
      roomUnlocks: asArray<RoomUnlock>(snap.roomUnlocks),
      roomUnlocksError: false,
      streakSummary: parseStreakSummary(snap.streakSummary),
      weeklyRecap,
      surprise: rawSurprise,
      unseenFeelings: asArray<{ id: string; type: string }>(snap.unseenFeelings),
      recentFeelings: asArray<RecentFeeling>(snap.recentFeelings),
      totalFeelingsCount,
      usedLegacyFallback: false,
      letters: asArray<{ id: string; from_id: string; deliver_at: string; open_together?: boolean }>(snap.letters),
      promises: asArray<{ id: string; from_id: string; title: string; created_at: string; expires_at: string | null }>(snap.promises),
      voiceNotes: asArray<{
        id: string
        from_id: string
        duration_s: number
        caption: string | null
        created_at: string
        listened_at?: string | null
        play_count?: number
      }>(snap.voiceNotes),
      capsules: asArray<{
        id: string
        author_id: string
        title?: string | null
        to?: string | null
        unlock_at: string
        opened_at: string | null
        opened_a_at?: string | null
        opened_b_at?: string | null
      }>(snap.capsules),
      onThisDayCount:
        typeof snap.onThisDayCount === 'number' && Number.isFinite(snap.onThisDayCount)
          ? Math.max(0, Math.floor(snap.onThisDayCount))
          : 0,
      quizWaiting:
        typeof snap.quizWaiting === 'number' && Number.isFinite(snap.quizWaiting)
          ? Math.max(0, Math.floor(snap.quizWaiting))
          : 0,
      thisOrThatWaiting:
        typeof snap.thisOrThatWaiting === 'number' && Number.isFinite(snap.thisOrThatWaiting)
          ? Math.max(0, Math.floor(snap.thisOrThatWaiting))
          : 0,
      activeGoals:
        typeof snap.activeGoals === 'number' && Number.isFinite(snap.activeGoals)
          ? Math.max(0, Math.floor(snap.activeGoals))
          : 0,
      bucketDreaming:
        typeof snap.bucketDreaming === 'number' && Number.isFinite(snap.bucketDreaming)
          ? Math.max(0, Math.floor(snap.bucketDreaming))
          : 0,
      revealedWishlistForMe:
        typeof snap.revealedWishlistForMe === 'number' && Number.isFinite(snap.revealedWishlistForMe)
          ? Math.max(0, Math.floor(snap.revealedWishlistForMe))
          : 0,
      wishlistFulfillPending:
        typeof snap.wishlistFulfillPending === 'number' && Number.isFinite(snap.wishlistFulfillPending)
          ? Math.max(0, Math.floor(snap.wishlistFulfillPending))
          : 0,
      badgesCount:
        typeof snap.badgesCount === 'number' && Number.isFinite(snap.badgesCount)
          ? Math.max(0, Math.floor(snap.badgesCount))
          : 0,
      unlockablesCount:
        typeof snap.unlockablesCount === 'number' && Number.isFinite(snap.unlockablesCount)
          ? Math.max(0, Math.floor(snap.unlockablesCount))
          : asArray<RoomUnlock>(snap.roomUnlocks).length,
      dailySurpriseOpenedByMe:
        typeof snap.dailySurpriseOpenedByMe === 'boolean'
          ? snap.dailySurpriseOpenedByMe
          : isSurpriseOpenedBy(rawSurprise, meId),
      latestPartnerNoteAt: typeof snap.latestPartnerNoteAt === 'string' ? snap.latestPartnerNoteAt : null,
      goodnightTucks: asArray<GoodnightTuckRow>(snap.goodnightTucks),
      recentNotes: Number(snap.recentNotes) || 0,
      events: asArray<FeedEvent>(snap.events),
      upcomingLetters: asArray<CornerData['upcomingLetters'][number]>(snap.upcomingLetters),
      upcomingCapsules: asArray<CornerData['upcomingCapsules'][number]>(snap.upcomingCapsules),
    })
  }

  return loadCornerDataLegacy(meId, timeZone, day, now, nowIso, since, cachedQuestion, myRole)
}

export type SeenModuleKey = 'daily_notes' | 'promises' | 'wishlist'

/** Marks a badge-tracked module as seen right now so unread badges clear (S18). Best-effort and safe if 0034 isn't applied yet. */
export async function markModuleSeen(userId: string, moduleKey: SeenModuleKey): Promise<void> {
  if (!userId) return
  try {
    await supabase
      .from('module_seen')
      .upsert(
        { user_id: userId, module_key: moduleKey, seen_at: new Date().toISOString() },
        { onConflict: 'user_id,module_key' },
      )
  } catch {
    // Safe before 0034 is applied or when offline.
  }
}
