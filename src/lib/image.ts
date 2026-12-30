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
export const SELFIE_MAX_EDGE = 2048
const SELFIE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function isHeic(file: File): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
}

/**
 * S-16 / D-3: Validates a selfie, converts HEIC if needed, ALWAYS redraws onto a canvas
 * to strip EXIF/GPS location data, and caps the long side at 2,048 px at high quality (0.90).
 */
export async function prepareSelfie(file: File): Promise<File> {
  if (file.size === 0) throw new ImageError('That file looks empty. Could you pick another photo?')
  if (file.size > SELFIE_MAX_BYTES) throw new ImageError('That photo is bigger than 25 MB. Could you pick a smaller one?')

  let source: File = file
  if (isHeic(file)) {
    // K-09: Try native decode first (Safari opens HEIC directly, skipping the 1.35 MB heic2any chunk).
    let nativeOk = false
    if (typeof createImageBitmap === 'function') {
      try {
        const probe = await createImageBitmap(file)
        probe.close()
        nativeOk = true
      } catch {
        nativeOk = false
      }
    }
    if (!nativeOk) {
      const { default: heic2any } = await import('heic2any')
      let out: Blob | Blob[]
      try {
        out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 })
      } catch {
        throw new ImageError("We couldn't open that iPhone photo. Could you try taking it again?")
      }
      const blob = Array.isArray(out) ? out[0] : out
      source = new File([blob], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' })
      if (source.size > SELFIE_MAX_BYTES) throw new ImageError('That photo is bigger than 25 MB. Could you pick a smaller one?')
    }
  } else if (!SELFIE_TYPES.includes(file.type)) {
    throw new ImageError('Please pick a photo (JPEG, PNG, WebP or an iPhone photo).')
  }

  // Always re-encode through canvas to strip EXIF/GPS metadata & cap at 2048px long edge.
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new ImageError("Your browser couldn't safely prepare that photo.")
  }
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  const { width, height } = fitWithin(bitmap.width, bitmap.height, SELFIE_MAX_EDGE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new ImageError("Your browser couldn't prepare that photo.")
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.9)
  if (!blob) throw new ImageError("Your browser couldn't prepare that photo.")
  return new File([blob], source.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

/** Scales (w, h) down so the long edge is at most max. Never scales up. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height)
  if (long <= max) return { width, height }
  const scale = max / long
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export function isPhotoFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)
}

export function imageExtensionFor(file: File): 'webp' | 'jpg' | 'png' {
  const t = file.type.toLowerCase()
  if (t === 'image/jpeg' || t === 'image/jpg') return 'jpg'
  if (t === 'image/png') return 'png'
  if (/\.jpe?g$/i.test(file.name)) return 'jpg'
  if (/\.png$/i.test(file.name)) return 'png'
  return 'webp'
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality))
}

/**
 * For all non-selfie photos: long edge at most 1600 px, aiming for under 300 KB.
 * Prefers WebP, and falls back to JPEG when Safari/iOS silently returns PNG for WebP requests (C6).
 */
export async function compressImage(file: File, maxEdge = 1600, targetBytes = 300 * 1024): Promise<File> {
  if (!isPhotoFile(file)) throw new ImageError('Please pick a photo.')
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
  let mime = 'image/webp'
  for (const quality of [0.82, 0.72, 0.62, 0.5]) {
    blob = await canvasToBlob(canvas, mime, quality)
    // Safari cannot encode WebP from canvas and silently returns image/png; switch immediately to JPEG.
    if (blob && mime === 'image/webp' && blob.type !== 'image/webp') {
      mime = 'image/jpeg'
      blob = await canvasToBlob(canvas, mime, quality)
    }
    if (blob && blob.size <= targetBytes) break
  }
  if (!blob) throw new ImageError("Your browser couldn't prepare that photo.")
  const realType = blob.type === 'image/jpeg' || blob.type === 'image/png' || blob.type === 'image/webp' ? blob.type : mime
  const ext = realType === 'image/jpeg' ? 'jpg' : realType === 'image/png' ? 'png' : 'webp'
  return new File([blob], source.name.replace(/\.[^.]+$/, '') + `.${ext}`, { type: realType })
}

export const AVATAR_SIZE_PX = 192
export const AVATAR_TARGET_BYTES = 25 * 1024
export const AVATAR_MAX_ZOOM = 10

export interface AvatarCropInput {
  /** Horizontal pan offset from center in [-1, 1]. -1 = left edge, 1 = right edge. */
  panX: number
  /** Vertical pan offset from center in [-1, 1]. -1 = top edge, 1 = bottom edge. */
  panY: number
  /** Zoom factor in [1, 10]. 1 = largest centered square that fits the image. */
  zoom: number
}

export interface CropRect {
  sx: number
  sy: number
  sw: number
  sh: number
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

/**
 * Computes a square crop rectangle strictly inside `(imgWidth, imgHeight)` for any aspect ratio.
 */
export function computeCropRect(
  imgWidth: number,
  imgHeight: number,
  panX: number,
  panY: number,
  zoom: number,
): CropRect {
  const w = Math.max(1, imgWidth)
  const h = Math.max(1, imgHeight)
  const z = clamp(Number.isFinite(zoom) ? zoom : 1, 1, AVATAR_MAX_ZOOM)
  const side = Math.min(w, h) / z
  const maxOffsetX = Math.max(0, w - side)
  const maxOffsetY = Math.max(0, h - side)
  const px = clamp(Number.isFinite(panX) ? panX : 0, -1, 1)
  const py = clamp(Number.isFinite(panY) ? panY : 0, -1, 1)
  const sx = (maxOffsetX / 2) * (1 + px)
  const sy = (maxOffsetY / 2) * (1 + py)
  return { sx, sy, sw: side, sh: side }
}

/**
 * Crops the user-selected region into a crisp 192x192 square avatar and compresses aggressively
 * toward <= 25 KB (WebP with automatic JPEG fallback for Safari/iOS).
 */
export async function cropAndCompressAvatar(file: File, crop: AvatarCropInput): Promise<File> {
  if (!isPhotoFile(file)) throw new ImageError('Please pick a photo.')
  const source = isHeic(file) ? await prepareSelfie(file) : file
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  const rect = computeCropRect(bitmap.width, bitmap.height, crop.panX, crop.panY, crop.zoom)

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE_PX
  canvas.height = AVATAR_SIZE_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new ImageError("Your browser couldn't prepare that photo.")
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX)
  bitmap.close()

  let blob: Blob | null = null
  let mime = 'image/webp'
  for (const quality of [0.78, 0.68, 0.58, 0.48, 0.4]) {
    blob = await canvasToBlob(canvas, mime, quality)
    if (blob && mime === 'image/webp' && blob.type !== 'image/webp') {
      mime = 'image/jpeg'
      blob = await canvasToBlob(canvas, mime, quality)
    }
    if (blob && blob.size <= AVATAR_TARGET_BYTES) break
  }
  if (!blob) throw new ImageError("Your browser couldn't prepare that photo.")
  const realType = blob.type === 'image/jpeg' || blob.type === 'image/png' || blob.type === 'image/webp' ? blob.type : mime
  const ext = realType === 'image/jpeg' ? 'jpg' : realType === 'image/png' ? 'png' : 'webp'
  return new File([blob], `avatar.${ext}`, { type: realType })
}
