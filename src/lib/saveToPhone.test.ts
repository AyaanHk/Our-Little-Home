import { vi } from 'vitest'
import { saveFileToPhone, selfieFilename } from './saveToPhone'

const photo = () => new File([new Uint8Array(5)], 'x.jpg', { type: 'image/jpeg' })

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
})

describe('saveFileToPhone', () => {
  it('uses the share sheet when files can be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    expect(await saveFileToPhone(photo())).toBe('shared')
    expect(share).toHaveBeenCalledOnce()
  })
  it('reports cancelled when the share sheet is dismissed', async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')), configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    expect(await saveFileToPhone(photo())).toBe('cancelled')
  })
  it('falls back to a normal download without share support', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    expect(await saveFileToPhone(photo())).toBe('downloaded')
    expect(click).toHaveBeenCalledOnce()
  })
})

describe('selfieFilename', () => {
  it('builds a tidy file name', () => {
    expect(selfieFilename('2026-12-10', 'Sunny ☀️', 'image/jpeg')).toBe('our-corner-2026-12-10-sunny.jpg')
    expect(selfieFilename('2026-12-10', '!!!', 'image/png')).toBe('our-corner-2026-12-10-us.png')
  })
})
