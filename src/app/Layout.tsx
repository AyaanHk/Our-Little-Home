import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { MODULES } from './modules'
import { ThemeToggle } from '../components/ThemeToggle'
import { Sheet } from '../components/Sheet'
import { JumpMenu } from '../components/JumpMenu'
import { NamePrompt } from '../components/NamePrompt'
import { OrbPair } from '../components/OrbPair'
import { NotificationBell } from '../components/NotificationBell'
import { FeelingOverlay } from '../components/FeelingOverlay'
import { Fab } from '../components/Fab'
import { CornerDataProvider } from './CornerData'
import { ToastProvider } from './Toast'
import { resolveSiteName } from '../lib/brand'
import { daysOfUs, greetingEmojiFor, greetingFor } from '../lib/time'
import { preferredName } from '../lib/names'

const NAV = [
  { to: '/', label: 'Home', emoji: '☁️', end: true },
  { to: '/today', label: 'Today', emoji: '🌷', end: false },
  { to: '/reach-out', label: 'Reach Out', emoji: '💌', end: false },
  { to: '/memories', label: 'Memories', emoji: '🔮', end: false },
]

function Shell() {
  const { settings, profile } = useAuth()
  const [moreOpen, setMoreOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)
  const location = useLocation()

  useEffect(() => setMoreOpen(false), [location.pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setJumpOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const days = settings?.start_date && profile ? daysOfUs(settings.start_date, profile.timezone) : null

  return (
    <div className="min-h-dvh">
      <header className="app-header safe-top safe-x sticky top-0 z-30 bar-bg backdrop-blur">
        <div className="app-header-row mx-auto flex max-w-5xl items-center gap-1.5 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <Link to="/" className="inline-flex min-h-[44px] min-w-0 shrink items-center truncate py-1 font-heading text-lg font-semibold sm:text-xl">
            {resolveSiteName(settings?.site_name)}
          </Link>
          {profile && (
            <span className="hidden text-sm text-ink-soft lg:inline">
              {greetingFor(profile.timezone)}, {preferredName(profile, '')} {greetingEmojiFor(profile.timezone)}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            <OrbPair />
            <NotificationBell />
            {days !== null && days > 0 && <span className="hidden rounded-full bg-card2 px-3 py-2 text-sm font-semibold sm:inline">day {days} of us</span>}
            <button type="button" className="btn-soft hidden !px-3 md:inline-flex" onClick={() => setJumpOpen(true)} aria-label="Jump to a place (Ctrl or Command K)">
              <span aria-hidden="true">🔎</span>
            </button>
            <ThemeToggle />
            <Link to="/settings" className="btn-soft hidden !px-3 md:inline-flex" aria-label="Settings">
              <span aria-hidden="true">⚙️</span>
            </Link>
          </div>
        </div>
        <nav aria-label="All places" className="app-desktop-nav mx-auto hidden max-w-5xl flex-wrap gap-2 px-4 pb-3 md:flex">
          {[{ path: '/', name: 'Home', emoji: '☁️' }, { path: '/today', name: 'Today', emoji: '🌷' }, ...MODULES].map((m) => (
            <NavLink key={m.path} to={m.path} end={m.path === '/'} className="pill-tab bg-card2">
              <span aria-hidden="true" className="mr-1">{m.emoji}</span>
              {m.name}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="app-main safe-x mx-auto max-w-5xl px-4 pb-32 pt-4 md:pb-10">
        <Outlet />
      </main>

      <nav
        aria-label="Main"
        className="app-bottom-nav fixed inset-x-2 z-40 flex items-center justify-around gap-0.5 rounded-full bg-card px-1.5 py-1 shadow-lift sm:inset-x-3 sm:px-2 md:hidden"
      >
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `app-bottom-nav-item flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-tight sm:min-h-[52px] sm:text-xs ${isActive ? 'bg-primary text-on-primary' : ''}`
            }
          >
            <span aria-hidden="true" className="text-base leading-none sm:text-lg">{n.emoji}</span>
            <span className="truncate">{n.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="app-bottom-nav-item flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-tight sm:min-h-[52px] sm:text-xs"
        >
          <span aria-hidden="true" className="text-base leading-none sm:text-lg">✨</span>
          <span className="truncate">More</span>
        </button>
      </nav>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="All our little places">
        <ul className="grid grid-cols-2 gap-2">
          {MODULES.map((m) => (
            <li key={m.id}>
              <Link to={m.path} className="card2 flex min-h-[64px] items-center gap-2 rounded-2xl bg-card2 px-3 py-2 text-sm font-semibold">
                <span aria-hidden="true" className="text-xl">{m.emoji}</span>
                {m.name}
              </Link>
            </li>
          ))}
        </ul>
      </Sheet>
      <Fab />
      <JumpMenu open={jumpOpen} onClose={() => setJumpOpen(false)} />
      <NamePrompt />
      <FeelingOverlay />
    </div>
  )
}

export function Layout() {
  return (
    <CornerDataProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </CornerDataProvider>
  )
}
