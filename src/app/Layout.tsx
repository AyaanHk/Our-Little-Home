import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useTheme } from './ThemeProvider'
import { MODULES } from './modules'
import { OfflineBanner } from '../components/OfflineBanner'
import { PetThemeBackdrop } from '../components/PetThemeBackdrop'
import { ThemeToggle } from '../components/ThemeToggle'
import { Sheet } from '../components/Sheet'
import { JumpMenu } from '../components/JumpMenu'
import { NamePrompt } from '../components/NamePrompt'
import { OrbPair } from '../components/OrbPair'
import { NotificationBell } from '../components/NotificationBell'
import { FeelingOverlay } from '../components/FeelingOverlay'
import { Fab } from '../components/Fab'
import { CornerDataProvider, useCornerData } from './CornerData'
import { ToastProvider } from './Toast'
import { buildBadges } from '../lib/badges'
import { resolveSiteName } from '../lib/brand'
import { daysOfUs, greetingEmojiFor, greetingFor } from '../lib/time'
import { preferredName } from '../lib/names'
import { isAccentThemeUnlocked, type AccentThemeId } from '../lib/surprises'

const NAV = [
  { to: '/', label: 'Home', emoji: '☁️', end: true },
  { to: '/today', label: 'Today', emoji: '🌷', end: false },
  { to: '/reach-out', label: 'Reach Out', emoji: '💌', end: false },
  { to: '/memories', label: 'Memories', emoji: '🔮', end: false },
]

const DESKTOP_PRIMARY_IDS = new Set(['daily-notes', 'show-up', 'reach-out', 'memories'])
const DESKTOP_LABEL_OVERRIDE: Record<string, string> = {
  memories: 'Memories',
}
const MOBILE_PRIMARY_IDS = new Set(['reach-out', 'memories'])

function Shell() {
  const { settings, profile } = useAuth()
  const { setAccent } = useTheme()
  const { data } = useCornerData()
  const [moreOpen, setMoreOpen] = useState(false)
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)
  const desktopMoreRef = useRef<HTMLDivElement>(null)
  const location = useLocation()

  useEffect(() => {
    if (!profile?.accent_theme) return
    const next = profile.accent_theme as AccentThemeId
    if (data && !isAccentThemeUnlocked(next, data.unlockedItems)) {
      setAccent('blush')
      return
    }
    setAccent(next)
  }, [profile?.accent_theme, data, setAccent])

  useEffect(() => {
    setMoreOpen(false)
    setDesktopMoreOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!desktopMoreOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (desktopMoreRef.current && !desktopMoreRef.current.contains(e.target as Node)) {
        setDesktopMoreOpen(false)
      }
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDesktopMoreOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onEsc)
    }
  }, [desktopMoreOpen])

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

  const badges = profile ? buildBadges(data, profile.id) : {}
  const desktopPrimary = [
    { id: 'home', path: '/', name: 'Home', emoji: '☁️' },
    { id: 'today', path: '/today', name: 'Today', emoji: '🌷' },
    ...MODULES.filter((m) => DESKTOP_PRIMARY_IDS.has(m.id)),
  ]
  const desktopSecondary = MODULES.filter((m) => !DESKTOP_PRIMARY_IDS.has(m.id))
  const secondaryBadgeTotal = desktopSecondary.reduce((sum, m) => sum + (badges[m.id] ?? 0), 0)
  const secondaryActive = desktopSecondary.some(
    (m) => location.pathname === m.path || location.pathname.startsWith(`${m.path}/`),
  )
  const mobileMoreBadgeTotal = MODULES.reduce(
    (sum, m) => sum + (MOBILE_PRIMARY_IDS.has(m.id) ? 0 : (badges[m.id] ?? 0)),
    0,
  )

  const days = settings?.start_date && profile ? daysOfUs(settings.start_date, profile.timezone) : null

  return (
    <div className="min-h-dvh">
      <header className="app-header safe-top safe-x sticky top-0 z-30 bar-bg backdrop-blur">
        <div className="app-header-row mx-auto flex max-w-5xl items-center gap-1.5 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <Link to="/" className="inline-flex min-h-[44px] min-w-0 shrink items-center truncate py-1 font-heading text-lg font-semibold sm:text-xl">
            {resolveSiteName(settings?.site_name)}
          </Link>
          {profile && (
            <span className="hidden text-sm text-ink-soft xl:inline">
              {greetingFor(profile.timezone)}, {preferredName(profile, '')} {greetingEmojiFor(profile.timezone)}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            <div className="hidden min-[360px]:flex">
              <OrbPair />
            </div>
            <NotificationBell />
            {days !== null && days > 0 && <span className="hidden rounded-full bg-card2 px-3 py-2 text-sm font-semibold sm:inline">day {days} of us</span>}
            <button type="button" className="btn-soft hidden !px-3 lg:inline-flex" onClick={() => setJumpOpen(true)} aria-label="Jump to a place (Ctrl or Command K)">
              <span aria-hidden="true">🔎</span>
            </button>
            <ThemeToggle />
            <Link to="/settings" className="btn-soft hidden !px-3 lg:inline-flex" aria-label="Settings">
              <span aria-hidden="true">⚙️</span>
            </Link>
          </div>
        </div>
        <nav aria-label="All places" className="app-desktop-nav mx-auto hidden max-w-5xl items-center gap-1.5 px-3 pb-2.5 lg:flex xl:gap-2 xl:px-4">
          {desktopPrimary.map((m) => (
            <NavLink key={m.path} to={m.path} end={m.path === '/'} className="pill-tab shrink-0 whitespace-nowrap bg-card2 !px-3 xl:!px-3.5">
              {({ isActive }) => (
                <>
                  <span aria-hidden="true" className="mr-1">{m.emoji}</span>
                  {DESKTOP_LABEL_OVERRIDE[m.id] ?? m.name}
                  {badges[m.id] ? (
                    <span
                      className={`ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                        isActive ? 'nav-badge-active' : 'bg-primary text-on-primary'
                      }`}
                    >
                      {badges[m.id]}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>
          ))}
          <div ref={desktopMoreRef} className="relative ml-auto shrink-0 xl:ml-0">
            <button
              type="button"
              aria-expanded={desktopMoreOpen}
              aria-haspopup="menu"
              onClick={() => setDesktopMoreOpen((v) => !v)}
              className={`pill-tab whitespace-nowrap !px-3 xl:!px-3.5 ${secondaryActive ? 'bg-primary text-on-primary shadow-soft' : 'bg-card2'}`}
            >
              <span>More places</span>
              {secondaryBadgeTotal > 0 && (
                <span
                  className={`ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                    secondaryActive ? 'nav-badge-active' : 'bg-primary text-on-primary'
                  }`}
                >
                  {secondaryBadgeTotal}
                </span>
              )}
              <span aria-hidden="true" className="ml-1 text-xs">{desktopMoreOpen ? '▴' : '▾'}</span>
            </button>
            {desktopMoreOpen && (
              <div role="menu" aria-label="More places" className="desktop-nav-popover absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl p-2 shadow-lift">
                {desktopSecondary.map((m) => (
                  <NavLink
                    key={m.id}
                    to={m.path}
                    role="menuitem"
                    className={({ isActive }) =>
                      `flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                        isActive ? 'bg-primary text-on-primary' : 'text-ink hover:bg-card2'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex items-center gap-2">
                          <span aria-hidden="true">{m.emoji}</span>
                          <span>{m.name}</span>
                        </span>
                        {badges[m.id] ? (
                          <span
                            className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                              isActive ? 'nav-badge-active' : 'bg-primary text-on-primary'
                            }`}
                          >
                            {badges[m.id]}
                          </span>
                        ) : null}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        </nav>
      </header>

      <PetThemeBackdrop />
      <main className="app-main safe-x relative z-10 mx-auto max-w-5xl px-4 pb-32 pt-4 lg:pb-10">
        <OfflineBanner />
        <Outlet />
      </main>

      <nav
        aria-label="Main"
        className="app-bottom-nav fixed bottom-0 inset-x-0 z-40 flex items-center justify-around gap-0.5 rounded-t-3xl px-2 pt-1.5 shadow-lift lg:hidden"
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
          aria-label={mobileMoreBadgeTotal > 0 ? `More (${mobileMoreBadgeTotal} waiting)` : 'More'}
          className="app-bottom-nav-item relative flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-tight sm:min-h-[52px] sm:text-xs"
        >
          <span aria-hidden="true" className="text-base leading-none sm:text-lg">✨</span>
          <span className="truncate">More</span>
          {mobileMoreBadgeTotal > 0 && (
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-on-primary"
            >
              {mobileMoreBadgeTotal > 9 ? '9+' : mobileMoreBadgeTotal}
            </span>
          )}
        </button>
      </nav>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="All our little places">
        <ul className="grid grid-cols-2 gap-2">
          {MODULES.map((m) => (
            <li key={m.id}>
              <Link to={m.path} className="card2 relative flex min-h-[64px] items-center gap-2 rounded-2xl bg-card2 px-3 py-2 text-sm font-semibold">
                <span aria-hidden="true" className="text-xl">{m.emoji}</span>
                <span className="min-w-0 flex-1 leading-tight">{m.name}</span>
                {badges[m.id] ? (
                  <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-on-primary">
                    {badges[m.id]}
                  </span>
                ) : null}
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
