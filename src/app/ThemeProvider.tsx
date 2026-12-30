import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ACCENT_THEMES, accentThemeFor, type AccentThemeId } from '../lib/surprises'

export type ThemeMode = 'auto' | 'light' | 'night'
interface ThemeValue {
  mode: ThemeMode
  resolved: 'light' | 'night'
  setMode: (m: ThemeMode) => void
  accent: AccentThemeId
  effectiveAccent: AccentThemeId
  setAccent: (a: AccentThemeId) => void
  previewAccent: AccentThemeId | null
  previewSecondsLeft: number
  startPreviewAccent: (a: AccentThemeId, durationMs?: number) => void
  stopPreviewAccent: () => void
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
  const [previewAccent, setPreviewAccent] = useState<AccentThemeId | null>(null)
  const [previewSecondsLeft, setPreviewSecondsLeft] = useState(0)
  const [systemNight, setSystemNight] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  const previewTimeoutRef = useRef<number | null>(null)
  const previewIntervalRef = useRef<number | null>(null)

  const clearPreviewTimers = useCallback(() => {
    if (previewTimeoutRef.current !== null) {
      window.clearTimeout(previewTimeoutRef.current)
      previewTimeoutRef.current = null
    }
    if (previewIntervalRef.current !== null) {
      window.clearInterval(previewIntervalRef.current)
      previewIntervalRef.current = null
    }
  }, [])

  const stopPreviewAccent = useCallback(() => {
    clearPreviewTimers()
    setPreviewAccent(null)
    setPreviewSecondsLeft(0)
  }, [clearPreviewTimers])

  const startPreviewAccent = useCallback(
    (a: AccentThemeId, durationMs = 10_000) => {
      const next = parseAccent(a)
      clearPreviewTimers()
      const totalSeconds = Math.max(1, Math.ceil(durationMs / 1000))
      setPreviewAccent(next)
      setPreviewSecondsLeft(totalSeconds)
      previewIntervalRef.current = window.setInterval(() => {
        setPreviewSecondsLeft((s) => (s > 1 ? s - 1 : 0))
      }, 1000)
      previewTimeoutRef.current = window.setTimeout(() => {
        clearPreviewTimers()
        setPreviewAccent(null)
        setPreviewSecondsLeft(0)
      }, durationMs)
    },
    [clearPreviewTimers],
  )

  useEffect(() => () => clearPreviewTimers(), [clearPreviewTimers])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = (e: MediaQueryListEvent) => setSystemNight(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const resolved: 'light' | 'night' = mode === 'auto' ? (systemNight ? 'night' : 'light') : mode
  const effectiveAccent: AccentThemeId = previewAccent ?? accent

  useEffect(() => {
    document.documentElement.dataset.theme = resolved
    if (effectiveAccent === 'blush') {
      delete document.documentElement.dataset.accent
    } else {
      document.documentElement.dataset.accent = effectiveAccent
    }
    const def = accentThemeFor(effectiveAccent)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolved === 'night' ? def.darkBg : def.lightBg)
  }, [resolved, effectiveAccent])

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m)
    try {
      localStorage.setItem(KEY, m)
    } catch {
      /* private browsing: the choice just won't be remembered */
    }
  }, [])

  const setAccent = useCallback(
    (a: AccentThemeId) => {
      const next = parseAccent(a)
      setAccentState(next)
      try {
        localStorage.setItem(ACCENT_KEY, next)
      } catch {
        /* private browsing: the choice just won't be remembered */
      }
    },
    [],
  )

  const value = useMemo<ThemeValue>(
    () => ({
      mode,
      resolved,
      setMode,
      accent,
      effectiveAccent,
      setAccent,
      previewAccent,
      previewSecondsLeft,
      startPreviewAccent,
      stopPreviewAccent,
    }),
    [mode, resolved, setMode, accent, effectiveAccent, setAccent, previewAccent, previewSecondsLeft, startPreviewAccent, stopPreviewAccent],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
