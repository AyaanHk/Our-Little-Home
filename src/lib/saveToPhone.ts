/**
 * "Save to my phone" for selfies.
 *
 * Phones only allow the share sheet / download to be opened right after a tap, so the UI should call
 * fetchImageFile() as soon as the photo is on screen and then saveFileToPhone() inside the tap handler.
 * - Android: the share sheet or download puts the original file straight into the gallery/Downloads.
 * - iPhone: websites cannot write into Photos directly; the share sheet shows "Save Image".
 */

export type SaveResult = 'shared' | 'downloaded' | 'cancelled'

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
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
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
