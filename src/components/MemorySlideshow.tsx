import { useEffect, useState } from 'react'
import { SignedImage } from './SignedImage'
import { playSoftSound } from '../lib/sound'
import { ChevronLeftIcon, ChevronRightIcon } from './CuteIcons'

export interface SlideshowItem {
  id: string
  bucket?: 'memories' | 'selfies'
  photo_path: string
  caption: string
  dateLabel?: string
}

/**
 * N-10: Fullscreen "Play our story" memory slideshow with slow zoom & handwritten captions.
 */
export function MemorySlideshow({
  open,
  items,
  onClose,
}: {
  open: boolean
  items: readonly SlideshowItem[]
  onClose: () => void
}) {
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (!open) {
      setIdx(0)
      setPaused(false)
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setIdx((i) => (i + 1) % Math.max(1, items.length))
      if (e.key === 'ArrowLeft') setIdx((i) => (i - 1 + Math.max(1, items.length)) % Math.max(1, items.length))
      if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, items.length, onClose])

  useEffect(() => {
    if (!open || paused || items.length <= 1) return
    const timer = window.setInterval(() => {
      setIdx((i) => (i + 1) % items.length)
      playSoftSound('paper')
    }, 4500)
    return () => window.clearInterval(timer)
  }, [open, paused, items.length])

  if (!open || items.length === 0) return null
  const current = items[idx % items.length]

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Our story slideshow"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-4 text-white"
      style={{ backgroundColor: 'rgba(27, 21, 48, 0.95)' }}
    >
      <div className="flex w-full max-w-4xl items-center justify-between gap-2 text-xs font-semibold opacity-90">
        <span>
          {(idx % items.length) + 1} / {items.length}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="rounded-full px-3.5 py-2 text-xs font-semibold text-white"
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.16)' }}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3.5 py-2 text-xs font-semibold text-white"
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.22)' }}
          >
            Close
          </button>
        </div>
      </div>

      <div className="relative flex max-h-[70vh] w-full max-w-3xl items-center justify-center overflow-hidden rounded-3xl">
        <SignedImage
          key={current.id}
          bucket={current.bucket ?? 'memories'}
          path={current.photo_path}
          alt={current.caption}
          fit="contain"
          className="max-h-[68vh] w-auto object-contain slideshow-ken-burns"
        />
      </div>

      <div className="max-w-2xl text-center">
        <p className="font-hand text-3xl leading-snug">{current.caption}</p>
        {current.dateLabel && <p className="mt-1 text-xs opacity-75">{current.dateLabel}</p>}
      </div>

      {items.length > 1 && (
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => setIdx((i) => (i - 1 + items.length) % items.length)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.16)' }}
          >
            <ChevronLeftIcon className="h-4 w-4" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={() => setIdx((i) => (i + 1) % items.length)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.16)' }}
          >
            <span>Next</span>
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}
