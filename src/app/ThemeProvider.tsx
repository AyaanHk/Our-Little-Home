import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type ThemeMode = 'auto' | 'light' | 'night'
interface ThemeValue {
  mode: ThemeMode
  resolved: 'light' | 'night'
  setMode: (m: ThemeMode) => void
}

const KEY = 'olc-theme'
const ThemeContext = createContext<ThemeValue | null>(null)

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'night' || v === 'auto' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode)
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
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'night' ? '#2B2234' : '#FFF8F0')
  }, [resolved])

  const value = useMemo<ThemeValue>(
    () => ({
      mode,
      resolved,
      setMode: (m) => {
        setModeState(m)
        try {
          localStorage.setItem(KEY, m)
        } catch {
          /* private browsing: the choice just won't be remembered */
        }
      },
    }),
    [mode, resolved],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
