import { useEffect, useState, type FormEvent } from 'react'
import { markLocalProfileWrite, useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useTheme, type ThemeMode } from '../../app/ThemeProvider'
import { SAVE_PROBLEM } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { APP_VERSION } from '../../lib/version'

export function ProfileTab() {
  const { profile, other, refresh, signOut } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [nick, setNick] = useState(other?.nickname ?? '')
  const [skipPose, setSkipPose] = useState(Boolean(profile?.skip_pose_prompt))
  const [nameMessage, setNameMessage] = useState('')
  const [nickMessage, setNickMessage] = useState('')
  const [poseMessage, setPoseMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setSkipPose(Boolean(profile?.skip_pose_prompt))
  }, [profile?.skip_pose_prompt])

  if (!profile) return null

  async function saveName(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true)
    setNameMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: name.trim() || profile.display_name })
      .eq('id', profile.id)
    if (error) setNameMessage(SAVE_PROBLEM)
    else {
      await refresh()
      setNameMessage('Saved ☁️')
    }
    setBusy(false)
  }

  async function saveNickname(e: FormEvent) {
    e.preventDefault()
    if (!other) return
    setBusy(true)
    setNickMessage('')
    const { error } = await supabase.rpc('set_nickname', { target: other.id, new_nickname: nick })
    if (error) setNickMessage(SAVE_PROBLEM)
    else {
      await refresh()
      setNickMessage(nick.trim() ? `${other.display_name} will see it next time they open the corner ☁️` : 'Nickname cleared ☁️')
    }
    setBusy(false)
  }

  async function toggleSkipPose(next: boolean) {
    if (!profile) return
    setSkipPose(next)
    setBusy(true)
    setPoseMessage('')
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ skip_pose_prompt: next })
      .eq('id', profile.id)
    if (error) {
      setSkipPose(!next)
      setPoseMessage(SAVE_PROBLEM)
    } else {
      await refresh()
      setPoseMessage('Saved ☁️')
    }
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={saveName} className="card flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Your name
          <input className="field" maxLength={24} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{nameMessage}</p>
        <button className="btn-primary self-start" type="submit" disabled={busy}>Save</button>
      </form>

      {other && (
        <form onSubmit={saveNickname} className="card flex flex-col gap-3">
          <h2 className="text-xl font-semibold">A nickname for {other.display_name}</h2>
          <p className="text-ink-soft">
            {other.display_name} sees the one you pick here, and you see the one they pick for you.{' '}
            {profile.nickname ? `Right now they call you “${profile.nickname}”.` : `${other.display_name} hasn't picked one for you yet.`}
          </p>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Nickname
            <input className="field" maxLength={24} placeholder="Something sweet" value={nick} onChange={(e) => setNick(e.target.value)} />
          </label>
          <p aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">{nickMessage}</p>
          <button className="btn-primary self-start" type="submit" disabled={busy}>Save nickname</button>
        </form>
      )}

      <section className="card flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Show Up preferences</h2>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            checked={skipPose}
            disabled={busy}
            onChange={(e) => void toggleSkipPose(e.target.checked)}
            className="h-5 w-5 accent-[var(--primary)]"
          />
          Skip daily pose prompt in Show Up
        </label>
        <p role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-ink-soft">
          {poseMessage}
        </p>
      </section>

      <button className="btn-soft self-start" type="button" onClick={() => void signOut()}>Sign out</button>
    </div>
  )
}

const MODES: { id: ThemeMode; label: string }[] = [
  { id: 'auto', label: 'Match my phone' },
  { id: 'light', label: 'Day' },
  { id: 'night', label: 'Night' },
]

export function ThemeTab() {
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

export function AboutTab() {
  const { data } = useCornerData()
  return (
    <div className="card flex flex-col gap-2">
      <p className="font-heading text-lg font-semibold">About this corner</p>
      <p className="text-ink-soft">Version {APP_VERSION}</p>
      {data?.usedLegacyFallback && (
        <p role="status" className="rounded-2xl bg-card2 px-3 py-2 text-xs text-ink-soft">
          A database update is waiting to be applied in Supabase — see README.md when you&apos;re ready.
        </p>
      )}
    </div>
  )
}
