import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../lib/focusTrap'
import { acquireUiBusy } from '../lib/uiBusy'
import { CloseIcon } from './CuteIcons'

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
  placement?: 'sheet' | 'center'
  mediaDimensions?: SheetMediaDimensions | null
  autoFocusField?: boolean
}

/** Accessible dialog with shared keyboard focus trapping, Escape close, visualViewport keyboard support, and UI busy tracking. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  size = 'default',
  placement = 'sheet',
  mediaDimensions = null,
  autoFocusField = true,
}: SheetProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<{ height: number; offsetTop: number } | null>(null)

  useFocusTrap(ref, open, {
    onEscape: onClose,
    autoFocusField,
    lockScroll: true,
    yieldSelector: '[data-lightbox="true"]',
  })

  useEffect(() => {
    if (!open) {
      setViewport(null)
      return
    }
    const releaseBusy = acquireUiBusy('sheet')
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

    return () => {
      releaseBusy()
      if (vv) {
        vv.removeEventListener('resize', syncViewport)
        vv.removeEventListener('scroll', syncViewport)
      }
    }
  }, [open])

  if (!open) return null

  const isCentered = placement === 'center'
  const centerRatio = size === 'media' ? 0.82 : 0.74
  const overlayStyle: CSSProperties | undefined = viewport
    ? { top: `${viewport.offsetTop}px`, height: `${viewport.height}px`, bottom: 'auto' }
    : undefined
  const dynamicMaxHeight: CSSProperties | undefined = viewport
    ? {
        maxHeight: `${Math.max(
          120,
          Math.min(
            Math.max(120, viewport.height - (isCentered ? 32 : 8)),
            Math.floor(viewport.height * (isCentered ? centerRatio : 0.94)),
          ),
        )}px`,
      }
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
        className={
          isCentered
            ? 'sheet-backdrop fixed inset-0 z-50 flex items-center justify-center overscroll-none scrim p-4 md:p-6'
            : 'sheet-backdrop fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6'
        }
        onMouseDown={onClose}
      >
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          tabIndex={-1}
          data-sheet-size="media"
          data-sheet-placement={placement}
          style={mediaStyle}
          className={
            isCentered
              ? 'sheet-panel sheet-media pop-in flex max-h-[82dvh] flex-col overflow-hidden overscroll-contain rounded-bubble bg-bg shadow-lift'
              : 'sheet-panel sheet-media pop-in safe-bottom flex max-h-[90dvh] flex-col overflow-hidden overscroll-contain rounded-t-bubble bg-bg shadow-lift md:rounded-bubble'
          }
          onMouseDown={(e) => e.stopPropagation()}
        >
          {!isCentered && <div aria-hidden="true" className="sheet-handle md:hidden" />}
          <div className="sheet-header flex shrink-0 items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5 sm:pt-5">
            <h2 className="text-xl font-semibold">{title}</h2>
            <button type="button" className="btn-soft flex h-10 w-10 !min-h-[40px] shrink-0 items-center justify-center rounded-full !p-0" onClick={onClose} aria-label="Close">
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="sheet-body min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-4 sm:px-5 sm:pb-5">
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
      className={
        isCentered
          ? 'sheet-backdrop fixed inset-0 z-50 flex items-center justify-center overscroll-none scrim p-4 md:p-6'
          : 'sheet-backdrop fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6'
      }
      onMouseDown={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-sheet-size="default"
        data-sheet-placement={placement}
        style={dynamicMaxHeight}
        className={
          isCentered
            ? 'sheet-panel pop-in flex max-h-[74dvh] w-full max-w-lg flex-col overflow-hidden overscroll-contain rounded-bubble bg-bg shadow-lift'
            : 'sheet-panel pop-in safe-bottom flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden overscroll-contain rounded-t-bubble bg-bg shadow-lift md:rounded-bubble'
        }
        onMouseDown={(e) => e.stopPropagation()}
      >
        {!isCentered && <div aria-hidden="true" className="sheet-handle md:hidden" />}
        <div className="sheet-header flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-3">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button type="button" className="btn-soft flex h-10 w-10 !min-h-[40px] shrink-0 items-center justify-center rounded-full !p-0" onClick={onClose} aria-label="Close">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="sheet-body min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-5">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
