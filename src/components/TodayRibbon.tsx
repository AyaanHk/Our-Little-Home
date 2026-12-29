import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { buildChips, type Chip } from '../lib/today'
import { Avatar } from './Avatar'

function describe(chip: Chip, myName: string, otherName: string): string {
  if (!chip.people) return `${chip.label}: ${chip.done ? 'done' : 'not yet'}`
  const other = chip.people.other === null ? "will show once you've done yours" : chip.people.other ? 'done' : 'not yet'
  return `${chip.label}: ${myName} ${chip.people.me ? 'done' : 'not yet'}, ${otherName} ${other}`
}

/** The row of little check-offs for today. "cards" is the roomier version for the Today page. */
export function TodayRibbon({ layout = 'ribbon' }: { layout?: 'ribbon' | 'cards' }) {
  const { profile, other } = useAuth()
  const { data } = useCornerData()
  if (!profile) return null
  const myName = preferredName(profile)
  const otherName = preferredName(other, 'the other person')
  const chips = buildChips(data, profile.id, other?.id ?? null, profile.timezone)
  const cards = layout === 'cards'

  return (
    <section aria-label="Today" className="flex flex-col gap-2">
      {!cards && <h2 className="font-hand text-2xl text-ink-soft">today</h2>}
      <ul className={cards ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'grid grid-cols-2 gap-2.5 lg:grid-cols-5 lg:gap-3'}>
        {chips.map((chip) => {
          const both = chip.people ? chip.people.me && chip.people.other === true : chip.done
          return (
            <li key={chip.id} className={cards ? '' : 'min-w-0 max-w-full last:odd:col-span-2 lg:last:odd:col-span-1'}>
              <Link
                to={chip.to}
                aria-label={describe(chip, myName, otherName)}
                className={`flex min-h-[44px] rounded-full font-heading text-xs font-medium shadow-soft transition-transform active:scale-95 sm:text-sm ${both ? 'bg-done' : 'bg-card'} ${cards ? 'min-h-[64px] items-center justify-between gap-2 rounded-card px-5 py-2 text-base' : 'w-full flex-row items-center justify-between gap-2 px-3 py-2.5 sm:px-3.5 sm:py-2'}`}
              >
                <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <span aria-hidden="true" className="shrink-0">{chip.emoji}</span>
                  <span className="truncate">{chip.label}</span>
                </span>
                {chip.people ? (
                  <span className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                    <Avatar name={myName} role={profile.role} avatar={profile.avatar} done={chip.people.me} size={cards ? 32 : 24} />
                    {other && <Avatar name={otherName} role={other.role} avatar={other.avatar} done={chip.people.other === true} unknown={chip.people.other === null} size={cards ? 32 : 24} />}
                  </span>
                ) : (
                  <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${chip.done ? 'bg-primary text-on-primary' : 'border-2 border-dashed border-line'}`}>
                    {chip.done ? '✓' : ''}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
