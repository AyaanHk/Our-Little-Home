import { useEffect, useState } from 'react'

/**
 * S-08: Returns a Date that updates right on the next minute boundary
 * (pausing cleanly while the tab is hidden and resyncing on return).
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState<Date>(() => new Date())

  useEffect(() => {
    let timer: number | null = null

    const scheduleNext = () => {
      if (timer !== null) window.clearTimeout(timer)
      const ms = Date.now()
      const wait = Math.max(1000, 60_000 - (ms % 60_000) + 50)
      timer = window.setTimeout(() => {
        setNow(new Date())
        scheduleNext()
      }, wait)
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date())
        scheduleNext()
      } else if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    scheduleNext()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return now
}
