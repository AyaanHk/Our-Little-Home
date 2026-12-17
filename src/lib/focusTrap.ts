import { useEffect, useRef, type RefObject } from 'react'
import { lockBodyScroll } from './scrollLock'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const FORM_FIELD_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])'

export function getFocusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && !el.closest('[aria-hidden="true"]'),
  )
}

export function getInitialFocusTarget(root: HTMLElement | null, autoFocusField: boolean): HTMLElement | null {
  if (!root) return null
  if (!autoFocusField) return root
  const field = Array.from(root.querySelectorAll<HTMLElement>(FORM_FIELD_SELECTOR)).find(
    (el) => !el.hasAttribute('disabled') && !el.closest('[aria-hidden="true"]'),
  )
  return field ?? getFocusableElements(root)[0] ?? root
}

export interface FocusTrapOptions {
  onEscape?: () => void
  autoFocusField?: boolean
  lockScroll?: boolean
  yieldSelector?: string
}

/**
 * Shared accessible focus trap: focuses initial element, traps Tab / Shift+Tab,
 * handles Escape, optionally locks body scroll, and restores previous focus on close.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: FocusTrapOptions = {},
): void {
  const { onEscape, autoFocusField = true, lockScroll = true, yieldSelector } = options
  const onEscapeRef = useRef(onEscape)
  onEscapeRef.current = onEscape

  useEffect(() => {
    if (!active) return
    const previous = document.activeElement as HTMLElement | null
    const unlockScroll = lockScroll ? lockBodyScroll() : () => undefined
    const initial = getInitialFocusTarget(containerRef.current, autoFocusField)
    initial?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (yieldSelector && document.body.querySelector(yieldSelector)) return
        onEscapeRef.current?.()
        return
      }
      if (e.key === 'Tab') {
        if (yieldSelector && document.body.querySelector(yieldSelector)) return
        const focusables = getFocusableElements(containerRef.current)
        if (focusables.length === 0) {
          e.preventDefault()
          containerRef.current?.focus()
          return
        }
        const activeEl = document.activeElement as HTMLElement | null
        const idx = activeEl ? focusables.indexOf(activeEl) : -1
        e.preventDefault()
        const nextIdx = e.shiftKey
          ? idx <= 0
            ? focusables.length - 1
            : idx - 1
          : idx === -1 || idx >= focusables.length - 1
            ? 0
            : idx + 1
        focusables[nextIdx].focus()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      unlockScroll()
      previous?.focus()
    }
  }, [active, autoFocusField, containerRef, lockScroll, yieldSelector])
}
