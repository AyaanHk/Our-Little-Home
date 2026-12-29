import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { supabase } from '../../lib/supabase'
import { MIN_PASSWORD, passwordProblem } from '../../lib/password'
import { preferredName } from '../../lib/names'

function ChangeMyPassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = passwordProblem(next, confirm, current)
    if (problem) return setMessage({ text: problem, good: false })
    setBusy(true)
    setMessage(null)
    const { data } = await supabase.auth.getUser()
    const email = data.user?.email
    // Checking the current password first keeps a borrowed phone from changing it.
    const check = email ? await supabase.auth.signInWithPassword({ email, password: current }) : { error: new Error('no email') }
    if (check.error) {
      setMessage({ text: "That isn't your current password. Please try again.", good: false })
    } else {
      const { error } = await supabase.auth.updateUser({ password: next })
      if (error) setMessage({ text: "We couldn't change it just now. Please try again.", good: false })
      else {
        setMessage({ text: 'Done. Your new password is ready ☁️', good: true })
        setCurrent('')
        setNext('')
        setConfirm('')
      }
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Change my password</h2>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Current password
        <input className="field" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        New password
        <input className="field" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} />
        <span className="text-xs font-normal text-ink-soft">At least {MIN_PASSWORD} characters.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        New password again
        <input className="field" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </label>
      <p role="status" aria-live="polite" className={`min-h-[1.25rem] text-sm ${message?.good ? 'text-ink' : 'text-primary'}`}>{message?.text}</p>
      <button className="btn-primary self-start" type="submit" disabled={busy}>Change password</button>
    </form>
  )
}

function HelpOther() {
  const { other } = useAuth()
  const [temp, setTemp] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null)
  if (!other) return null
  const name = preferredName(other)

  function ask(e: FormEvent) {
    e.preventDefault()
    const problem = passwordProblem(temp)
    if (problem) return setMessage({ text: problem, good: false })
    setMessage(null)
    setAsking(true)
  }

  async function confirm() {
    setBusy(true)
    const { error } = await supabase.functions.invoke('reset-other-password', { body: { password: temp } })
    if (!error) {
      setMessage({ text: `Done. ${name} can sign in with that temporary password, then choose their own here.`, good: true })
      setTemp('')
    } else {
      const status = (error as { context?: Response }).context?.status
      setMessage({
        text: status === 404
          ? 'This needs one more setup step. See "Password help" in the README.'
          : "We couldn't do that just now. Please try again.",
        good: false,
      })
    }
    setAsking(false)
    setBusy(false)
  }

  return (
    <form onSubmit={ask} className="card flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Help {name} get back in</h2>
      <p className="text-ink-soft">If {name} forgot their password, set a temporary one here and tell them what it is. They can then sign in and choose their own.</p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Temporary password for {name}
        <input className="field" type="text" autoComplete="off" value={temp} onChange={(e) => setTemp(e.target.value)} />
      </label>
      {asking ? (
        <div className="flex flex-col gap-2 rounded-2xl bg-card2 p-3">
          <p className="font-semibold">Replace {name}'s password with this one?</p>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void confirm()}>Yes, set it</button>
            <button type="button" className="btn-soft" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-soft self-start" type="submit">Set temporary password</button>
      )}
      <p role="status" aria-live="polite" className={`min-h-[1.25rem] text-sm ${message?.good ? 'text-ink' : 'text-primary'}`}>{message?.text}</p>
    </form>
  )
}

export function SecurityTab() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <ChangeMyPassword />
      <HelpOther />
    </div>
  )
}
