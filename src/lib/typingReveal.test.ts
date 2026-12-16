import { initTypingReveal, isElementOutsideView, isTextEntryElement } from './typingReveal'

describe('typingReveal global typing scroll-into-view', () => {
  let cleanup: (() => void) | null = null
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 })
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: false })),
    })
    cleanup = initTypingReveal()
  })

  afterEach(() => {
    cleanup?.()
    cleanup = null
    container.remove()
    vi.restoreAllMocks()
  })

  it('recognizes editable text inputs and textareas while ignoring checkboxes and disabled fields', () => {
    const text = document.createElement('input')
    text.type = 'text'
    const ta = document.createElement('textarea')
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    const disabled = document.createElement('input')
    disabled.type = 'text'
    disabled.disabled = true

    expect(isTextEntryElement(text)).toBe(true)
    expect(isTextEntryElement(ta)).toBe(true)
    expect(isTextEntryElement(cb)).toBe(false)
    expect(isTextEntryElement(disabled)).toBe(false)
    expect(isTextEntryElement(null)).toBe(false)
  })

  it('scrolls a clipped input back into view on typing, ignores already-visible inputs and non-typing keys', () => {
    const input = document.createElement('input')
    input.type = 'text'
    container.appendChild(input)

    const scrollSpy = vi.fn()
    input.scrollIntoView = scrollSpy

    // Case 1: Input is completely visible inside 0..600 -> typing must NOT jump
    input.getBoundingClientRect = () =>
      ({ top: 100, bottom: 148, left: 0, right: 200, width: 200, height: 48, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect
    expect(isElementOutsideView(input)).toBe(false)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(scrollSpy).not.toHaveBeenCalled()

    // Case 2: Input scrolled below the visible viewport (top 720..768) -> non-typing keys still ignored
    input.getBoundingClientRect = () =>
      ({ top: 720, bottom: 768, left: 0, right: 200, width: 200, height: 48, x: 0, y: 720, toJSON: () => ({}) }) as DOMRect
    expect(isElementOutsideView(input)).toBe(true)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(scrollSpy).not.toHaveBeenCalled()

    // Case 3: Printable key or input event while clipped -> smoothly scrolls back into view
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' })
  })

  it('reveals an enclosing [data-typing-box] container when it fits in the viewport', () => {
    const box = document.createElement('div')
    box.setAttribute('data-typing-box', 'true')
    const ta = document.createElement('textarea')
    box.appendChild(ta)
    container.appendChild(box)

    const boxSpy = vi.fn()
    const taSpy = vi.fn()
    box.scrollIntoView = boxSpy
    ta.scrollIntoView = taSpy

    // Box is 220px tall (fits in 600px viewport) but scrolled below fold
    box.getBoundingClientRect = () =>
      ({ top: 520, bottom: 740, left: 0, right: 320, width: 320, height: 220, x: 0, y: 520, toJSON: () => ({}) }) as DOMRect
    ta.getBoundingClientRect = () =>
      ({ top: 550, bottom: 710, left: 0, right: 300, width: 300, height: 160, x: 0, y: 550, toJSON: () => ({}) }) as DOMRect

    ta.dispatchEvent(new Event('input', { bubbles: true }))
    expect(boxSpy).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    expect(taSpy).not.toHaveBeenCalled()
  })
})
