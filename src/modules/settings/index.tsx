import { useState, type FormEvent } from 'react'
import type { ModuleDef } from '../../app/moduleTypes'
import { useAuth } from '../../app/AuthProvider'
import { useTheme, type ThemeMode } from '../../app/ThemeProvider'
import { supabase } from '../../lib/supabase'
import { APP_VERSION } from '../../lib/version'

function ProfileTab() {
  const { profile, refresh, signOut } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [nickname, setNickname] = useState(profile?.nickname ?? '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  if (!profile) return null

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: name.trim() || profile.display_name, nickname: nickname.trim() || null })
      .eq('id', profile.id)
    if (error) setMessage("We couldn't save that just now. Please try again.")
    else {
      await refresh()
      setMessage('Saved ☁️')
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={save} className="card flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Your name
          <input className="field" maxLength={24} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          A nickname (optional)
          <input className="field" maxLength={24} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        </label>
        <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{message}</p>
        <button className="btn-primary self-start" type="submit" disabled={busy}>Save</button>
      </form>
      <button className="btn-soft self-start" type="button" onClick={() => void signOut()}>Sign out</button>
    </div>
  )
}

const MODES: { id: ThemeMode; label: string }[] = [
  { id: 'auto', label: 'Match my phone' },
  { id: 'light', label: 'Day' },
  { id: 'night', label: 'Night' },
]

function ThemeTab() {
  const { mode, setMode } = useTheme()
  return (
    <fieldset className="card flex flex-col gap-2">
      <legend className="mb-1 font-heading text-lg font-semibold">How should it look?</legend>
      {MODES.map((m) => (
        <label key={m.id} className="flex min-h-[44px] items-center gap-3">
          <input type="radio" name="theme" checked={mode === m.id} onChange={() => setMode(m.id)} className="h-5 w-5 accent-[var(--primary)]" />
          {m.label}
        </label>
      ))}
    </fieldset>
  )
}

function AboutTab() {
  return (
    <div className="card">
      <p className="font-heading text-lg font-semibold">About this corner</p>
      <p className="text-ink-soft">Version {APP_VERSION}</p>
    </div>
  )
}

export const moduleDef: ModuleDef = {
  id: 'settings',
  path: '/settings',
  name: 'Settings',
  emoji: '⚙️',
  blurb: 'Names, looks and little preferences.',
  tabs: [
    { id: 'profile', label: 'Profile', element: <ProfileTab /> },
    { id: 'notifications', label: 'Notifications' },
    { id: 'theme', label: 'Theme', element: <ThemeTab /> },
    { id: 'backup', label: 'Backup & Export' },
    { id: 'about', label: 'About', element: <AboutTab /> },
  ],
}
