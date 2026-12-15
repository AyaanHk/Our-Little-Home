import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { loadCornerData, type CachedQuestion, type CornerData } from '../lib/cornerData'
import { supabase } from '../lib/supabase'

interface Value {
  data: CornerData | null
  loading: boolean
  failed: boolean
  realtimeConnected: boolean
  realtimeTick: number
  refresh: () => Promise<void>
}

const Ctx = createContext<Value>({
  data: null,
  loading: false,
  failed: false,
  realtimeConnected: false,
  realtimeTick: 0,
  refresh: async () => undefined,
})

const FALLBACK_POLL_MS = 30_000
const SAFETY_POLL_MS = 300_000
const REALTIME_DEBOUNCE_MS = 400

const REALTIME_TABLES = [
  'feelings',
  'selfies',
  'moods',
  'pet_state',
  'room_unlocks',
  'promises',
  'letters',
  'voice_notes',
  'events_feed',
] as const

/** Loads shared app state once, subscribes to Supabase Realtime with debounced refresh, and falls back to 30s polling. */
export function CornerDataProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const [data, setData] = useState<CornerData | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [realtimeTick, setRealtimeTick] = useState(0)
  const meId = profile?.id
  const timeZone = profile?.timezone ?? 'UTC'

  const reqIdRef = useRef(0)
  const aliveRef = useRef(true)
  const questionCacheRef = useRef<CachedQuestion | null>(null)
  const connectedRef = useRef(false)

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
      setRealtimeConnected(false)
      connectedRef.current = false
      setLoading(false)
      return () => {
        aliveRef.current = false
      }
    }

    let timer: number | null = null
    let debounceTimer: number | null = null

    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }
    const startTimer = () => {
      stopTimer()
      if (document.visibilityState === 'visible') {
        const ms = connectedRef.current ? SAFETY_POLL_MS : FALLBACK_POLL_MS
        timer = window.setInterval(() => void refresh(), ms)
      }
    }

    const scheduleRealtimeRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        if (!aliveRef.current) return
        setRealtimeTick((n) => n + 1)
        void refresh()
      }, REALTIME_DEBOUNCE_MS)
    }

    setLoading(true)
    void refresh()
    startTimer()

    let channel: ReturnType<typeof supabase.channel> | null = null
    if (typeof supabase.channel === 'function') {
      try {
        let ch = supabase.channel('corner-live')
        for (const table of REALTIME_TABLES) {
          ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, scheduleRealtimeRefresh)
        }
        channel = ch.subscribe((status) => {
          if (!aliveRef.current) return
          const isUp = status === 'SUBSCRIBED'
          if (connectedRef.current !== isUp) {
            connectedRef.current = isUp
            setRealtimeConnected(isUp)
            startTimer()
          }
        })
      } catch {
        connectedRef.current = false
        setRealtimeConnected(false)
      }
    }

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
      if (debounceTimer !== null) window.clearTimeout(debounceTimer)
      document.removeEventListener('visibilitychange', onVisible)
      if (channel) {
        if (typeof supabase.removeChannel === 'function') {
          void supabase.removeChannel(channel)
        } else if (typeof channel.unsubscribe === 'function') {
          void channel.unsubscribe()
        }
      }
    }
  }, [meId, refresh])

  const value = useMemo(
    () => ({ data, loading, failed, realtimeConnected, realtimeTick, refresh }),
    [data, loading, failed, realtimeConnected, realtimeTick, refresh],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCornerData(): Value {
  return useContext(Ctx)
}
