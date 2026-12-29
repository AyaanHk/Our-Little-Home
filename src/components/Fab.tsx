import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Sheet } from './Sheet'
import { PATHS } from '../lib/paths'

const ACTIONS = [
  { to: PATHS.sendFeeling, emoji: '🤗', label: 'Send a feeling' },
  { to: PATHS.addNote, emoji: '📝', label: 'Add a note' },
  { to: PATHS.selfie, emoji: '📸', label: "Post today's selfie" },
]

/** The little floating heart on phones. Hidden on Settings and softly shrinks/fades while scrolling. */
export function Fab() {
  const [open, setOpen] = useState(false)
  const [scrolling, setScrolling] = useState(false)
  const location = useLocation()

  useEffect(() => {
    let timer: number | undefined
    const onScroll = () => {
      setScrolling(true)
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => setScrolling(false), 600)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])

  if (location.pathname.startsWith('/settings')) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick actions"
        className={`app-fab app-fab-glow btn-primary fixed right-4 z-40 !h-12 !w-12 !min-h-0 !px-0 text-xl transition-all duration-200 sm:!h-14 sm:!w-14 sm:text-2xl lg:hidden ${
          scrolling && !open ? 'app-fab-scrolling' : ''
        }`}
      >
        <span aria-hidden="true">💗</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Quick actions">
        <ul className="flex flex-col gap-2">
          {ACTIONS.map((a) => (
            <li key={a.to}>
              <Link to={a.to} onClick={() => setOpen(false)} className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-card2 px-4 font-heading text-lg font-medium">
                <span aria-hidden="true" className="text-2xl">{a.emoji}</span>
                {a.label}
              </Link>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  )
}
