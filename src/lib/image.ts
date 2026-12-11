/**
 * Image helpers.
 *
 * SELFIES are never compressed or resized: prepareSelfie() returns the original file untouched
 * (only iPhone HEIC is converted, to a maximum-quality JPEG, because browsers cannot show HEIC).
 * Selfies live for 24 hours, so the storage budget stays tiny.
 *
 * EVERY OTHER photo (notes, corkboard, timeline, ...) still goes through compressImage().
 */

export class ImageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImageError'
  }
}

export const SELFIE_MAX_BYTES = 25 * 1024 * 1024
const SELFIE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function isHeic(file: File): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
}

/** Validates a selfie and returns the file to upload, with no compression and no resizing. */
export async function prepareSelfie(file: File): Promise<File> {
  if (file.size === 0) throw new ImageError('That file looks empty. Could you pick another photo?')
  if (file.size > SELFIE_MAX_BYTES) throw new ImageError('That photo is bigger than 25 MB. Could you pick a smaller one?')

  if (isHeic(file)) {
    const { default: heic2any } = await import('heic2any')
    let out: Blob | Blob[]
    try {
      out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 1 })
    } catch {
      throw new ImageError("We couldn't open that iPhone photo. Could you try taking it again?")
    }
    const blob = Array.isArray(out) ? out[0] : out
    const converted = new File([blob], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' })
    if (converted.size > SELFIE_MAX_BYTES) throw new ImageError('That photo is bigger than 25 MB. Could you pick a smaller one?')
    return converted
  }

  if (!SELFIE_TYPES.includes(file.type)) {
    throw new ImageError('Please pick a photo (JPEG, PNG, WebP or an iPhone photo).')
  }
  return file
}

/** Scales (w, h) down so the long edge is at most max. Never scales up. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height)
  if (long <= max) return { width, height }
  const scale = max / long
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** For all non-selfie photos: WebP, long edge at most 1600 px, aiming for under 300 KB. */
export async function compressImage(file: File, maxEdge = 1600, targetBytes = 300 * 1024): Promise<File> {
  if (!file.type.startsWith('image/')) throw new ImageError('Please pick a photo.')
  const source = isHeic(file) ? await prepareSelfie(file) : file
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ImageError("Your browser couldn't prepare that photo.")
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  let blob: Blob | null = null
  for (const quality of [0.82, 0.72, 0.62, 0.5]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob && blob.size <= targetBytes) break
  }
  if (!blob) throw new ImageError("Your browser couldn't prepare that photo.")
  return new File([blob], source.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' })
}
