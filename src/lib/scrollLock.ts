interface SavedStyles {
  htmlOverflow: string
  htmlOverscroll: string
  bodyOverflow: string
  bodyOverscroll: string
  bodyPosition: string
  bodyTop: string
  bodyLeft: string
  bodyRight: string
  bodyWidth: string
  bodyPaddingRight: string
}

let lockCount = 0
let savedScrollY = 0
let savedStyles: SavedStyles | null = null

/**
 * Reference-counted page scroll lock for modals (`Sheet`, `ImageLightbox`).
 * Prevents background scroll on desktop, Android, and iOS Safari while preserving scroll position.
 */
export function lockBodyScroll(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }

  const html = document.documentElement
  const body = document.body

  if (lockCount === 0) {
    savedScrollY = window.scrollY || 0
    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth)

    savedStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    }

    html.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    body.style.overflow = 'hidden'
    body.style.overscrollBehavior = 'none'
    body.style.position = 'fixed'
    body.style.top = `-${savedScrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`
    }
  }

  lockCount += 1
  let released = false

  return () => {
    if (released) return
    released = true
    lockCount = Math.max(0, lockCount - 1)
    if (lockCount > 0 || !savedStyles) return

    const restore = savedStyles
    savedStyles = null

    html.style.overflow = restore.htmlOverflow
    html.style.overscrollBehavior = restore.htmlOverscroll
    body.style.overflow = restore.bodyOverflow
    body.style.overscrollBehavior = restore.bodyOverscroll
    body.style.position = restore.bodyPosition
    body.style.top = restore.bodyTop
    body.style.left = restore.bodyLeft
    body.style.right = restore.bodyRight
    body.style.width = restore.bodyWidth
    body.style.paddingRight = restore.bodyPaddingRight

    const y = savedScrollY
    savedScrollY = 0
    if (y !== 0) {
      try {
        window.scrollTo(0, y)
      } catch {
        // jsdom does not implement window.scrollTo
      }
    }
  }
}
