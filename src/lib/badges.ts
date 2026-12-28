import type { CornerData } from './cornerData'
import { isSurpriseOpenedBy } from './surprises'

/** Small "new" counters on the town's buildings, keyed by module id. Only modules with something new appear. */
export function buildBadges(d: CornerData | null, meId: string): Record<string, number> {
  if (!d) return {}
  const waitingForMe = d.selfies.filter((s) => s.author_id !== meId && s.status === 'pending').length
  const retakeMine = d.selfies.filter((s) => s.author_id === meId && s.status === 'retry').length
  const surpriseOpened =
    typeof d.dailySurpriseOpenedByMe === 'boolean'
      ? d.dailySurpriseOpenedByMe
      : isSurpriseOpenedBy(d.surprise, meId)
  const counts: Record<string, number> = {
    'mood-weather': d.carePackagesUnseen,
    'reach-out': d.feelingsUnseen + d.lettersWaiting + (d.unredeemedPromisesForMe ?? 0),
    memories: d.capsulesWaiting,
    'play-together': (d.quizWaiting ?? 0) + (d.thisOrThatWaiting ?? 0),
    adventures: (d.revealedWishlistForMe ?? 0) + (d.wishlistFulfillPending ?? 0),
    'show-up': waitingForMe + retakeMine,
    'daily-notes': d.recentNotes,
    surprises: surpriseOpened ? 0 : 1,
  }
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0))
}
