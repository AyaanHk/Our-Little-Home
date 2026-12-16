import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Sheet } from '../components/Sheet'
import { lockBodyScroll } from './scrollLock'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('lockBodyScroll', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('locks html and body scroll, preserves scrollY, and restores styles on release', () => {
    Object.defineProperty(window, 'scrollY', { value: 240, configurable: true })
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)

    const release = lockBodyScroll()
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overscrollBehavior).toBe('none')
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.body.style.overscrollBehavior).toBe('none')
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.top).toBe('-240px')

    release()
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('')
    expect(document.body.style.position).toBe('')
    expect(document.body.style.top).toBe('')
    expect(scrollToSpy).toHaveBeenCalledWith(0, 240)
  })

  it('keeps scroll locked across stacked modals until the last lock releases and is idempotent', () => {
    const releaseOuter = lockBodyScroll()
    const releaseInner = lockBodyScroll()

    releaseInner()
    releaseInner() // calling twice is a no-op
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.body.style.position).toBe('fixed')

    releaseOuter()
    expect(document.body.style.overflow).toBe('')
    expect(document.body.style.position).toBe('')
  })

  it('locks background scrolling while Sheet is open and applies overscroll containment', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(
          <Sheet open onClose={() => undefined} title="Test sheet">
            <p>Content</p>
          </Sheet>,
        )
      })

      expect(document.documentElement.style.overflow).toBe('hidden')
      expect(document.body.style.position).toBe('fixed')
      const dialog = document.body.querySelector('[role="dialog"]')
      expect(dialog?.className).toContain('overscroll-contain')
      expect(dialog?.parentElement?.className).toContain('overscroll-none')

      await act(async () => {
        root.render(
          <Sheet open={false} onClose={() => undefined} title="Test sheet">
            <p>Content</p>
          </Sheet>,
        )
      })

      expect(document.documentElement.style.overflow).toBe('')
      expect(document.body.style.position).toBe('')
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })
})
