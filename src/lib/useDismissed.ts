import { useCallback, useEffect, useState } from 'react'

/**
 * K-03: Shared dismiss persistence helper across Home/banner cards.
 */
export function readDismissed(key: string): boolean {
  if (typeof window === 'undefined' || !key) return false
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

export function writeDismissed(key: string, dismissed = true): void {
  if (typeof window === 'undefined' || !key) return
  try {
    if (dismissed) window.localStorage.setItem(key, '1')
    else window.localStorage.removeItem(key)
  } catch {
    // ignore storage errors
  }
}

export function useDismissed(key: string): [boolean, () => void, () => void] {
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed(key))

  useEffect(() => {
    setDismissed(readDismissed(key))
  }, [key])

  const dismiss = useCallback(() => {
    writeDismissed(key, true)
    setDismissed(true)
  }, [key])

  const reset = useCallback(() => {
    writeDismissed(key, false)
    setDismissed(false)
  }, [key])

  return [dismissed, dismiss, reset]
}
