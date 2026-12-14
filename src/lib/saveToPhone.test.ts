import { vi } from 'vitest'
import { saveFileToPhone, selfieFilename } from './saveToPhone'

const photo = () => new File([new Uint8Array(5)], 'x.jpg', { type: 'image/jpeg' })
const originalUA = navigator.userAgent
const originalTouchPoints = navigator.maxTouchPoints

function setPlatform(userAgent: string, maxTouchPoints = 0) {
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true })
  Object.defineProperty(navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
}

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
  setPlatform(originalUA, originalTouchPoints)
})

describe('saveFileToPhone', () => {
  it('downloads directly on desktop even when navigator.share is supported (e.g. Windows 11 Chrome/Edge)', async () => {
    setPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', 0)
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    expect(await saveFileToPhone(photo())).toBe('downloaded')
    expect(share).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalledOnce()
  })

  it('downloads directly on Android even when navigator.share is supported', async () => {
    setPlatform('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36', 5)
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    expect(await saveFileToPhone(photo())).toBe('downloaded')
    expect(share).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalledOnce()
  })

  it('uses the share sheet on iPhone and iPadOS when files can be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })

    setPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 5)
    expect(await saveFileToPhone(photo())).toBe('shared')

    setPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5)
    expect(await saveFileToPhone(photo())).toBe('shared')
    expect(share).toHaveBeenCalledTimes(2)
  })

  it('reports cancelled when the iOS share sheet is dismissed', async () => {
    setPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 5)
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')), configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    expect(await saveFileToPhone(photo())).toBe('cancelled')
  })

  it('falls back to a normal download without share support', async () => {
    setPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 5)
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
