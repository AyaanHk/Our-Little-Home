import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { Pup } from './Pup'

export function ConnectionError() {
  const { refresh, signOut } = useAuth()
  const [retrying, setRetrying] = useState(false)

  async function onRetry() {
    if (retrying) return
    setRetrying(true)
    await refresh()
    setRetrying(false)
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 p-6 text-center">
      <Pup size={120} sleepy />
      <h1 className="text-2xl font-semibold">Can&apos;t reach our corner right now</h1>
      <p className="text-ink-soft">
        It looks like you might be offline or the connection hiccuped. Check your connection and try again.
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" disabled={retrying} onClick={() => void onRetry()}>
          {retrying ? 'Trying again…' : 'Try again'}
        </button>
        <button type="button" className="btn-soft" disabled={retrying} onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </main>
  )
}
