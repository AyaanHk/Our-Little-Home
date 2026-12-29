import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ACCENT_THEMES, accentThemeFor, type AccentThemeId } from '../lib/surprises'

export type ThemeMode = 'auto' | 'light' | 'night'
interface ThemeValue {
  mode: ThemeMode
  resolved: 'light' | 'night'
  setMode: (m: ThemeMode) => void
  accent: AccentThemeId
  setAccent: (a: AccentThemeId) => void
}

const KEY = 'olc-theme'
const ACCENT_KEY = 'olc-accent'
const ThemeContext = createContext<ThemeValue | null>(null)

const VALID_ACCENTS = new Set<string>(ACCENT_THEMES.map((t) => t.id))

function parseAccent(raw: string | null | undefined): AccentThemeId {
  return raw && VALID_ACCENTS.has(raw) ? (raw as AccentThemeId) : 'blush'
}

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'night' || v === 'auto' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

function readAccent(): AccentThemeId {
  try {
    return parseAccent(localStorage.getItem(ACCENT_KEY))
  } catch {
    return 'blush'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode)
  const [accent, setAccentState] = useState<AccentThemeId>(readAccent)
  const [systemNight, setSystemNight] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = (e: MediaQueryListEvent) => setSystemNight(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const resolved: 'light' | 'night' = mode === 'auto' ? (systemNight ? 'night' : 'light') : mode

  useEffect(() => {
    document.documentElement.dataset.theme = resolved
    if (accent === 'blush') {
      delete document.documentElement.dataset.accent
    } else {
      document.documentElement.dataset.accent = accent
    }
    const def = accentThemeFor(accent)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolved === 'night' ? def.darkBg : def.lightBg)
  }, [resolved, accent])

  const value = useMemo<ThemeValue>(
    () => ({
      mode,
      resolved,
      accent,
      setMode: (m) => {
        setModeState(m)
        try {
          localStorage.setItem(KEY, m)
        } catch {
          /* private browsing: the choice just won't be remembered */
        }
      },
      setAccent: (a) => {
        const next = parseAccent(a)
        setAccentState(next)
        try {
          localStorage.setItem(ACCENT_KEY, next)
        } catch {
          /* private browsing: the choice just won't be remembered */
        }
      },
    }),
    [mode, resolved, accent],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
