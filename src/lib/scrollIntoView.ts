/**
 * Gently brings a newly opened menu, picker, drawer, or inline form into view
 * using `block: 'nearest'` (so panels already fully visible never jump) while
 * respecting `prefers-reduced-motion: reduce`.
 */
export function scrollPanelIntoView(
  el: HTMLElement | null | undefined,
  block: ScrollLogicalPosition = 'nearest',
): () => void {
  if (!el || typeof el.scrollIntoView !== 'function') return () => undefined

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth'

  let cancelled = false
  const run = () => {
    if (cancelled) return
    el.scrollIntoView({ block, behavior })
  }

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    const rafId = window.requestAnimationFrame(run)
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }

  const timer = setTimeout(run, 0)
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
