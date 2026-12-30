import type { CornerData } from './cornerData'
import { PATHS } from './paths'
import { flowerOptionFor } from './reachOut'
import { badgeFor, unlockableMetaFor } from './surprises'
import { todayIn, whenPhrase } from './time'
import { DEFAULT_PET_NAME } from './usePetName'
import { roomItemFor } from './world'

export interface FeedItem {
  key: string
  emoji: string
  text: string
  to?: string
}

/**
 * Known feeling types for the "Right now" feed.
 *
 * Phase 5 (Reach Out) prep: extend this map AND the `feelings_type_valid` CHECK constraint on
 * `public.feelings` (0004_phase3_hardening.sql) together in lockstep when adding `'miss-you'`,
 * `'kiss'`, and `'call-me'` so new feeling types are never silently skipped.
 */
const FEELINGS: Record<string, { emoji: string; label: string }> = {
  hug: { emoji: '🤗', label: 'a hug' },
  'miss-you': { emoji: '🥺', label: 'a "miss you"' },
  'proud-of-you': { emoji: '🌟', label: 'a "proud of you"' },
  'thinking-of-you': { emoji: '💭', label: 'a "thinking of you"' },
  'good-luck': { emoji: '🍀', label: 'good luck' },
  kiss: { emoji: '😘', label: 'a kiss' },
  'call-me': { emoji: '📞', label: 'a "call me"' },
  flower: { emoji: '💐', label: 'a flower' },
  forehead_kiss: { emoji: '😚', label: 'a forehead kiss' },
  cuddle: { emoji: '🧸', label: 'a cuddle' },
  i_love_you: { emoji: '❤️', label: 'an "I love you"' },
  good_morning: { emoji: '☀️', label: 'a good morning' },
  goodnight_kiss: { emoji: '🌙', label: 'a goodnight kiss' },
  so_cute: { emoji: '🥰', label: "a \"you're so cute\"" },
  come_here: { emoji: '🫶', label: 'a "come here"' },
  im_sorry: { emoji: '🤍', label: 'a gentle sorry' },
  holding_you: { emoji: '🫂', label: 'a warm hold' },
  save_dance: { emoji: '💃', label: 'a dance invite' },
  custom: { emoji: '💌', label: 'something sweet' },
}

const DEDUPE_WINDOW_MS = 60_000

/** "Today": happenings from the current local calendar day (12:00 AM–11:59 PM) plus items arriving today. */
export function buildFeed(d: CornerData | null, names: Record<string, string>, meId: string, timeZone: string, now: Date = new Date()): FeedItem[] {
  if (!d) return []
  const items: FeedItem[] = []
  const tz = timeZone || 'UTC'
  const todayStr = todayIn(tz, now)
  const isTodayIso = (iso: string | null | undefined): boolean => {
    if (!iso) return false
    const ms = Date.parse(iso)
    if (!Number.isFinite(ms)) return false
    return todayIn(tz, new Date(ms)) === todayStr
  }

  // Track received feelings from today so overlapping `events_feed` rows for the same sender + type
  // within a 60-second window are not shown twice.
  const todaysFeelings = d.recentFeelings.filter((f) => isTodayIso(f.created_at))
  const recentFeelingStamps = todaysFeelings.map((f) => ({
    fromId: f.from_id,
    type: f.type,
    ms: Date.parse(f.created_at),
  }))

  const petName = d.pet?.name?.trim() || DEFAULT_PET_NAME

  for (const e of d.events) {
    if (!isTodayIso(e.created_at)) continue
    if (e.type === 'feeling') {
      if (!e.actor_id) continue
      const feelingType = String(e.payload?.type ?? '')
      const kind = FEELINGS[feelingType]
      if (!kind) continue
      const eventMs = Date.parse(e.created_at)
      const overlapsRecent = recentFeelingStamps.some(
        (rf) =>
          rf.fromId === e.actor_id &&
          rf.type === feelingType &&
          Number.isFinite(eventMs) &&
          Number.isFinite(rf.ms) &&
          Math.abs(eventMs - rf.ms) <= DEDUPE_WINDOW_MS,
      )
      if (overlapsRecent) continue
      const who = e.actor_id === meId ? 'You' : (names[e.actor_id] ?? 'Someone')
      const flower = feelingType === 'flower' ? flowerOptionFor(typeof e.payload?.item === 'string' ? e.payload.item : null) : null
      const emoji = flower?.emoji ?? kind.emoji
      const label = flower?.articleLabel ?? kind.label
      items.push({ key: `event-${e.id}`, emoji, text: e.actor_id === meId ? `${who} sent ${label}` : `${who} sent you ${label}` })
      continue
    }

    if (e.type === 'selfie_confirmed') {
      const authorId = typeof e.payload?.author_id === 'string' ? e.payload.author_id : null
      let text: string
      if (e.actor_id === meId) {
        const otherName = authorId && names[authorId] ? names[authorId] : null
        text = otherName ? `You confirmed ${otherName}'s selfie` : 'You confirmed a selfie'
      } else {
        const who = (e.actor_id && names[e.actor_id]) || 'Someone'
        text = `${who} confirmed your selfie`
      }
      items.push({ key: `event-${e.id}`, emoji: '📸', text, to: PATHS.selfie })
      continue
    }

    if (e.type === 'selfie_retry') {
      const who = e.actor_id === meId ? 'You' : ((e.actor_id && names[e.actor_id]) || 'Someone')
      items.push({ key: `event-${e.id}`, emoji: '↻', text: `${who} asked for a fresh selfie`, to: PATHS.selfie })
      continue
    }

    if (e.type === 'pet_fed') {
      const source = typeof e.payload?.source === 'string' ? e.payload.source : ''
      const text = source === 'snack' && e.actor_id === meId ? `You fed ${petName}` : `${petName} got a meal!`
      items.push({ key: `event-${e.id}`, emoji: '🍓', text, to: PATHS.feedPet })
      continue
    }

    if (e.type === 'room_unlock') {
      const itemKey = typeof e.payload?.item_key === 'string' ? e.payload.item_key : ''
      if (!itemKey) continue
      const roomItem = roomItemFor(itemKey)
      if (roomItem) {
        items.push({
          key: `event-${e.id}`,
          emoji: '✨',
          text: `Unlocked ${roomItem.label} for the room!`,
          to: '/our-little-world/the-room',
        })
        continue
      }
      const meta = unlockableMetaFor(itemKey)
      const label = meta?.label ?? itemKey.replace(/_/g, ' ')
      items.push({
        key: `event-${e.id}`,
        emoji: meta?.emoji ?? '✨',
        text: meta?.kind === 'love_note' ? `Unlocked love note: ${label}!` : `Unlocked ${label}!`,
        to: PATHS.unlockables,
      })
      continue
    }

    if (e.type === 'surprise_opened') {
      const who = e.actor_id === meId ? 'You' : ((e.actor_id && names[e.actor_id]) || 'Someone')
      items.push({
        key: `event-${e.id}`,
        emoji: '🎁',
        text: `${who} opened today's Daily Surprise Box`,
        to: PATHS.surprise,
      })
      continue
    }

    if (e.type === 'badge_earned') {
      const badgeKey = typeof e.payload?.badge_key === 'string' ? e.payload.badge_key : ''
      const badge = badgeFor(badgeKey)
      items.push({
        key: `event-${e.id}`,
        emoji: badge?.emoji ?? '🏅',
        text: badge ? `Earned badge: ${badge.title}!` : 'Earned a new badge together!',
        to: PATHS.badges,
      })
      continue
    }

    if (e.type === 'password_reset') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const text = e.actor_id === meId ? 'You helped set a temporary password' : `${who} set a temporary password for you`
      items.push({
        key: `event-${e.id}`,
        emoji: '🔑',
        text,
        to: '/settings/security',
      })
      continue
    }

    if (e.type === 'promise_given') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text =
        e.actor_id === meId
          ? title
            ? `You made a little promise: ${title}`
            : 'You made a little promise'
          : title
            ? `${who} made you a little promise: ${title}`
            : `${who} made you a little promise`
      items.push({ key: `event-${e.id}`, emoji: '🎟️', text, to: PATHS.promises })
      continue
    }

    if (e.type === 'promise_redeemed') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text =
        e.actor_id === meId
          ? title
            ? `You redeemed a promise: ${title}`
            : 'You redeemed a promise'
          : title
            ? `${who} redeemed your promise: ${title}`
            : `${who} redeemed your promise`
      items.push({ key: `event-${e.id}`, emoji: '✨', text, to: PATHS.promises })
      continue
    }

    if (e.type === 'voice_note') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const text = e.actor_id === meId ? 'You left a voice note' : `${who} left you a voice note`
      items.push({ key: `event-${e.id}`, emoji: '🎙️', text, to: PATHS.voiceNotes })
      continue
    }

    if (e.type === 'capsule_unlocked') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text =
        e.actor_id === meId
          ? title
            ? `You opened a time capsule: ${title}`
            : 'You opened a time capsule'
          : title
            ? `${who} opened a time capsule: ${title}`
            : `${who} opened a time capsule`
      items.push({ key: `event-${e.id}`, emoji: '🔮', text, to: PATHS.capsules })
      continue
    }

    if (e.type === 'timeline_event') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const emoji = typeof e.payload?.emoji === 'string' && e.payload.emoji.trim() ? e.payload.emoji.trim() : '✨'
      const text =
        e.actor_id === meId
          ? title
            ? `You added a milestone: ${title}`
            : 'You added a timeline milestone'
          : title
            ? `${who} added a milestone: ${title}`
            : `${who} added a timeline milestone`
      items.push({ key: `event-${e.id}`, emoji, text, to: PATHS.timeline })
      continue
    }

    if (e.type === 'corkboard_pin') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const text = e.actor_id === meId ? 'You pinned a photo to the corkboard' : `${who} pinned a photo to the corkboard`
      items.push({ key: `event-${e.id}`, emoji: '📌', text, to: PATHS.corkboard })
      continue
    }

    if (e.type === 'quiz_answered') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const text = e.actor_id === meId ? 'You answered a Know-Me Quiz question' : `${who} answered a Know-Me Quiz question`
      items.push({ key: `event-${e.id}`, emoji: '🎲', text, to: PATHS.quiz })
      continue
    }

    if (e.type === 'this_or_that_match') {
      const label = typeof e.payload?.label === 'string' ? e.payload.label.trim() : ''
      const text = label ? `This or That match: ${label}!` : 'You both matched on This or That!'
      items.push({ key: `event-${e.id}`, emoji: '💞', text, to: PATHS.thisOrThat })
      continue
    }

    if (e.type === 'goal_completed') {
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text = title ? `Goal bloomed: ${title}` : 'A garden goal bloomed!'
      items.push({ key: `event-${e.id}`, emoji: '🌸', text, to: PATHS.goalsGarden })
      continue
    }

    if (e.type === 'bucket_place') {
      const who = (e.actor_id && names[e.actor_id]) || 'Someone'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text =
        e.actor_id === meId
          ? title
            ? `You pinned a dream place: ${title}`
            : 'You pinned a dream place'
          : title
            ? `${who} pinned a dream place: ${title}`
            : `${who} pinned a dream place`
      items.push({ key: `event-${e.id}`, emoji: '🗺️', text, to: PATHS.bucketList })
      continue
    }

    if (e.type === 'bucket_visited') {
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text = title ? `Stamped as visited: ${title}` : 'Stamped a bucket list place as visited!'
      items.push({ key: `event-${e.id}`, emoji: '📍', text, to: PATHS.bucketList })
      continue
    }

    if (e.type === 'adventure_done') {
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text = title ? `We did this: ${title}` : 'Finished an adventure together!'
      items.push({ key: `event-${e.id}`, emoji: '🎡', text, to: PATHS.adventureWheel })
      continue
    }

    if (e.type === 'playlist_added') {
      const who = (e.actor_id && names[e.actor_id]) || 'Your love'
      const title = typeof e.payload?.title === 'string' ? e.payload.title.trim() : ''
      const text =
        e.actor_id === meId
          ? title
            ? `You added a song for us: ${title}`
            : 'You added a song for us'
          : title
            ? `${who} added a song for us: ${title}`
            : `${who} added a song for us`
      items.push({ key: `event-${e.id}`, emoji: '🎵', text, to: '/our-little-world/our-playlist' })
    }
  }

  for (const f of todaysFeelings) {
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
    const flower = f.type === 'flower' ? flowerOptionFor(f.item) : null
    items.push({
      key: `feeling-${f.id}`,
      emoji: flower?.emoji ?? kind.emoji,
      text: `${who} sent you ${flower?.articleLabel ?? kind.label}`,
    })
  }

  for (const l of d.upcomingLetters) {
    if (!isTodayIso(l.deliver_at)) continue
    items.push({ key: `letter-${l.id}`, emoji: '✉️', text: `A letter arrives ${whenPhrase(l.deliver_at, tz, now)}` })
  }
  for (const c of d.upcomingCapsules) {
    if (!isTodayIso(c.unlock_at)) continue
    items.push({
      key: `capsule-${c.id}`,
      emoji: '🔮',
      text: `New capsule unlocks ${whenPhrase(c.unlock_at, tz, now)}`,
      to: PATHS.capsules,
    })
  }
  return items.slice(0, 6)
}
