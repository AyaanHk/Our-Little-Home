import { useCallback, useEffect, useRef, useState } from 'react'

export interface LoadState<T> {
  data: T | null
  loading: boolean
  failed: boolean
  reload: () => Promise<void>
}

/** Loads async data on mount/key change, polls optionally, and refreshes when the tab regains focus. */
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
      setFailed(true)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void run(true)
    const timer = pollMs && pollMs > 0 ? window.setInterval(() => void run(false), pollMs) : null
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      aliveRef.current = false
      if (timer !== null) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [key, pollMs, run])

  const reload = useCallback(() => run(false), [run])

  return { data, loading, failed, reload }
}
