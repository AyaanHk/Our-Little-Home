/**
 * Save a photo to the user's device.
 *
 * Phones only allow the share sheet / download to be opened right after a tap, so the UI should call
 * fetchImageFile() as soon as the photo is on screen and then saveFileToPhone() inside the tap handler.
 * - Desktop (Windows/macOS/Linux): always triggers a direct browser download into Downloads.
 * - Android: triggers a direct browser download straight into Downloads (and Gallery).
 * - iPhone/iPad: websites cannot write into Apple Photos directly; uses the iOS Share Sheet ("Save Image")
 *   when available, falling back to a normal browser download into Files -> Downloads.
 */

export type SaveResult = 'shared' | 'downloaded' | 'cancelled'

export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  // iPadOS 13+ desktop-class Safari reports Macintosh with touch points.
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1
}

export async function fetchImageFile(url: string, filename: string): Promise<File> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('That photo is no longer available.')
  const blob = await res.blob()
  return new File([blob], filename, { type: blob.type || 'image/jpeg' })
}

export function selfieFilename(day: string, who: string, mime: string): string {
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg'
  const safe = who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'us'
  return `our-corner-${day}-${safe}.${ext}`
}

export async function saveFileToPhone(file: File): Promise<SaveResult> {
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
  if (isAppleMobile() && typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
      // Any other share problem: fall back to a normal download below.
    }
  }
  const href = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = href
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 10_000)
  return 'downloaded'
}
