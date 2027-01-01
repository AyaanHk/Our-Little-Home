import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useToast } from '../app/Toast'
import { fetchImageFile, saveFileToPhone } from '../lib/saveToPhone'
import { lockBodyScroll } from '../lib/scrollLock'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from './CuteIcons'

interface ImageLightboxProps {
  open: boolean
  src: string
  alt: string
  filename: string
  caption?: string | null
  hearted?: boolean
  allowSave?: boolean
  watermark?: boolean
  onToggleHeart?: () => void
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
}

const CLOSE_MS = 180
const REDUCED_CLOSE_MS = 120

/** Full-screen accessible image lightbox with Save to device, backdrop dismissal, and smooth transitions. */
export function ImageLightbox({
  open,
  src,
  alt,
  filename,
  caption,
  hearted,
  allowSave = true,
  watermark = false,
  onToggleHeart,
  onPrev,
  onNext,
  onClose,
}: ImageLightboxProps) {
  const { show } = useToast()
  const [closing, setClosing] = useState(false)
  const [saving, setSaving] = useState(false)
  const swipeStartRef = useRef<number | null>(null)

  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const saveBtnRef = useRef<HTMLButtonElement>(null)
  const preparedFileRef = useRef<File | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const closingRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const requestClose = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    clearCloseTimer()
    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      closingRef.current = false
      setClosing(false)
      onCloseRef.current()
    }, reduced ? REDUCED_CLOSE_MS : CLOSE_MS)
  }, [clearCloseTimer])

  useEffect(() => {
    if (!open || !allowSave || closing) {
      preparedFileRef.current = null
      if (!open) {
        clearCloseTimer()
        closingRef.current = false
        setClosing(false)
      }
      return
    }

    let alive = true
    preparedFileRef.current = null
    void fetchImageFile(src, filename)
      .then((file) => {
        if (alive) preparedFileRef.current = file
      })
      .catch(() => {
        // Fallback fetch will run on tap if prefetch failed.
      })

    return () => {
      alive = false
    }
  }, [open, allowSave, closing, src, filename, clearCloseTimer])

  useEffect(() => {
    if (!open) return

    const previous = document.activeElement as HTMLElement | null
    const unlockScroll = lockBodyScroll()
    closeBtnRef.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        requestClose()
        return
      }
      if (e.key === 'ArrowLeft' && onPrev) {
        onPrev()
        return
      }
      if (e.key === 'ArrowRight' && onNext) {
        onNext()
        return
      }
      if (e.key === 'Tab') {
        const focusables = [closeBtnRef.current, saveBtnRef.current].filter(
          (el): el is HTMLButtonElement => Boolean(el && !el.disabled),
        )
        if (focusables.length === 0) return
        const idx = focusables.indexOf(document.activeElement as HTMLButtonElement)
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

    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      unlockScroll()
      clearCloseTimer()
      previous?.focus()
    }
  }, [open, requestClose, clearCloseTimer, onPrev, onNext])

  async function handleSave() {
    if (!allowSave || saving) return
    setSaving(true)
    try {
      const file = preparedFileRef.current ?? (await fetchImageFile(src, filename))
      preparedFileRef.current = file
      const result = await saveFileToPhone(file)
      if (result === 'downloaded' || result === 'shared') {
        show({ message: 'Photo saved 💗' })
      }
    } catch {
      show({ message: "Couldn't save that photo right now. Please try again." })
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-lightbox="true"
      data-state={closing ? 'closing' : 'open'}
      onClick={requestClose}
      className={`lightbox-overlay lightbox-scrim fixed inset-0 z-[55] flex flex-col items-center justify-between gap-4 overscroll-none touch-none ${
        closing ? 'lightbox-fade-out' : 'lightbox-fade-in'
      }`}
    >
      <div className="pointer-events-none flex w-full shrink-0 items-center justify-end gap-2">
        <button
          ref={closeBtnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            requestClose()
          }}
          aria-label="Close photo"
          className="btn-soft pointer-events-auto flex h-11 w-11 !min-h-[44px] !min-w-[44px] items-center justify-center rounded-full !p-0 shadow-lift"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <div
        className="pointer-events-none flex min-h-0 w-full flex-1 items-center justify-center gap-2"
        onPointerDown={(e) => {
          swipeStartRef.current = e.clientX
        }}
        onPointerUp={(e) => {
          if (swipeStartRef.current === null) return
          const dx = e.clientX - swipeStartRef.current
          swipeStartRef.current = null
          if (dx > 60 && onPrev) onPrev()
          if (dx < -60 && onNext) onNext()
        }}
      >
        {onPrev && (
          <button
            type="button"
            aria-label="Previous photo"
            onClick={(e) => {
              e.stopPropagation()
              onPrev()
            }}
            className="btn-soft pointer-events-auto flex h-11 w-11 !min-h-[44px] !min-w-[44px] items-center justify-center rounded-full !p-0 shadow-lift"
          >
            <ChevronLeftIcon className="h-5 w-5" />
          </button>
        )}
        {watermark ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto relative inline-flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-2xl shadow-lift ${
              closing ? 'lightbox-img-out' : 'lightbox-img-in'
            }`}
          >
            <img
              src={src}
              alt={alt}
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="selfie-protected-img block h-auto max-h-full w-auto max-w-full rounded-2xl object-contain"
            />
            <span aria-hidden="true" data-watermark="true" className="selfie-watermark-overlay" />
          </div>
        ) : (
          <img
            src={src}
            alt={alt}
            draggable={allowSave ? undefined : false}
            onContextMenu={allowSave ? undefined : (e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto block h-auto max-h-full w-auto max-w-full rounded-2xl object-contain shadow-lift ${
              !allowSave ? 'selfie-protected-img ' : ''
            }${closing ? 'lightbox-img-out' : 'lightbox-img-in'}`}
          />
        )}
        {onNext && (
          <button
            type="button"
            aria-label="Next photo"
            onClick={(e) => {
              e.stopPropagation()
              onNext()
            }}
            className="btn-soft pointer-events-auto flex h-11 w-11 !min-h-[44px] !min-w-[44px] items-center justify-center rounded-full !p-0 shadow-lift"
          >
            <ChevronRightIcon className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="pointer-events-none flex w-full shrink-0 flex-col items-center gap-2">
        {caption && (
          <p className="max-w-lg text-center font-hand text-2xl text-white drop-shadow">{caption}</p>
        )}
        <div className="flex items-center gap-2">
          {onToggleHeart && (
            <button
              type="button"
              aria-pressed={Boolean(hearted)}
              onClick={(e) => {
                e.stopPropagation()
                onToggleHeart()
              }}
              className="btn-soft pointer-events-auto shadow-lift"
            >
              {hearted ? '💗 Kept' : '🤍 Heart'}
            </button>
          )}
          {allowSave ? (
            <button
              ref={saveBtnRef}
              type="button"
              disabled={saving}
              onClick={(e) => {
                e.stopPropagation()
                void handleSave()
              }}
              className="btn-primary pointer-events-auto shadow-lift"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          ) : watermark ? (
            <p
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto rounded-full bg-card px-4 py-2 text-xs font-semibold text-ink shadow-lift"
            >
              Confirm this selfie first to save it 💗
            </p>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}
