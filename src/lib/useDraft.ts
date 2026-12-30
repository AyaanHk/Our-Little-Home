import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../app/AuthProvider'

export const DRAFT_KEY_PREFIX = 'olc-draft|'

interface StoredDraft<T> {
  value: T
  savedAt: string
}

function draftKey(userId: string, surface: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}|${surface}`
}

/** Removes all persisted text drafts for a given user on sign-out (C-05). */
export function clearAllUserDrafts(userId?: string | null): void {
  if (!userId || typeof localStorage === 'undefined') return
  const prefix = `${DRAFT_KEY_PREFIX}${userId}|`
  try {
    const toRemove: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith(prefix)) toRemove.push(key)
    }
    for (const key of toRemove) localStorage.removeItem(key)
  } catch {
    // ignore storage errors
  }
}

function isEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined) return true
  if (typeof val === 'string') return val.trim().length === 0
  if (typeof val === 'object') {
    const values = Object.values(val as Record<string, unknown>)
    return values.every((v) =>
      v === null || v === undefined || v === false || (typeof v === 'string' && v.trim().length === 0),
    )
  }
  return false
}

/**
 * Persistent localStorage draft hook for long writing surfaces (C-05).
 * Saves 400 ms after typing stops and immediately on `pagehide` / `visibilitychange`.
 * Returns `[value, setValue, clear, restoredAt]`.
 */
export function useDraft<T>(
  surface: string,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void, () => void, string | null] {
  const { profile } = useAuth()
  const userId = profile?.id ?? ''
  const key = userId ? draftKey(userId, surface) : ''

  const [restoredAt, setRestoredAt] = useState<string | null>(() => {
    if (!key || typeof localStorage === 'undefined') return null
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return null
      const parsed = JSON.parse(raw) as StoredDraft<T>
      if (parsed && !isEmptyValue(parsed.value)) return parsed.savedAt ?? new Date().toISOString()
      return null
    } catch {
      return null
    }
  })

  const [value, setValueState] = useState<T>(() => {
    if (!key || typeof localStorage === 'undefined') return initial
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return initial
      const parsed = JSON.parse(raw) as StoredDraft<T>
      if (parsed && !isEmptyValue(parsed.value)) return parsed.value
      return initial
    } catch {
      return initial
    }
  })

  const latestRef = useRef<T>(value)
  const keyRef = useRef(key)
  const timerRef = useRef<number | null>(null)
  const dirtyRef = useRef(false)
  latestRef.current = value
  keyRef.current = key

  const flush = useCallback(() => {
    const k = keyRef.current
    if (!k || typeof localStorage === 'undefined' || !dirtyRef.current) return
    dirtyRef.current = false
    try {
      const v = latestRef.current
      if (isEmptyValue(v)) {
        localStorage.removeItem(k)
      } else {
        const payload: StoredDraft<T> = { value: v, savedAt: new Date().toISOString() }
        localStorage.setItem(k, JSON.stringify(payload))
      }
    } catch {
      // ignore storage quota errors
    }
  }, [])

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValueState((prev) => {
        const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
        latestRef.current = resolved
        dirtyRef.current = true
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          flush()
        }, 400)
        return resolved
      })
    },
    [flush],
  )

  const clear = useCallback(() => {
    dirtyRef.current = false
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    latestRef.current = initial
    setValueState(initial)
    setRestoredAt(null)
    if (keyRef.current && typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(keyRef.current)
      } catch {
        // ignore
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface, userId])

  useEffect(() => {
    const onFlush = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      flush()
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') onFlush()
    }
    window.addEventListener('pagehide', onFlush)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      onFlush()
      window.removeEventListener('pagehide', onFlush)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [flush])

  return [value, setValue, clear, restoredAt]
}
