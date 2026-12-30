import { useState, type FormEvent } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useToast } from '../app/Toast'
import { SAVE_PROBLEM } from '../lib/errors'
import { preferredName } from '../lib/names'
import { supabase } from '../lib/supabase'
import { todayIn } from '../lib/time'
import { Sheet } from './Sheet'

const BLANKETS = [
  { id: 'patchwork', label: 'Patchwork', emoji: '🧵' },
  { id: 'starry', label: 'Starry night', emoji: '🌌' },
  { id: 'blush', label: 'Blush knit', emoji: '🩷' },
  { id: 'cloud', label: 'Cloud puff', emoji: '☁️' },
  { id: 'plaid', label: 'Cozy plaid', emoji: '🧣' },
] as const

/**
 * R-07: Goodnight tuck-in ritual (pick a blanket, add a sweet line, forehead kiss).
 */
export function GoodnightRitualSheet({
  open,
  onClose,
  onTucked,
}: {
  open: boolean
  onClose: () => void
  onTucked?: () => void
}) {
  const { profile, other } = useAuth()
  const { show } = useToast()
  const otherName = preferredName(other, 'Your love')

  const [blanket, setBlanket] = useState<(typeof BLANKETS)[number]['id']>('patchwork')
  const [note, setNote] = useState('')
  const [kissed, setKissed] = useState(true)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!profile || busy) return
    setBusy(true)
    const day = todayIn(profile.timezone ?? 'UTC')
    const { error } = await supabase.rpc('tuck_partner_in_ritual', {
      p_night_day: day,
      p_blanket: blanket,
      p_note: note.trim() || null,
      p_voice_path: null,
      p_kissed: kissed,
    })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setNote('')
    show({ message: `Tucked ${otherName} in under the ${blanket} blanket 🌙` })
    onTucked?.()
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title={`Tuck ${otherName} in 🌙`} placement="center">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Pick a blanket</span>
          <div className="flex flex-wrap gap-2">
            {BLANKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={blanket === b.id}
                onClick={() => setBlanket(b.id)}
                className={blanket === b.id ? 'btn-primary !min-h-[40px] !px-3 text-xs' : 'btn-soft !min-h-[40px] !px-3 text-xs'}
              >
                {b.emoji} {b.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Goodnight line (optional)
          <input
            type="text"
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Sweet dreams, my favorite person…"
            className="field font-hand text-xl"
          />
        </label>

        <button
          type="button"
          aria-pressed={kissed}
          onClick={() => setKissed((k) => !k)}
          className={kissed ? 'btn-soft border-2 border-primary text-sm' : 'btn-soft text-sm'}
        >
          {kissed ? 'Forehead kiss included 💋' : 'Add a forehead kiss'}
        </button>

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-soft" onClick={onClose}>
            Not yet
          </button>
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? 'Tucking in…' : 'Tuck in 🌙'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
