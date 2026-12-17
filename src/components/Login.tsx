import { useState, type FormEvent } from 'react'
import { DEFAULT_SITE_NAME } from '../lib/brand'
import { supabase } from '../lib/supabase'
import { Pup } from './Pup'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (err) setError(err.message.toLowerCase().includes('invalid') ? "That email and password don't match. Want to try again?" : "We couldn't sign you in just now. Please try again in a moment.")
    setBusy(false)
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6">
      <Pup size={140} />
      <h1 className="text-center text-3xl font-semibold">{DEFAULT_SITE_NAME}</h1>
      <p className="-mt-2 text-center font-hand text-2xl text-ink-soft">just for the two of us</p>
      <form onSubmit={submit} className="card flex w-full flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Email
          <input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Password
          <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p role="alert" className="min-h-[1.25rem] text-sm text-primary">
          {error}
        </p>
        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? 'Opening the door…' : 'Come on in'}
        </button>
        <p className="text-center text-xs text-ink-soft">You'll stay signed in on this device.</p>
        <details className="text-center text-sm">
          <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">Forgot your password?</summary>
          <p className="text-ink-soft">
            Ask the other person to set a temporary one for you. They can do it in Settings, under Security. Then sign in with it and pick your own.
          </p>
        </details>
      </form>
    </main>
  )
}
