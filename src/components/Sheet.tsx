import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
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
}

/** A simple accessible dialog: Esc closes it, focus moves inside, tapping the backdrop closes it. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  size = 'default',
  mediaDimensions = null,
}: SheetProps) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const unlockScroll = lockBodyScroll()
    ref.current?.querySelector<HTMLElement>('input, a, button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      unlockScroll()
      previous?.focus()
    }
  }, [open])

  if (!open) return null

  if (size === 'media') {
    const mediaStyle: CSSProperties | undefined =
      mediaDimensions && mediaDimensions.width > 0 && mediaDimensions.height > 0
        ? ({
            '--sheet-media-width': `clamp(min(28rem, 90vw), calc(min(${mediaDimensions.width}px, 68dvh * ${(
              mediaDimensions.width / mediaDimensions.height
            ).toFixed(4)}) + 5.5rem), 90vw)`,
          } as CSSProperties)
        : undefined

    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6" onMouseDown={onClose}>
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-sheet-size="media"
          style={mediaStyle}
          className="sheet-media pop-in safe-bottom flex max-h-[90dvh] flex-col overflow-hidden rounded-t-bubble bg-bg shadow-lift md:rounded-bubble"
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
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overscroll-none scrim p-0 md:items-center md:p-6" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-sheet-size="default"
        className="pop-in safe-bottom max-h-[85dvh] w-full max-w-lg overflow-y-auto overflow-x-hidden overscroll-contain rounded-t-bubble bg-bg p-5 shadow-lift md:rounded-bubble"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button type="button" className="btn-soft !px-4" onClick={onClose} aria-label="Close">
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
