import { useState, type FormEvent } from 'react'
import { useToast } from '../../app/Toast'
import { SAVE_PROBLEM } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { ChevronLeftIcon, ChevronRightIcon } from '../../components/CuteIcons'

export interface StorySlide {
  id: string
  emoji: string
  title: string
  big: string
  subtitle: string
}

/**
 * R-09: Tap-through Year in Review story viewer (hides zero-count slides,
 * lets you save a slide as a PNG image, and seals a next-year capsule on the last page).
 */
export function YearInReviewStory({
  year,
  slides,
  petName,
  onClose,
}: {
  year: number
  slides: readonly StorySlide[]
  petName: string
  onClose: () => void
}) {
  const { show } = useToast()
  const nonZero = slides.filter((s) => s.big !== '0' && s.big.trim() !== '')
  const totalPages = nonZero.length + 1
  const [page, setPage] = useState(0)
  const [wish, setWish] = useState('')
  const [sealing, setSealing] = useState(false)
  const [sealed, setSealed] = useState(false)

  const onLast = page >= nonZero.length
  const current = !onLast ? nonZero[page] : null

  function downloadSlidePng(slide: StorySlide) {
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = 1350
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#FFF8F0'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.strokeStyle = '#F4A6BC'
    ctx.lineWidth = 20
    ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96)
    ctx.fillStyle = '#5B4466'
    ctx.textAlign = 'center'
    ctx.font = 'bold 48px sans-serif'
    ctx.fillText(`Our ${year}`, 540, 180)
    ctx.font = '140px sans-serif'
    ctx.fillText(slide.emoji, 540, 480)
    ctx.fillStyle = '#B34065'
    ctx.font = 'bold 120px sans-serif'
    ctx.fillText(slide.big, 540, 680)
    ctx.fillStyle = '#5B4466'
    ctx.font = 'bold 54px sans-serif'
    ctx.fillText(slide.title, 540, 810)
    ctx.fillStyle = '#6E5879'
    ctx.font = '38px sans-serif'
    ctx.fillText(slide.subtitle.slice(0, 56), 540, 910)
    ctx.font = '32px sans-serif'
    ctx.fillText(`Love, Our Little Home · ${petName} 🐾`, 540, 1210)
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = `our-${year}-${slide.id}.png`
    a.click()
  }

  async function sealNextYear(e: FormEvent) {
    e.preventDefault()
    const clean = wish.trim()
    if (!clean || sealing || sealed) return
    setSealing(true)
    const unlockAt = new Date(Date.UTC(year + 1, 11, 31, 12, 0, 0)).toISOString()
    const { error } = await supabase.from('capsules').insert({
      to: 'both',
      title: `Our wish for ${year + 1}`,
      hint: `Sealed during our ${year} story ✨`,
      body: clean,
      unlock_at: unlockAt,
    })
    setSealing(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setSealed(true)
    show({ message: `Sealed for December ${year + 1}! 🔮` })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Our ${year} story`}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-4"
      style={{ backgroundColor: 'rgba(43, 34, 52, 0.96)' }}
    >
      <div className="flex w-full max-w-md items-center justify-between text-xs font-semibold text-white">
        <span>
          {page + 1} / {totalPages}
        </span>
        <button type="button" onClick={onClose} className="btn-soft !min-h-[36px] !px-3.5 text-xs">
          Close
        </button>
      </div>

      <article className="card pop-in flex w-full max-w-md flex-col items-center gap-4 !p-8 text-center">
        {current ? (
          <>
            <span className="text-5xl" aria-hidden="true">{current.emoji}</span>
            <p className="font-heading text-4xl font-bold text-primary">{current.big}</p>
            <h2 className="font-heading text-2xl font-semibold text-ink">{current.title}</h2>
            <p className="font-hand text-2xl leading-snug text-ink-soft">{current.subtitle}</p>
            <button
              type="button"
              onClick={() => downloadSlidePng(current)}
              className="btn-soft !min-h-[38px] !px-4 text-xs"
            >
              Save image 📥
            </button>
          </>
        ) : (
          <form onSubmit={(e) => void sealNextYear(e)} className="flex w-full flex-col gap-3">
            <span className="text-4xl" aria-hidden="true">🔮</span>
            <h2 className="font-heading text-xl font-semibold text-ink">
              One thing I want for us in {year + 1}
            </h2>
            {sealed ? (
              <p className="rounded-2xl bg-done p-4 text-sm font-semibold text-ink">
                Sealed safely until December {year + 1}! 💗
              </p>
            ) : (
              <>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={wish}
                  onChange={(e) => setWish(e.target.value)}
                  placeholder="More slow mornings together, and one trip by the sea…"
                  className="field font-hand text-xl"
                />
                <button type="submit" disabled={sealing || !wish.trim()} className="btn-primary">
                  {sealing ? 'Sealing…' : `Seal for ${year + 1} 🔮`}
                </button>
              </>
            )}
          </form>
        )}
      </article>

      <div className="flex gap-3">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          className="btn-soft !px-5 text-sm"
        >
          <ChevronLeftIcon className="h-4 w-4" />
          <span>Back</span>
        </button>
        <button
          type="button"
          disabled={onLast}
          onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          className="btn-primary !px-5 text-sm"
        >
          <span>Next</span>
          <ChevronRightIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
