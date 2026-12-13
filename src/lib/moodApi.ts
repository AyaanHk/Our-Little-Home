import { supabase } from './supabase'

export const SAVE_PROBLEM = "We couldn't save that just now. Please try again."

export interface MoodPatch {
  orb_color?: string | null
  orb_shape?: string | null
  note?: string | null
  weather?: string | null
  battery?: number | null
  battery_note?: string | null
}

/** Merges only the supplied fields into today's mood row, leaving the other parts untouched. */
export async function saveMood(meId: string, day: string, patch: MoodPatch): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('moods')
      .upsert({ author_id: meId, day, ...patch }, { onConflict: 'author_id,day' })
    return !error
  } catch {
    return false
  }
}
