import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { loadCornerData, type CornerData } from '../lib/cornerData'

interface Value {
  data: CornerData | null
  refresh: () => Promise<void>
}

const Ctx = createContext<Value>({ data: null, refresh: async () => undefined })

/** Loads "what's happening today" once for the whole app, and keeps it fresh. */
export function CornerDataProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const [data, setData] = useState<CornerData | null>(null)
  const meId = profile?.id
  const timeZone = profile?.timezone ?? 'UTC'

  const refresh = useCallback(async () => {
    if (!meId) return
    setData(await loadCornerData(meId, timeZone))
  }, [meId, timeZone])

  useEffect(() => {
    void refresh()
    const every = window.setInterval(() => void refresh(), 60_000)
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(every)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  const value = useMemo(() => ({ data, refresh }), [data, refresh])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCornerData(): Value {
  return useContext(Ctx)
}
