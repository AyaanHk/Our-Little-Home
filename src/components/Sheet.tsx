import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { lockBodyScroll } from '../lib/scrollLock'

export interface SheetMediaDimensions {
  width: number
  height: number
}

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  size?: 'default' | 'media'
  mediaDimensions?: SheetMediaDimensions | null
  autoFocusField?: boolean
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const FORM_FIELD_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])'

function getFocusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && !el.closest('[aria-hidden="true"]'),
  )
}

function getInitialFocusTarget(root: HTMLElement | null, autoFocusField: boolean): HTMLElement | null {
  if (!root) return null
  if (!autoFocusField) return root
  const field = Array.from(root.querySelectorAll<HTMLElement>(FORM_FIELD_SELECTOR)).find(
    (el) => !el.hasAttribute('disabled') && !el.closest('[aria-hidden="true"]'),
  )
  return field ?? getFocusableElements(root)[0] ?? root
}

/** Accessible dialog with keyboard focus trapping (Tab / Shift+Tab), Escape close, visualViewport keyboard support, and focus restoration. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  size = 'default',
  mediaDimensions = null,
  autoFocusField = true,
}: SheetProps) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [viewport, setViewport] = useState<{ height: number; offsetTop: number } | null>(null)

  useEffect(() => {
    if (!open) {
      setViewport(null)
      return
    }
    const previous = document.activeElement as HTMLElement | null
    const unlockScroll = lockBodyScroll()
    const initial = getInitialFocusTarget(ref.current, autoFocusField)
    initial?.focus()

    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    const syncViewport = () => {
      if (!vv) return
      setViewport({ height: Math.round(vv.height), offsetTop: Math.round(vv.offsetTop) })
    }
    if (vv) {
      syncViewport()
      vv.addEventListener('resize', syncViewport)
      vv.addEventListener('scroll', syncViewport)
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab') {
        // Yield Tab trapping to ImageLightbox if a lightbox is layered on top of this sheet.
        if (document.body.querySelector('[data-lightbox="true"]')) return
        const focusables = getFocusableElements(ref.current)
        if (focusables.length === 0) {
          e.preventDefault()
          ref.current?.focus()
          return
        }
        const active = document.activeElement as HTMLElement | null
        const idx = active ? focusables.indexOf(active) : -1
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
      if (vv) {
        vv.removeEventListener('resize', syncViewport)
        vv.removeEventListener('scroll', syncViewport)
      }
      unlockScroll()
      previous?.focus()
    }
  }, [open, autoFocusField])

  if (!open) return null

  const overlayStyle: CSSProperties | undefined = viewport
    ? { top: `${viewport.offsetTop}px`, height: `${viewport.height}px`, bottom: 'auto' }
    : undefined
  const dynamicMaxHeight: CSSProperties | undefined = viewport
    ? { maxHeight: `${Math.max(240, Math.floor(viewport.height * 0.92))}px` }
    : undefined

  if (size === 'media') {
    const mediaStyle: CSSProperties | undefined =
      mediaDimensions && mediaDimensions.width > 0 && mediaDimensions.height > 0
        ? ({
            '--sheet-media-width': `clamp(min(28rem, 90vw), calc(min(${mediaDimensions.width}px, 68dvh * ${(
              mediaDimensions.width / mediaDimensions.height
            ).toFixed(4)}) + 5.5rem), 90vw)`,
            ...dynamicMaxHeight,
          } as CSSProperties)
        : dynamicMaxHeight

    return createPortal(
      <div
        style={overlayStyle}
        className="fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6"
        onMouseDown={onClose}
      >
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          tabIndex={-1}
          data-sheet-size="media"
          style={mediaStyle}
          className="sheet-media pop-in safe-bottom flex max-h-[90dvh] flex-col overflow-hidden overscroll-contain rounded-t-bubble bg-bg shadow-lift md:rounded-bubble"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5 sm:pt-5">
            <h2 className="text-xl font-semibold">{title}</h2>
            <button type="button" className="btn-soft shrink-0 !px-4" onClick={onClose} aria-label="Close">
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-4 sm:px-5 sm:pb-5">
            {children}
          </div>
        </div>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div
      style={overlayStyle}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6"
      onMouseDown={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-sheet-size="default"
        style={dynamicMaxHeight}
        className="pop-in safe-bottom flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden overscroll-contain rounded-t-bubble bg-bg shadow-lift md:rounded-bubble"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-3">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button type="button" className="btn-soft shrink-0 !px-4" onClick={onClose} aria-label="Close">
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-5">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
