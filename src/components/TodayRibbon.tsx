import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { buildChips, type Chip } from '../lib/today'
import { Avatar } from './Avatar'
import { QuickCheckInSheet } from './QuickCheckInSheet'

function describe(chip: Chip, myName: string, otherName: string): string {
  if (!chip.people) return `${chip.label}: ${chip.done ? 'done' : 'not yet'}`
  const other = chip.people.other === null ? "will show once you've done yours" : chip.people.other ? 'done' : 'not yet'
  return `${chip.label}: ${myName} ${chip.people.me ? 'done' : 'not yet'}, ${otherName} ${other}`
}

/** Short label so nothing truncates at 390px phone width (UI-06). */
function displayLabel(chip: Chip): string {
  if (chip.id === 'question') return 'Our QoD'
  return chip.label
}

/** The row of little check-offs for today with a filling-heart progress indicator (S-06). */
export function TodayRibbon({ layout = 'ribbon' }: { layout?: 'ribbon' | 'cards' }) {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  const [checkInOpen, setCheckInOpen] = useState(false)
  if (!profile) return null
  const myName = preferredName(profile)
  const otherName = preferredName(other, 'your love')
  const chips = buildChips(data, profile.id, other?.id ?? null, profile.timezone)
  const cards = layout === 'cards'
  const doneCount = chips.filter((c) => c.done).length
  const pct = chips.length > 0 ? Math.round((doneCount / chips.length) * 100) : 0
  const allComplete = chips.length > 0 && doneCount === chips.length

  return (
    <section aria-label="Today" className="flex flex-col gap-2.5">
      {!cards && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold text-ink">Today</h2>
          <div className="flex items-center gap-2 text-sm font-medium text-ink-soft">
            {/* Filling heart SVG (S-06) */}
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
              <defs>
                <clipPath id="today-heart-clip">
                  <rect x="0" y={24 - (pct / 100) * 24} width="24" height="24" />
                </clipPath>
              </defs>
              <path
                d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
                fill="none"
                stroke="var(--primary)"
                strokeWidth="2"
              />
              <path
                d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
                fill="var(--primary)"
                clipPath="url(#today-heart-clip)"
              />
            </svg>
            <span>
              {allComplete ? 'We showed up for each other today 💞' : `Our day is ${pct}% loved 💗`}
            </span>
          </div>
        </div>
      )}
      <ul
        className={
          cards
            ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            : 'grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 lg:grid-cols-5 lg:gap-3'
        }
      >
        {chips.map((chip) => {
          const both = chip.people ? chip.people.me && chip.people.other === true : chip.done
          const linkClass = cards
            ? `flex min-h-[64px] w-full items-center justify-between gap-3 rounded-card px-5 py-3 font-heading text-base font-medium transition-transform active:scale-95 ${
                both ? 'bg-done' : 'today-chip-open bg-paper'
              }`
            : `flex min-h-[44px] w-full flex-row items-center justify-between gap-2 rounded-full px-3.5 py-2.5 font-heading text-xs font-medium transition-transform active:scale-95 min-[375px]:text-sm sm:py-2 ${
                both ? 'bg-done' : 'today-chip-open bg-paper'
              }`

          const chipInner = (
            <>
              <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <span aria-hidden="true" className="shrink-0">{chip.emoji}</span>
                <span className="truncate">{cards ? chip.label : displayLabel(chip)}</span>
              </span>
              {chip.people ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  <Avatar
                    name={myName}
                    role={profile.role}
                    avatar={profile.avatar}
                    done={chip.people.me}
                    size={cards ? 32 : 22}
                  />
                  {other && (
                    <Avatar
                      name={otherName}
                      role={other.role}
                      avatar={other.avatar}
                      done={chip.people.other === true}
                      unknown={chip.people.other === null}
                      size={cards ? 32 : 22}
                    />
                  )}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                    chip.done ? 'bg-primary text-on-primary' : 'border-2 border-dashed border-line'
                  }`}
                >
                  {chip.done ? '✓' : ''}
                </span>
              )}
            </>
          )

          return (
            <li
              key={chip.id}
              className={cards ? '' : 'min-w-0 max-w-full min-[360px]:last:odd:col-span-2 lg:last:odd:col-span-1'}
            >
              {chip.id === 'mood' ? (
                <button
                  type="button"
                  onClick={() => setCheckInOpen(true)}
                  aria-label={describe(chip, myName, otherName)}
                  className={linkClass}
                >
                  {chipInner}
                </button>
              ) : (
                <Link to={chip.to} aria-label={describe(chip, myName, otherName)} className={linkClass}>
                  {chipInner}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      <QuickCheckInSheet open={checkInOpen} onClose={() => setCheckInOpen(false)} />
    </section>
  )
}
