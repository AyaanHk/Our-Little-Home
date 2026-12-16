import { scrollPanelIntoView } from './scrollIntoView'

describe('scrollPanelIntoView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('calls scrollIntoView with nearest + smooth on the next animation frame and supports cancellation', () => {
    const el = document.createElement('div')
    const spy = vi.fn()
    el.scrollIntoView = spy

    const callbacks: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb)
      return callbacks.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: false })),
    })

    // Normal call runs on animation frame
    scrollPanelIntoView(el)
    expect(spy).not.toHaveBeenCalled()
    callbacks[0](0)
    expect(spy).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' })

    // Cancelled call does not fire
    spy.mockClear()
    const cancel = scrollPanelIntoView(el, 'start')
    cancel()
    callbacks[1](0)
    expect(spy).not.toHaveBeenCalled()
  })

  it('uses auto behavior when prefers-reduced-motion is enabled and ignores null elements', () => {
    expect(() => scrollPanelIntoView(null)).not.toThrow()

    const el = document.createElement('div')
    const spy = vi.fn()
    el.scrollIntoView = spy

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    })

    scrollPanelIntoView(el)
    expect(spy).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' })
  })
})
