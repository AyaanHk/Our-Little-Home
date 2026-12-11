import { Pup } from './Pup'

/** Shown when .env has not been filled in yet. */
export function SetupNeeded() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <Pup size={130} sleepy />
      <h1 className="text-2xl font-semibold">Almost there</h1>
      <p className="text-ink-soft">
        This corner isn't connected to its storage yet. Open the <code>.env</code> file, paste in your two Supabase
        values, and restart the app. The README (step 3) shows exactly where to find them.
      </p>
    </main>
  )
}
