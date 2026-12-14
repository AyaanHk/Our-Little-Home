import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { loadCornerData, type CachedQuestion, type CornerData } from '../lib/cornerData'

interface Value {
  data: CornerData | null
  loading: boolean
  failed: boolean
  refresh: () => Promise<void>
}

const Ctx = createContext<Value>({ data: null, loading: false, failed: false, refresh: async () => undefined })

const POLL_MS = 30_000

/** Loads shared app state once in one polling layer (ready for future Supabase Realtime) and keeps it fresh. */
export function CornerDataProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const [data, setData] = useState<CornerData | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const meId = profile?.id
  const timeZone = profile?.timezone ?? 'UTC'

  const reqIdRef = useRef(0)
  const aliveRef = useRef(true)
  const questionCacheRef = useRef<CachedQuestion | null>(null)

  useEffect(() => {
    questionCacheRef.current = null
    reqIdRef.current += 1
  }, [meId])

  const refresh = useCallback(async () => {
    if (!meId) return
    const reqId = ++reqIdRef.current
    try {
      const next = await loadCornerData(meId, timeZone, new Date(), questionCacheRef.current)
      if (!aliveRef.current || reqId !== reqIdRef.current) return
      if (next.todayQuestionId) {
        questionCacheRef.current = { day: next.day, questionId: next.todayQuestionId }
      }
      setData(next)
      setFailed(false)
      setLoading(false)
    } catch {
      if (!aliveRef.current || reqId !== reqIdRef.current) return
      // Keep the latest valid data on screen if a transient refresh fails.
      setFailed(true)
      setLoading(false)
    }
  }, [meId, timeZone])

  useEffect(() => {
    aliveRef.current = true
    if (!meId) {
      setLoading(false)
      return () => {
        aliveRef.current = false
      }
    }

    let timer: number | null = null
    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }
    const startTimer = () => {
      if (timer === null && document.visibilityState === 'visible') {
        timer = window.setInterval(() => void refresh(), POLL_MS)
      }
    }

    setLoading(true)
    void refresh()
    startTimer()

    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        stopTimer()
      } else if (document.visibilityState === 'visible') {
        void refresh()
        startTimer()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      aliveRef.current = false
      stopTimer()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [meId, refresh])

  const value = useMemo(() => ({ data, loading, failed, refresh }), [data, loading, failed, refresh])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCornerData(): Value {
  return useContext(Ctx)
}
