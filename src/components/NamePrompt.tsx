import { useState, type FormEvent } from 'react'
import { useAuth } from '../app/AuthProvider'
import { SAVE_PROBLEM } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { Sheet } from './Sheet'

/** One-time "what should we call you?" shown the first time each person comes in. */
export function NamePrompt() {
  const { profile, refresh } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!profile || profile.names_chosen) return null

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    setError(null)
    const { error: err } = await supabase.from('profiles').update({ display_name: name.trim() || profile.display_name, names_chosen: true }).eq('id', profile.id)
    if (err) setError(SAVE_PROBLEM)
    else await refresh()
    setBusy(false)
  }

  return (
    <Sheet open onClose={() => undefined} title="What should we call you?">
      <form onSubmit={save} className="flex flex-col gap-3">
        <p className="text-ink-soft">This is the name that shows up around the corner. You can change it later in Settings.</p>
        <input className="field" aria-label="Your name" maxLength={24} required value={name} onChange={(e) => setName(e.target.value)} />
        <p role="alert" className="min-h-[1.25rem] text-sm text-primary">{error}</p>
        <button className="btn-primary" type="submit" disabled={busy}>Save</button>
      </form>
    </Sheet>
  )
}
