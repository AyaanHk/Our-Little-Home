export interface ExpiryInfo {
  label: string
  expired: boolean
  /** True in the last two hours, so the UI can gently nudge people to save. */
  urgent: boolean
}

/** Friendly countdown for a selfie's 24-hour life. */
export function expiryInfo(expiresAt: string | Date, now: Date = new Date()): ExpiryInfo {
  const ms = new Date(expiresAt).getTime() - now.getTime()
  if (ms <= 0) return { label: 'This photo has floated away', expired: true, urgent: false }
  const totalMinutes = Math.ceil(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const urgent = totalMinutes <= 120
  if (hours === 0) return { label: `disappears in ${minutes}m`, expired: false, urgent }
  if (hours < 3 && minutes > 0) return { label: `disappears in ${hours}h ${minutes}m`, expired: false, urgent }
  return { label: `disappears in ${hours}h`, expired: false, urgent }
}
