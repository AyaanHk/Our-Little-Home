import { useAuth } from '../app/AuthProvider'
import { Pup } from './Pup'

export function NoAccess() {
  const { signOut } = useAuth()
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 p-6 text-center">
      <Pup size={120} sleepy />
      <h1 className="text-2xl font-semibold">This corner is private</h1>
      <p className="text-ink-soft">This account isn't one of the two that live here. If that seems wrong, check the README's setup step for creating the two profiles.</p>
      <button className="btn-primary" onClick={() => void signOut()}>Sign out</button>
    </main>
  )
}
