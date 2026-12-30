import { vi } from 'vitest'
import {
  AVATAR_MAX_ZOOM,
  AVATAR_SIZE_PX,
  compressImage,
  computeCropRect,
  cropAndCompressAvatar,
  fitWithin,
  imageExtensionFor,
  ImageError,
  isPhotoFile,
  prepareSelfie,
  SELFIE_MAX_BYTES,
} from './image'

vi.mock('heic2any', () => ({
  default: vi.fn(async () => new Blob(['converted'], { type: 'image/jpeg' })),
}))

const file = (name: string, type: string, bytes = 10) => new File([new Uint8Array(bytes)], name, { type })

describe('prepareSelfie (EXIF strip + 2048px cap, S-16 / D-3)', () => {
  const mockCanvas = (w = 3000, h = 2000) => {
    const origCreateImageBitmap = globalThis.createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    const drawImage = vi.fn()
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: w,
      height: h,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage,
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
      cb(new Blob(['stripped'], { type: 'image/jpeg' }))
    }
    return {
      drawImage,
      restore: () => {
        globalThis.createImageBitmap = origCreateImageBitmap
        HTMLCanvasElement.prototype.getContext = origGetContext
        HTMLCanvasElement.prototype.toBlob = origToBlob
      },
    }
  }

  it('re-encodes JPEG, PNG and WebP through canvas to strip metadata and cap at 2048px', async () => {
    const m = mockCanvas(4000, 3000)
    try {
      for (const [n, t] of [['a.jpg', 'image/jpeg'], ['b.png', 'image/png'], ['c.webp', 'image/webp']]) {
        const f = file(n, t, 4_000_000)
        const out = await prepareSelfie(f)
        expect(out).not.toBe(f)
        expect(out.type).toBe('image/jpeg')
      }
      expect(m.drawImage).toHaveBeenCalledTimes(3)
    } finally {
      m.restore()
    }
  })
  it('converts iPhone HEIC to a metadata-stripped JPEG', async () => {
    const m = mockCanvas(1200, 1600)
    try {
      const out = await prepareSelfie(file('IMG_0001.HEIC', 'image/heic'))
      expect(out.type).toBe('image/jpeg')
      expect(out.name).toBe('IMG_0001.jpg')
    } finally {
      m.restore()
    }
  })
  it('recognises HEIC by file name when the type is empty', async () => {
    const m = mockCanvas(1200, 1600)
    try {
      const out = await prepareSelfie(file('IMG_0002.heif', ''))
      expect(out.type).toBe('image/jpeg')
    } finally {
      m.restore()
    }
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

describe('avatar crop & ultra-compact compression', () => {
  it('computes a square crop strictly inside wide, tall, zoomed, and edge-clamped images', () => {
    expect(computeCropRect(2000, 1000, 0, 0, 1)).toEqual({ sx: 500, sy: 0, sw: 1000, sh: 1000 })
    expect(computeCropRect(2000, 1000, -1, 0, 1)).toEqual({ sx: 0, sy: 0, sw: 1000, sh: 1000 })
    expect(computeCropRect(2000, 1000, 5, 0, 1)).toEqual({ sx: 1000, sy: 0, sw: 1000, sh: 1000 })
    expect(computeCropRect(1000, 2000, 0, 0, 2)).toEqual({ sx: 250, sy: 750, sw: 500, sh: 500 })
    expect(computeCropRect(1000, 2000, 0, 0, AVATAR_MAX_ZOOM)).toEqual({ sx: 450, sy: 950, sw: 100, sh: 100 })
    expect(computeCropRect(1000, 2000, 0, 0, 25)).toEqual({ sx: 450, sy: 950, sw: 100, sh: 100 })
  })

  it('crops to 192x192 and compresses to compact WebP', async () => {
    const drawImage = vi.fn()
    const origCreateImageBitmap = globalThis.createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob

    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 2400,
      height: 1200,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string) {
      if (type === 'image/webp') cb(new Blob(['webp'], { type: 'image/webp' }))
      else cb(new Blob(['jpg'], { type: 'image/jpeg' }))
    }

    try {
      const out = await cropAndCompressAvatar(file('portrait.png', 'image/png', 2000), { panX: -1, panY: 0, zoom: 1 })
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1200, 1200, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX)
      expect(out.type).toBe('image/webp')
      expect(out.name).toBe('avatar.webp')
    } finally {
      globalThis.createImageBitmap = origCreateImageBitmap
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })
})
