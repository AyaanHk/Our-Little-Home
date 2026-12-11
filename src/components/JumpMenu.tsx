import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MODULES } from '../app/modules'
import { Sheet } from './Sheet'

interface Target {
  to: string
  label: string
  emoji: string
}

const TARGETS: Target[] = [
  { to: '/', label: 'Home', emoji: '☁️' },
  { to: '/today', label: 'Today', emoji: '🌷' },
  ...MODULES.flatMap((m) => [
    { to: m.path, label: m.name, emoji: m.emoji },
    ...m.tabs.map((t) => ({ to: `${m.path}/${t.id}`, label: `${m.name} › ${t.label}`, emoji: m.emoji })),
  ]),
]

export function JumpMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (q ? TARGETS.filter((t) => t.label.toLowerCase().includes(q)) : TARGETS).slice(0, 8)
  }, [query])

  return (
    <Sheet open={open} onClose={onClose} title="Jump to…">
      <input
        className="field mb-3"
        aria-label="Search places in the corner"
        placeholder="Type a place, like “mailbox”"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches[0]) {
            navigate(matches[0].to)
            onClose()
          }
        }}
      />
      <ul className="flex flex-col gap-1">
        {matches.map((t) => (
          <li key={t.to}>
            <Link to={t.to} onClick={onClose} className="flex min-h-[44px] items-center gap-3 rounded-2xl px-3 hover:bg-card2">
              <span aria-hidden="true">{t.emoji}</span>
              {t.label}
            </Link>
          </li>
        ))}
        {matches.length === 0 && <li className="px-3 py-2 text-ink-soft">Nothing like that here yet.</li>}
      </ul>
    </Sheet>
  )
}
