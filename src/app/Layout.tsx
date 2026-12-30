import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { useTheme } from './ThemeProvider'
import { ChevronDownIcon } from '../components/CuteIcons'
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
import { UsSidePanel } from '../components/UsSidePanel'
import { CornerDataProvider, useCornerData } from './CornerData'
import { ToastProvider, useToast } from './Toast'
import { buildBadges } from '../lib/badges'
import { resolveSiteName } from '../lib/brand'
import { loadMobileNavSlots, subscribeMobileNavSlots } from '../lib/mobileNav'
import { PATHS } from '../lib/paths'
import { daysOfUs, greetingEmojiFor, greetingFor } from '../lib/time'
import { preferredName } from '../lib/names'
import { isAccentThemeUnlocked, type AccentThemeId } from '../lib/surprises'

const NAV = [
  { to: '/', label: 'Home', emoji: '☁️', end: true, badgeId: null as string | null },
  { to: '/today', label: 'Today', emoji: '🌷', end: false, badgeId: null as string | null },
  { to: '/reach-out', label: 'Reach Out', emoji: '💌', end: false, badgeId: 'reach-out' as string | null },
  { to: '/memories', label: 'Memories', emoji: '🔮', end: false, badgeId: 'memories' as string | null },
]

const QUICK_ACTIONS = [
  { to: PATHS.sendFeeling, emoji: '🤗', label: 'Send a feeling' },
  { to: PATHS.addNote, emoji: '📝', label: 'Add a note' },
  { to: PATHS.selfie, emoji: '📸', label: "Post today's selfie" },
]

const DESKTOP_PRIMARY_IDS = new Set(['daily-notes', 'show-up', 'reach-out', 'memories'])
const DESKTOP_LABEL_OVERRIDE: Record<string, string> = {
  memories: 'Memories',
}

function Shell() {
  const { settings, profile, other } = useAuth()
  const { setAccent } = useTheme()
  const { data, otherOnline } = useCornerData()
  const { show } = useToast()
  const [moreOpen, setMoreOpen] = useState(false)
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)
  const desktopMoreRef = useRef<HTMLDivElement>(null)
  const prevOnlineRef = useRef(false)
  const logoHoldRef = useRef<number | null>(null)
  const [logoRain, setLogoRain] = useState(false)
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
        return
      }
      // UI-05: '/' opens search when not typing in an input
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return
        e.preventDefault()
        setJumpOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // UI-08: track last 3 visited modules for More sheet
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('olc-recent-places') ?? '[]')
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 3) : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    const matched = MODULES.find((m) => location.pathname === m.path || location.pathname.startsWith(`${m.path}/`))
    if (!matched || matched.id === 'settings') return
    setRecentIds((prev) => {
      const next = [matched.id, ...prev.filter((id) => id !== matched.id)].slice(0, 3)
      try {
        localStorage.setItem('olc-recent-places', JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }, [location.pathname])

  const badges = profile ? buildBadges(data, profile.id) : {}
  const totalWaiting = Object.values(badges).reduce((sum, n) => sum + n, 0)
  const siteTitle = resolveSiteName(settings?.site_name)

  // R-13: dynamic browser tab title while something is waiting
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (totalWaiting > 0) {
      document.title = `💌 ${preferredName(other, 'Your love')} sent you something`
    } else {
      document.title = siteTitle
    }
  }, [totalWaiting, other, siteTitle])

  // R-13: "You're both here 🥹" when partner comes online
  useEffect(() => {
    if (otherOnline && !prevOnlineRef.current) {
      show({ message: "You're both here 🥹", durationMs: 4000 })
    }
    prevOnlineRef.current = otherOnline
  }, [otherOnline, show])

  // R-13: browser-only February bow favicon
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (new Date().getMonth() !== 1) return
    const link = document.querySelector<HTMLLinkElement>("link[rel='icon']")
    if (!link) return
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="34" r="26" fill="#FFD6E0"/><text x="32" y="42" text-anchor="middle" font-size="30">🎀</text></svg>`
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`
  }, [])

  // UI-08: customizable 3 middle bottom-bar slots on mobile
  const [mobileMiddleSlots, setMobileMiddleSlots] = useState<string[]>(() => loadMobileNavSlots(profile?.id))

  useEffect(() => {
    setMobileMiddleSlots(loadMobileNavSlots(profile?.id))
    return subscribeMobileNavSlots(() => {
      setMobileMiddleSlots(loadMobileNavSlots(profile?.id))
    })
  }, [profile?.id])

  const mobileNavItems = [
    NAV[0],
    ...mobileMiddleSlots.map((slotId) => {
      if (slotId === 'today') return NAV[1]
      const mod = MODULES.find((m) => m.id === slotId)
      if (!mod) return NAV[1]
      return { to: mod.path, label: mod.shortName ?? mod.name, emoji: mod.emoji, end: false, badgeId: mod.id as string | null }
    }),
  ]
  const mobileMiddleSet = new Set(mobileMiddleSlots)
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
    (sum, m) => sum + (mobileMiddleSet.has(m.id) ? 0 : (badges[m.id] ?? 0)),
    0,
  )
  const onPrimaryMobileRoute =
    location.pathname === '/' ||
    mobileNavItems.some(
      (item) => item.to !== '/' && (location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)),
    )
  const mobileMoreActive = !onPrimaryMobileRoute

  const days = settings?.start_date && profile ? daysOfUs(settings.start_date, profile.timezone) : null

  return (
    <div className="min-h-dvh">
      <header className="app-header safe-top safe-x sticky top-0 z-30 bar-bg backdrop-blur">
        <div className="app-header-row mx-auto flex max-w-5xl items-center gap-1.5 px-4 py-2 sm:gap-3 sm:py-3 xl:max-w-[1240px] min-[1600px]:max-w-[1360px]">
          <Link
            to="/"
            onPointerDown={() => {
              if (logoHoldRef.current) window.clearTimeout(logoHoldRef.current)
              logoHoldRef.current = window.setTimeout(() => {
                setLogoRain(true)
                window.setTimeout(() => setLogoRain(false), 2200)
              }, 2000)
            }}
            onPointerUp={() => {
              if (logoHoldRef.current) {
                window.clearTimeout(logoHoldRef.current)
                logoHoldRef.current = null
              }
            }}
            onPointerLeave={() => {
              if (logoHoldRef.current) {
                window.clearTimeout(logoHoldRef.current)
                logoHoldRef.current = null
              }
            }}
            className="inline-flex min-h-[44px] min-w-0 shrink items-center truncate py-1 font-heading text-lg font-semibold sm:text-xl"
          >
            {resolveSiteName(settings?.site_name)}
          </Link>
          {profile && (
            <span className="hidden text-sm text-ink-soft xl:inline">
              {greetingFor(profile.timezone)}, {preferredName(profile, '')} {greetingEmojiFor(profile.timezone)}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
            <Link
              to={PATHS.mood}
              aria-label="Open Mood & Weather check-in"
              className="hidden min-h-[44px] items-center rounded-full px-1 transition-transform active:scale-95 min-[360px]:inline-flex"
            >
              <OrbPair />
            </Link>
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
        <nav aria-label="All places" className="app-desktop-nav mx-auto hidden max-w-5xl items-center gap-1.5 px-3 pb-2.5 lg:flex xl:max-w-[1240px] xl:gap-2 xl:px-4 min-[1600px]:max-w-[1360px]">
          {desktopPrimary.map((m) => (
            <NavLink key={m.path} to={m.path} end={m.path === '/'} className="pill-tab shrink-0 whitespace-nowrap bg-card2 !px-3 xl:!px-3.5">
              {({ isActive }) => (
                <>
                  <span aria-hidden="true" className="mr-1">{m.emoji}</span>
                  {DESKTOP_LABEL_OVERRIDE[m.id] ?? m.name}
                  {badges[m.id] ? (
                    <span
                      className={`ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs font-bold ${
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
                  className={`ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs font-bold ${
                    secondaryActive ? 'nav-badge-active' : 'bg-primary text-on-primary'
                  }`}
                >
                  {secondaryBadgeTotal}
                </span>
              )}
              <ChevronDownIcon
                className={`ml-1 h-3.5 w-3.5 transition-transform duration-200 ${desktopMoreOpen ? 'rotate-180' : ''}`}
              />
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
                            className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs font-bold ${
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
      <main className="app-main safe-x relative z-10 mx-auto max-w-5xl px-4 pt-4 xl:max-w-[1240px] min-[1600px]:max-w-[1360px]">
        <OfflineBanner />
        {location.pathname === '/' || location.pathname.startsWith('/settings') ? (
          <Outlet />
        ) : (
          <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start xl:gap-6">
            <div className="min-w-0">
              <Outlet />
            </div>
            <div className="hidden xl:block">
              <UsSidePanel />
            </div>
          </div>
        )}
      </main>

      <nav
        aria-label="Main"
        className="app-bottom-nav fixed bottom-0 inset-x-0 z-40 flex items-center justify-around gap-0.5 rounded-t-3xl px-2 pt-1.5 shadow-lift lg:hidden"
      >
        {mobileNavItems.map((n, idx) => {
          const count = n.badgeId ? (badges[n.badgeId] ?? 0) : 0
          return (
            <NavLink
              key={`${n.to}-${idx}`}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `app-bottom-nav-item relative flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center rounded-full px-1 text-xs leading-tight sm:min-h-[52px] ${
                  isActive ? 'bg-card2 font-bold text-primary' : 'font-semibold text-ink'
                }`
              }
            >
              <span aria-hidden="true" className="text-base leading-none sm:text-lg">{n.emoji}</span>
              <span className="truncate">{n.label}</span>
              {count > 0 && (
                <span
                  aria-label={`${count} new`}
                  className="absolute right-1.5 top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold leading-none text-on-primary"
                >
                  {count > 9 ? '9+' : count}
                </span>
              )}
            </NavLink>
          )
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-current={mobileMoreActive ? 'page' : undefined}
          aria-label={mobileMoreBadgeTotal > 0 ? `More (${mobileMoreBadgeTotal} waiting)` : 'More'}
          className={`app-bottom-nav-item relative flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center rounded-full px-1 text-xs leading-tight sm:min-h-[52px] ${
            mobileMoreActive ? 'bg-card2 font-bold text-primary' : 'font-semibold text-ink'
          }`}
        >
          <span aria-hidden="true" className="text-base leading-none sm:text-lg">✨</span>
          <span className="truncate">More</span>
          {mobileMoreBadgeTotal > 0 && (
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-xs font-bold leading-none text-on-primary"
            >
              {mobileMoreBadgeTotal > 9 ? '9+' : mobileMoreBadgeTotal}
            </span>
          )}
        </button>
      </nav>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2">
            <h3 className="font-heading text-sm font-semibold text-ink-soft">Quick actions</h3>
            <div className="grid grid-cols-3 gap-2">
              {QUICK_ACTIONS.map((a) => (
                <Link
                  key={a.to}
                  to={a.to}
                  onClick={() => setMoreOpen(false)}
                  className="today-chip-open flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-card2 px-2 py-2.5 text-center font-heading text-xs font-semibold leading-tight text-ink transition-transform active:scale-95"
                >
                  <span aria-hidden="true" className="text-2xl leading-none">{a.emoji}</span>
                  <span>{a.label}</span>
                </Link>
              ))}
            </div>
          </section>

          {recentIds.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-heading text-sm font-semibold text-ink-soft">Recently visited</h3>
              <div className="flex flex-wrap gap-2">
                {recentIds.map((id) => {
                  const m = MODULES.find((mod) => mod.id === id)
                  if (!m) return null
                  return (
                    <Link
                      key={m.id}
                      to={m.path}
                      className="btn-soft !min-h-[44px] !px-3.5 text-sm"
                    >
                      <span aria-hidden="true">{m.emoji}</span>
                      <span>{m.shortName ?? m.name}</span>
                    </Link>
                  )
                })}
              </div>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="font-heading text-sm font-semibold text-ink-soft">Our places</h3>
            <ul className="grid grid-cols-2 gap-2">
              {MODULES.map((m) => (
                <li key={m.id}>
                  <Link to={m.path} className="relative flex min-h-[60px] items-center gap-2 rounded-2xl bg-card2 px-3 py-2 text-sm font-semibold text-ink">
                    <span aria-hidden="true" className="text-xl">{m.emoji}</span>
                    <span className="min-w-0 flex-1 leading-tight">{m.shortName ?? m.name}</span>
                    {badges[m.id] ? (
                      <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary">
                        {badges[m.id]}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Sheet>
      <JumpMenu open={jumpOpen} onClose={() => setJumpOpen(false)} />
      <NamePrompt />
      <FeelingOverlay />
      {logoRain && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-start justify-around pt-12 text-3xl"
        >
          <span>💗</span><span>💕</span><span>💖</span><span>💓</span><span>🩷</span>
        </div>
      )}
    </div>
  )
}

export function Layout() {
  return (
    <ToastProvider>
      <CornerDataProvider>
        <Shell />
      </CornerDataProvider>
    </ToastProvider>
  )
}
