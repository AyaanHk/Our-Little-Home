import { supabase } from './supabase'

export interface MoodPatch {
  orb_color?: string | null
  orb_shape?: string | null
  note?: string | null
  weather?: string | null
  battery?: number | null
  battery_note?: string | null
}

/** Merges only the supplied fields into today's mood row and returns the raw error for retry/offline classification. */
export async function saveMoodResult(
  meId: string,
  day: string,
  patch: MoodPatch,
): Promise<{ ok: boolean; error: unknown }> {
  try {
    const { error } = await supabase
      .from('moods')
      .upsert({ author_id: meId, day, ...patch }, { onConflict: 'author_id,day' })
    return { ok: !error, error: error ?? null }
  } catch (err) {
    return { ok: false, error: err }
  }
}

/** Merges only the supplied fields into today's mood row, leaving the other parts untouched. */
export async function saveMood(meId: string, day: string, patch: MoodPatch): Promise<boolean> {
  const res = await saveMoodResult(meId, day, patch)
  return res.ok
}
