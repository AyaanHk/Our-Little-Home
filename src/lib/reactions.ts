// Shared reactions & private Favorites shelf helper (N-04, N-08, C-10).
import { supabase } from './supabase'

export type ReactionTargetTable =
  | 'notes'
  | 'gratitude_items'
  | 'question_answers'
  | 'voice_notes'
  | 'timeline_events'
  | 'corkboard_items'
  | 'letters'
  | 'capsules'
  | 'playlist_items'
  | 'quiz_answers'

export type ReactionKind = 'heart' | 'kiss' | 'hug' | 'laugh' | 'tears' | 'fire'

export interface ReactionRow {
  id: string
  created_at: string
  updated_at: string
  user_id: string
  target_table: ReactionTargetTable
  target_id: string
  kind: ReactionKind | null
  reply: string | null
  keep: boolean
}

export const REACTION_OPTIONS: ReadonlyArray<{ kind: ReactionKind; emoji: string; label: string }> = [
  { kind: 'heart', emoji: '❤️', label: 'Heart' },
  { kind: 'kiss', emoji: '😘', label: 'Kiss' },
  { kind: 'hug', emoji: '🫂', label: 'Hug' },
  { kind: 'laugh', emoji: '😂', label: 'Laugh' },
  { kind: 'tears', emoji: '🥹', label: 'Tears' },
  { kind: 'fire', emoji: '🔥', label: 'Fire' },
]

export function reactionEmoji(kind: ReactionKind | null | undefined): string {
  return REACTION_OPTIONS.find((r) => r.kind === kind)?.emoji ?? '🤍'
}

export async function fetchReactionsForTargets(
  targetTable: ReactionTargetTable,
  targetIds: readonly string[],
): Promise<Map<string, ReactionRow[]>> {
  const map = new Map<string, ReactionRow[]>()
  if (targetIds.length === 0) return map
  try {
    const query = supabase
      .from('reactions')
      .select('id, created_at, updated_at, user_id, target_table, target_id, kind, reply, keep')
    if (typeof query?.eq !== 'function') return map
    const filtered = query.eq('target_table', targetTable)
    if (typeof filtered?.in !== 'function') return map
    const { data, error } = await filtered.in('target_id', [...targetIds])
    if (error || !Array.isArray(data)) return map
    for (const row of data as ReactionRow[]) {
      const list = map.get(row.target_id) ?? []
      list.push(row)
      map.set(row.target_id, list)
    }
  } catch {
    return map
  }
  return map
}

export async function upsertReaction(params: {
  targetTable: ReactionTargetTable
  targetId: string
  kind?: ReactionKind | '' | null
  reply?: string | null
  keep?: boolean | null
}): Promise<{ row: ReactionRow | null; error: string | null }> {
  const { data, error } = await supabase.rpc('upsert_reaction', {
    p_target_table: params.targetTable,
    p_target_id: params.targetId,
    p_kind: params.kind === undefined ? null : params.kind,
    p_reply: params.reply === undefined ? null : params.reply,
    p_keep: params.keep === undefined ? null : params.keep,
  })
  if (error) return { row: null, error: error.message }
  const row = data && typeof data === 'object' && 'id' in (data as Record<string, unknown>) ? (data as ReactionRow) : null
  return { row, error: null }
}

const QUIZ_MIGRATED_PREFIX = 'olc-quiz-reactions-migrated|'
const LEGACY_QUIZ_PREFIX = 'olc-quiz-reactions|'

function legacyEmojiToKind(raw: string): ReactionKind | null {
  if (raw === '❤️' || raw === '💗' || raw === '💖' || raw === 'heart') return 'heart'
  if (raw === '😘' || raw === '💋' || raw === 'kiss') return 'kiss'
  if (raw === '🫂' || raw === 'hug') return 'hug'
  if (raw === '😂' || raw === '😆' || raw === 'laugh') return 'laugh'
  if (raw === '🥹' || raw === '😢' || raw === '😭' || raw === 'tears') return 'tears'
  if (raw === '🔥' || raw === 'fire') return 'fire'
  return null
}

/**
 * One-time best-effort migration of old browser-local quiz reactions (C-10)
 * into the shared `public.reactions` table (N-04).
 */
export async function migrateLegacyQuizReactions(meId: string): Promise<void> {
  if (typeof localStorage === 'undefined' || !meId) return
  const doneKey = `${QUIZ_MIGRATED_PREFIX}${meId}`
  if (localStorage.getItem(doneKey) === '1') return

  const legacyKeys: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i)
    if (k && k.startsWith(LEGACY_QUIZ_PREFIX)) legacyKeys.push(k)
  }

  for (const key of legacyKeys) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>
      for (const [targetId, emoji] of Object.entries(parsed)) {
        const kind = legacyEmojiToKind(emoji)
        if (kind && /^[0-9a-f-]{36}$/i.test(targetId)) {
          await upsertReaction({ targetTable: 'quiz_answers', targetId, kind })
        }
      }
    } catch {
      // Ignore malformed legacy entries.
    }
  }
  localStorage.setItem(doneKey, '1')
}

export interface FavoriteShelfItem {
  reaction: ReactionRow
  title: string
  body: string
  emoji: string
  createdAt: string
  to: string
}

export const FAVORITE_TARGET_LABELS: Record<ReactionTargetTable, { label: string; emoji: string }> = {
  notes: { label: 'Sweet notes', emoji: '📝' },
  gratitude_items: { label: 'Gratitude jar', emoji: '🫙' },
  question_answers: { label: 'Our Q&A', emoji: '💬' },
  voice_notes: { label: 'Voice notes', emoji: '🎙️' },
  timeline_events: { label: 'Timeline', emoji: '✨' },
  corkboard_items: { label: 'Corkboard', emoji: '📌' },
  letters: { label: 'Love letters', emoji: '💌' },
  capsules: { label: 'Time capsules', emoji: '🕰️' },
  playlist_items: { label: 'Our playlist', emoji: '🎵' },
  quiz_answers: { label: 'Know-me quiz', emoji: '🎯' },
}
