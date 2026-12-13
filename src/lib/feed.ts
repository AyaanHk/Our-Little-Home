import type { CornerData } from './cornerData'
import { PATHS } from './paths'
import { whenPhrase } from './time'

export interface FeedItem {
  key: string
  emoji: string
  text: string
  to?: string
}

const FEELINGS: Record<string, { emoji: string; label: string }> = {
  hug: { emoji: '🤗', label: 'a hug' },
  'thinking-of-you': { emoji: '💭', label: 'a "thinking of you"' },
  'good-luck': { emoji: '🍀', label: 'good luck' },
  'proud-of-you': { emoji: '🌟', label: 'a "proud of you"' },
}

/** "Right now": recent happenings plus what is arriving soon. Unknown event types are quietly skipped. */
export function buildFeed(d: CornerData | null, names: Record<string, string>, meId: string, timeZone: string, now: Date = new Date()): FeedItem[] {
  if (!d) return []
  const items: FeedItem[] = []

  for (const e of d.events) {
    if (e.type !== 'feeling' || !e.actor_id) continue
    const kind = FEELINGS[String(e.payload?.type)]
    if (!kind) continue
    const who = e.actor_id === meId ? 'You' : (names[e.actor_id] ?? 'Someone')
    items.push({ key: `event-${e.id}`, emoji: kind.emoji, text: e.actor_id === meId ? `${who} sent ${kind.label}` : `${who} sent you ${kind.label}` })
  }

  for (const f of d.recentFeelings) {
    const who = names[f.from_id] ?? 'Someone'
    if (f.type === 'care-package') {
      const item = f.item?.trim()
      items.push({
        key: `feeling-${f.id}`,
        emoji: '🎁',
        text: item ? `${who} sent you a care package: ${item}` : `${who} sent you a care package`,
        to: PATHS.comfort,
      })
      continue
    }
    const kind = FEELINGS[f.type]
    if (!kind) continue
    items.push({ key: `feeling-${f.id}`, emoji: kind.emoji, text: `${who} sent you ${kind.label}` })
  }

  for (const l of d.upcomingLetters) {
    items.push({ key: `letter-${l.id}`, emoji: '✉️', text: `A letter arrives ${whenPhrase(l.deliver_at, timeZone, now)}` })
  }
  for (const c of d.upcomingCapsules) {
    items.push({ key: `capsule-${c.id}`, emoji: '🔮', text: `New capsule unlocks ${whenPhrase(c.unlock_at, timeZone, now)}` })
  }
  return items.slice(0, 6)
}
