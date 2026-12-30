/**
 * Simple client-side push notification throttle to prevent alert spam during
 * rapid play/check-in sessions (C-13).
 */
export function shouldSendThrottledPush(key: string, cooldownMs: number, nowMs: number = Date.now()): boolean {
  if (typeof localStorage === 'undefined') return true
  const storageKey = `olc-push-throttle|${key}`
  try {
    const prev = Number(localStorage.getItem(storageKey) ?? 0)
    if (Number.isFinite(prev) && prev > 0 && nowMs - prev < cooldownMs) {
      return false
    }
    localStorage.setItem(storageKey, String(nowMs))
    return true
  } catch {
    return true
  }
}

export const QUIZ_PUSH_COOLDOWN_MS = 10 * 60 * 1000
export const CHECKIN_PUSH_COOLDOWN_MS = 60 * 60 * 1000
