import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MODULES } from '../app/modules'
import { supabase } from '../lib/supabase'
import { Sheet } from './Sheet'

interface Target {
  to: string
  label: string
  emoji: string
}

interface SearchHit {
  kind: string
  id: string
  title: string
  snippet: string
  url: string
}

const HIT_EMOJI: Record<string, string> = {
  note: '📝',
  letter: '💌',
  answer: '💬',
  place: '🗺️',
  song: '🎵',
  memory: '✨',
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
  const [hits, setHits] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const navigate = useNavigate()

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (q ? TARGETS.filter((t) => t.label.toLowerCase().includes(q)) : TARGETS).slice(0, 8)
  }, [query])

  // N-13: search_home() SECURITY INVOKER RPC (strictly obeys caller RLS — never leaks sealed/private items)
  useEffect(() => {
    const term = query.trim()
    if (!open || term.length < 2) {
      setHits([])
      setSearching(false)
      return
    }
    let alive = true
    setSearching(true)
    const timer = window.setTimeout(() => {
      void Promise.resolve(supabase.rpc('search_home', { p_query: term }))
        .then(({ data, error }) => {
          if (!alive) return
          setSearching(false)
          if (error || !Array.isArray(data)) {
            setHits([])
            return
          }
          setHits(data as SearchHit[])
        })
        .catch(() => {
          if (alive) {
            setSearching(false)
            setHits([])
          }
        })
    }, 220)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [open, query])

  return (
    <Sheet open={open} onClose={onClose} title="Search our home">
      <input
        className="field mb-3"
        aria-label="Search places and memories in our home"
        placeholder="Find a page, note, letter, place, or song…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches[0]) {
            navigate(matches[0].to)
            onClose()
          }
        }}
      />
      <div className="flex flex-col gap-3">
        <div>
          <p className="mb-1 px-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Places</p>
          <ul className="flex flex-col gap-1">
            {matches.map((t) => (
              <li key={t.to}>
                <Link to={t.to} onClick={onClose} className="flex min-h-[44px] items-center gap-3 rounded-2xl px-3 hover:bg-card2">
                  <span aria-hidden="true">{t.emoji}</span>
                  <span>{t.label}</span>
                </Link>
              </li>
            ))}
            {matches.length === 0 && <li className="px-3 py-2 text-sm text-ink-soft">No matching places.</li>}
          </ul>
        </div>

        {query.trim().length >= 2 && (
          <div className="border-t border-line pt-3">
            <p className="mb-1 px-2 text-xs font-bold uppercase tracking-wide text-ink-soft">
              {searching ? 'Searching our memories…' : `Memories (${hits.length})`}
            </p>
            {hits.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {hits.map((h) => (
                  <li key={`${h.kind}-${h.id}`}>
                    <Link
                      to={h.url}
                      onClick={onClose}
                      className="flex min-h-[48px] flex-col justify-center rounded-2xl px-3 py-2 hover:bg-card2"
                    >
                      <span className="text-sm font-semibold text-ink">
                        <span aria-hidden="true" className="mr-1.5">{HIT_EMOJI[h.kind] ?? '✨'}</span>
                        {h.title}
                      </span>
                      {h.snippet && <span className="truncate text-xs text-ink-soft">{h.snippet}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : !searching ? (
              <p className="px-3 py-2 text-sm text-ink-soft">Nothing found yet for &ldquo;{query.trim()}&rdquo;.</p>
            ) : null}
          </div>
        )}
      </div>
    </Sheet>
  )
}
