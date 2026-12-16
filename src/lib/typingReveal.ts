const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'email', 'password', 'url', 'tel', 'number'])

/** Returns true for editable text inputs and textareas where typing happens. */
export function isTextEntryElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly
  }
  if (el instanceof HTMLInputElement) {
    return !el.disabled && !el.readOnly && TEXT_INPUT_TYPES.has((el.type || '').toLowerCase())
  }
  return false
}

function getVisibleBounds(el: HTMLElement): { top: number; bottom: number; height: number } {
  let parent = el.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent)
    const overflowY = style.overflowY
    if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight + 1) {
      const pRect = parent.getBoundingClientRect()
      return { top: pRect.top, bottom: pRect.bottom, height: pRect.height }
    }
    parent = parent.parentElement
  }

  const vv = typeof window !== 'undefined' ? window.visualViewport : null
  if (vv && vv.height > 0) {
    return { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, height: vv.height }
  }
  const h = typeof window !== 'undefined' ? window.innerHeight : 0
  return { top: 0, bottom: h, height: h }
}

/** Returns true if `el` is partially or completely clipped outside its visible scroll container / viewport. */
export function isElementOutsideView(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect()
  if (rect.height === 0 && rect.width === 0) return false
  const bounds = getVisibleBounds(el)
  if (bounds.height <= 0) return false
  return rect.top < bounds.top + 4 || rect.bottom > bounds.bottom - 4
}

function isTypingKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter') return true
  return e.key.length === 1
}

/**
 * Globally ensures that whenever the user types in any text input or textarea
 * (on mobile or desktop) after scrolling away, the active field (or its enclosing
 * `[data-typing-box]`) smoothly scrolls back into view if clipped.
 * Does nothing when the field is already completely visible.
 */
export function initTypingReveal(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => undefined
  }

  let lastScrollAt = 0

  const maybeReveal = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null
    if (!isTextEntryElement(el)) return

    const now = Date.now()
    if (now - lastScrollAt < 150) return

    const box = el.closest<HTMLElement>('[data-typing-box]')
    const bounds = getVisibleBounds(el)
    let revealEl: HTMLElement = el
    if (box) {
      const boxRect = box.getBoundingClientRect()
      // Only target the enclosing box if it fits inside the visible viewport; otherwise target the input itself.
      if (boxRect.height > 0 && bounds.height > 0 && boxRect.height <= bounds.height) {
        revealEl = box
      }
    }

    if (!isElementOutsideView(revealEl)) return
    if (typeof revealEl.scrollIntoView !== 'function') return

    lastScrollAt = now
    const reducedMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const block: ScrollLogicalPosition = revealEl === box ? 'start' : 'nearest'
    revealEl.scrollIntoView({ block, behavior: reducedMotion ? 'auto' : 'smooth' })
  }

  const onInput = (e: Event) => {
    maybeReveal(e.target)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isTypingKey(e)) return
    maybeReveal(e.target)
  }

  document.addEventListener('input', onInput, true)
  document.addEventListener('keydown', onKeyDown, true)

  return () => {
    document.removeEventListener('input', onInput, true)
    document.removeEventListener('keydown', onKeyDown, true)
  }
}
