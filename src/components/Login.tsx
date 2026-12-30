import { useMemo, useState, type FormEvent } from 'react'
import { DEFAULT_SITE_NAME } from '../lib/brand'
import { supabase } from '../lib/supabase'
import { daysOfUs } from '../lib/time'
import { Pup } from './Pup'

// R-14: Warm anonymous lines — strictly NO names or photos before sign-in.
const DOOR_LINES = [
  'Somebody in there loves you',
  'The porch light is on for you',
  'Always room for one more hug inside',
  'Welcome back to our quiet little world',
] as const

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [doorOpen, setDoorOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const dayCount = useMemo(() => {
    try {
      return daysOfUs('2026-12-22', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
    } catch {
      return 0
    }
  }, [])
  const sweetLine = DOOR_LINES[Math.max(0, new Date().getDate()) % DOOR_LINES.length]

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (err) {
      setDoorOpen(false)
      setError(
        err.message.toLowerCase().includes('invalid')
          ? "That email and password don't match. Want to try again?"
          : "We couldn't sign you in just now. Please try again in a moment.",
      )
    } else {
      setDoorOpen(true)
    }
    setBusy(false)
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6">
      {/* UI-20: Dusk front-door house scene with lit windows & pup on the mat */}
      <div className="relative flex w-full max-w-[260px] flex-col items-center">
        <svg viewBox="0 0 260 155" role="img" aria-label="Our cozy little house at dusk" className="w-full drop-shadow-sm">
          <defs>
            <linearGradient id="dusk-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2E2448" />
              <stop offset="100%" stopColor="#7A5470" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="260" height="155" rx="28" fill="url(#dusk-sky)" />
          <circle cx="44" cy="34" r="11" fill="#FFF1B8" opacity="0.95" />
          <circle cx="88" cy="24" r="2" fill="#FFF8F0" />
          <circle cx="194" cy="28" r="2.2" fill="#FFF8F0" />
          <circle cx="220" cy="48" r="1.6" fill="#FFF8F0" />
          <ellipse cx="130" cy="148" rx="135" ry="26" fill="#4B3B6B" />
          {/* House body */}
          <rect x="64" y="68" width="132" height="72" rx="10" fill="#FFF8F0" stroke="#D9A878" strokeWidth="2.5" />
          {/* Roof */}
          <path d="M52 72 L130 28 L208 72 Z" fill="#B34065" stroke="#8C2F4E" strokeWidth="2" strokeLinejoin="round" />
          {/* Lit cozy windows */}
          <rect x="78" y="86" width="26" height="24" rx="6" fill="#FFE58A" stroke="#D9A878" strokeWidth="2" />
          <line x1="91" y1="86" x2="91" y2="110" stroke="#D9A878" strokeWidth="1.5" />
          <rect x="156" y="86" width="26" height="24" rx="6" fill="#FFE58A" stroke="#D9A878" strokeWidth="2" />
          <line x1="169" y1="86" x2="169" y2="110" stroke="#D9A878" strokeWidth="1.5" />
          {/* Door */}
          <rect x="115" y="92" width="30" height="48" rx="6" fill={doorOpen ? '#FFE58A' : '#B77C97'} stroke="#8C5970" strokeWidth="2" />
          {!doorOpen && <circle cx="138" cy="118" r="2.6" fill="#FFF1B8" />}
          {/* Porch mat */}
          <ellipse cx="130" cy="142" rx="22" ry="5" fill="#D9A878" />
        </svg>
        <div className="-mt-11">
          <Pup size={64} />
        </div>
      </div>

      <h1 className="text-center text-3xl font-semibold">{DEFAULT_SITE_NAME}</h1>
      <p className="-mt-2 text-center font-hand text-2xl text-ink-soft">{sweetLine}</p>
      {dayCount > 0 && (
        <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink-soft">
          Day {dayCount} of us
        </span>
      )}

      <form onSubmit={submit} className="card flex w-full flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Email
          <input
            className="field"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Password
          <div className="relative flex items-center">
            <input
              className="field w-full pr-16"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-ink-soft hover:bg-card2"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>
        <p role="alert" className="min-h-[1.25rem] text-sm text-primary">
          {error}
        </p>
        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? 'Opening the door…' : 'Come on in'}
        </button>
        <p className="text-center text-xs text-ink-soft">You&apos;ll stay signed in on this device.</p>
        <details className="text-center text-sm">
          <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">Forgot your password?</summary>
          <p className="text-ink-soft">
            Ask your love to set a temporary one for you in Settings under Security. Then sign in and pick your own.
          </p>
        </details>
      </form>
    </main>
  )
}
