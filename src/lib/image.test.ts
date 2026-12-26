import { vi } from 'vitest'
import { compressImage, fitWithin, imageExtensionFor, ImageError, isPhotoFile, prepareSelfie, SELFIE_MAX_BYTES } from './image'

vi.mock('heic2any', () => ({
  default: vi.fn(async () => new Blob(['converted'], { type: 'image/jpeg' })),
}))

const file = (name: string, type: string, bytes = 10) => new File([new Uint8Array(bytes)], name, { type })

describe('prepareSelfie (no compression)', () => {
  it('returns the very same file for JPEG, PNG and WebP', async () => {
    for (const [n, t] of [['a.jpg', 'image/jpeg'], ['b.png', 'image/png'], ['c.webp', 'image/webp']]) {
      const f = file(n, t, 4_000_000)
      expect(await prepareSelfie(f)).toBe(f)
    }
  })
  it('converts iPhone HEIC to a JPEG', async () => {
    const out = await prepareSelfie(file('IMG_0001.HEIC', 'image/heic'))
    expect(out.type).toBe('image/jpeg')
    expect(out.name).toBe('IMG_0001.jpg')
  })
  it('recognises HEIC by file name when the type is empty', async () => {
    const out = await prepareSelfie(file('IMG_0002.heif', ''))
    expect(out.type).toBe('image/jpeg')
  })
  it('rejects non-image files with a friendly message', async () => {
    await expect(prepareSelfie(file('notes.pdf', 'application/pdf'))).rejects.toThrow(ImageError)
  })
  it('rejects empty and very large files', async () => {
    await expect(prepareSelfie(file('a.jpg', 'image/jpeg', 0))).rejects.toThrow(/empty/)
    await expect(prepareSelfie(file('a.jpg', 'image/jpeg', SELFIE_MAX_BYTES + 1))).rejects.toThrow(/25 MB/)
  })
})

describe('fitWithin', () => {
  it('scales the long edge down to the limit', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 })
  })
  it('never scales up', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 })
  })
})

describe('photo helpers and C6 Safari WebP->PNG fallback', () => {
  it('detects photo files and chooses real extensions', () => {
    expect(isPhotoFile(file('a.jpg', 'image/jpeg'))).toBe(true)
    expect(isPhotoFile(file('IMG.HEIC', ''))).toBe(true)
    expect(isPhotoFile(file('doc.pdf', 'application/pdf'))).toBe(false)
    expect(imageExtensionFor(file('a.jpg', 'image/jpeg'))).toBe('jpg')
    expect(imageExtensionFor(file('b.png', 'image/png'))).toBe('png')
    expect(imageExtensionFor(file('c.webp', 'image/webp'))).toBe('webp')
  })

  it('switches immediately to JPEG when canvas.toBlob returns PNG for WebP (C6)', async () => {
    const requestedMimes: string[] = []
    const origCreateImageBitmap = globalThis.createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob

    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1200,
      height: 800,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string) {
      requestedMimes.push(type ?? '')
      if (type === 'image/webp') {
        cb(new Blob(['png'], { type: 'image/png' }))
      } else {
        cb(new Blob(['jpg'], { type: 'image/jpeg' }))
      }
    }

    try {
      const out = await compressImage(file('holiday.png', 'image/png', 1000))
      expect(requestedMimes[0]).toBe('image/webp')
      expect(requestedMimes[1]).toBe('image/jpeg')
      expect(out.type).toBe('image/jpeg')
      expect(out.name).toBe('holiday.jpg')
    } finally {
      globalThis.createImageBitmap = origCreateImageBitmap
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })
})
