import { useCornerData } from '../app/CornerData'
import { reviewWeek } from '../lib/review'

/** Tiny cozy Sunday recap summarizing this week's stars, days shown up, and favourite reaction. */
export function SundayRecap() {
  const { data } = useCornerData()
  if (!data?.day || !data.weeklyRecap) return null
  if (!reviewWeek(data.day).isSunday) return null

  const { starsEarned, daysShownUp, topReaction, feelingsCount } = data.weeklyRecap

  return (
    <section aria-label="Sunday recap" className="card flex flex-col gap-2">
      <h2 className="font-hand text-2xl text-ink">✨ tiny Sunday recap</h2>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="pet-star-pill rounded-full px-3 py-1">
          ⭐ {starsEarned} {starsEarned === 1 ? 'star' : 'stars'} this week
        </span>
        <span className="rounded-full bg-done px-3 py-1 text-ink">
          📸 {daysShownUp} {daysShownUp === 1 ? 'day' : 'days'} shown up
        </span>
        {typeof feelingsCount === 'number' && feelingsCount > 0 && (
          <span className="rounded-full bg-blush px-3 py-1 text-ink">
            💗 you two sent {feelingsCount} little {feelingsCount === 1 ? 'heart' : 'hearts'} this week
          </span>
        )}
        {topReaction && (
          <span className="rounded-full bg-card2 px-3 py-1 text-ink">
            Favourite reaction: {topReaction}
          </span>
        )}
      </div>
    </section>
  )
}
