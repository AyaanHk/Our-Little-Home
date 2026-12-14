import type { CornerData } from './cornerData'
import { todayIn } from './time'
import { PATHS } from './paths'

/** Who has done this today. `null` = we can't see yet (the other person's selfie and answer appear after you post yours). */
export interface ChipPeople {
  me: boolean
  other: boolean | null
}

export interface Chip {
  id: 'mood' | 'selfie' | 'question' | 'feed' | 'surprise'
  label: string
  emoji: string
  to: string
  /** Chips about one person each (mood, selfie, question). Shared ones (feed, surprise) have no people. */
  people: ChipPeople | null
  done: boolean
}

export function buildChips(d: CornerData | null, meId: string, otherId: string | null, timeZone: string, now: Date = new Date()): Chip[] {
  const has = (list: { author_id: string }[], id: string | null) => (id ? list.some((r) => r.author_id === id) : false)
  // Mood rows are shared by orb, weather and battery; only an orb colour counts as sharing a mood orb.
  const orbMoods = (d?.moods ?? []).filter((m) => Boolean(m.orb_color))
  const myMood = has(orbMoods, meId)
  const mySelfie = has(d?.selfies ?? [], meId)
  const myAnswer = has(d?.answers ?? [], meId)
  const petFedToday = Boolean(d?.pet?.last_fed_at && todayIn(timeZone, new Date(d.pet.last_fed_at)) === todayIn(timeZone, now))
  const opened = d?.surprise?.content?.opened_by
  const surpriseOpened = Array.isArray(opened) && opened.includes(meId)

  return [
    { id: 'mood', label: 'Mood', emoji: '☁️', to: PATHS.mood, people: { me: myMood, other: has(orbMoods, otherId) }, done: myMood },
    // The other person's selfie and answer only become visible once you have posted yours.
    { id: 'selfie', label: 'Selfie', emoji: '📸', to: PATHS.selfie, people: { me: mySelfie, other: mySelfie ? has(d?.selfies ?? [], otherId) : null }, done: mySelfie },
    { id: 'question', label: 'Question', emoji: '💭', to: PATHS.question, people: { me: myAnswer, other: myAnswer ? has(d?.answers ?? [], otherId) : null }, done: myAnswer },
    { id: 'feed', label: `Feed ${d?.pet?.name ?? 'the puppy'}`, emoji: '🍓', to: PATHS.feedPet, people: null, done: petFedToday },
    { id: 'surprise', label: 'Surprise box', emoji: '🎁', to: PATHS.surprise, people: null, done: surpriseOpened },
  ]
}

export function allDone(chips: Chip[]): boolean {
  return chips.every((c) => c.done)
}

/** How the puppy behaves: asleep late at night (or when sleepy), cheering when today's list is all done, otherwise wandering. */
export function pupStateFor(
  timeZone: string,
  everythingDone: boolean,
  now: Date = new Date(),
  petSleepy = false,
): 'sleep' | 'cheer' | 'walk' {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(now)) % 24
  if (hour >= 22 || hour < 6 || petSleepy) return 'sleep'
  return everythingDone ? 'cheer' : 'walk'
}
