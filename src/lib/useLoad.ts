import { useCallback, useEffect, useRef, useState } from 'react'

export interface LoadState<T> {
  data: T | null
  loading: boolean
  failed: boolean
  reload: () => Promise<void>
}

/** Loads async data on mount/key change, polls only while visible, and keeps existing data on refresh failures. */
export function useLoad<T>(fetcher: () => Promise<T>, key: string, pollMs?: number): LoadState<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  const aliveRef = useRef(true)
  const seqRef = useRef(0)

  const run = useCallback(async (showLoading: boolean) => {
    const seq = ++seqRef.current
    if (showLoading) setLoading(true)
    try {
      const result = await fetcherRef.current()
      if (!aliveRef.current || seq !== seqRef.current) return
      setData(result)
      setFailed(false)
      setLoading(false)
    } catch {
      if (!aliveRef.current || seq !== seqRef.current) return
      // Keep any previously loaded data intact so transient poll failures do not wipe the screen.
      setFailed(true)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    let timer: number | null = null

    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }
    const startTimer = () => {
      if (pollMs && pollMs > 0 && timer === null && document.visibilityState === 'visible') {
        timer = window.setInterval(() => void run(false), pollMs)
      }
    }

    void run(true)
    startTimer()

    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        stopTimer()
      } else if (document.visibilityState === 'visible') {
        void run(false)
        startTimer()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      aliveRef.current = false
      stopTimer()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [key, pollMs, run])

  const reload = useCallback(() => run(false), [run])

  return { data, loading, failed, reload }
}
