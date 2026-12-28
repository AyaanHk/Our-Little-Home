import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sheet } from './Sheet'
import { PATHS } from '../lib/paths'

const ACTIONS = [
  { to: PATHS.sendFeeling, emoji: '🤗', label: 'Send a feeling' },
  { to: PATHS.addNote, emoji: '📝', label: 'Add a note' },
  { to: PATHS.selfie, emoji: '📸', label: "Post today's selfie" },
]

/** The little floating heart on phones. It opens three quick actions. */
export function Fab() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick actions"
        className="app-fab btn-primary fixed right-3 z-40 !h-12 !w-12 !min-h-0 !px-0 text-xl shadow-lift sm:right-4 sm:!h-14 sm:!w-14 sm:text-2xl md:hidden"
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
