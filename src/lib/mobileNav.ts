export const DEFAULT_MOBILE_SLOTS = ['today', 'reach-out', 'memories'] as const

const STORAGE_PREFIX = 'olc-mobile-nav|'
const listeners = new Set<() => void>()

/** Returns the 3 customizable middle bottom-bar module IDs for this user (UI-08). */
export function loadMobileNavSlots(userId?: string | null): string[] {
  if (!userId || typeof localStorage === 'undefined') return [...DEFAULT_MOBILE_SLOTS]
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`)
    if (!raw) return [...DEFAULT_MOBILE_SLOTS]
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((x) => typeof x === 'string')) {
      return parsed
    }
  } catch {
    // ignore
  }
  return [...DEFAULT_MOBILE_SLOTS]
}

export function saveMobileNavSlots(userId: string, slots: string[]): void {
  if (!userId || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(slots.slice(0, 3)))
  } catch {
    // ignore
  }
  for (const listener of listeners) listener()
}

export function subscribeMobileNavSlots(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith(STORAGE_PREFIX)) listener()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}
