import { Link } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { MODULES } from './modules'
import { Pup } from '../components/Pup'
import { daysOfUs, greetingFor } from '../lib/time'

const BADGE = ['bg-blush', 'bg-lavender', 'bg-butter', 'bg-peach', 'bg-mint', 'bg-sky']

export function HomePage() {
  const { profile, settings } = useAuth()
  const tz = profile?.timezone ?? 'UTC'
  const days = settings?.start_date ? daysOfUs(settings.start_date, tz) : null

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex items-center gap-4">
        <Pup size={96} />
        <div>
          <h1 className="text-2xl font-semibold">
            {greetingFor(tz)}, {profile?.nickname || profile?.display_name} <span aria-hidden="true">☁️</span>
          </h1>
          <p className="font-hand text-2xl text-ink-soft">
            {days && days > 0 ? `day ${days} of us` : 'our days of us begin when we are both here'}
          </p>
        </div>
      </section>

      <section aria-label="Places in our corner" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {MODULES.filter((m) => m.id !== 'settings').map((m, i) => (
          <Link key={m.id} to={m.path} className="card flex min-h-[120px] flex-col gap-2 transition-transform active:scale-95">
            <span aria-hidden="true" className={`flex h-12 w-12 items-center justify-center rounded-full text-2xl ${BADGE[i % BADGE.length]}`}>{m.emoji}</span>
            <span className="font-heading text-lg font-semibold leading-tight">{m.name}</span>
            <span className="text-sm text-ink-soft">{m.blurb}</span>
          </Link>
        ))}
      </section>
    </div>
  )
}
