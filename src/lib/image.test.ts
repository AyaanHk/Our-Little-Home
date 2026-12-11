import { vi } from 'vitest'
import { fitWithin, ImageError, prepareSelfie, SELFIE_MAX_BYTES } from './image'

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
