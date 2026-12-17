import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { classifyAuthLoad } from '../lib/authStatus'
import { isConfigured, supabase } from '../lib/supabase'
import type { AppSettings, Profile } from '../lib/types'

type Status = 'loading' | 'unconfigured' | 'signed-out' | 'no-access' | 'connection-error' | 'ready'

interface AuthValue {
  status: Status
  profile: Profile | null
  /** The other person in the corner. */
  other: Profile | null
  settings: AppSettings | null
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

let lastLocalProfileWriteMs = 0

/** Records that this client just wrote to `profiles` so Realtime self-echoes don't trigger redundant refreshes. */
export function markLocalProfileWrite(): void {
  lastLocalProfileWriteMs = Date.now()
}

export function wasRecentLocalProfileWrite(windowMs = 2000): boolean {
  return Date.now() - lastLocalProfileWriteMs < windowMs
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(isConfigured ? 'loading' : 'unconfigured')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [other, setOther] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const loadSeqRef = useRef(0)
  const claimedUserIdRef = useRef<string | null>(null)
  const claimInFlightRef = useRef<{
    userId: string
    promise: Promise<{ error: { code?: string | null; message?: string | null } | null }>
  } | null>(null)

  const load = useCallback(async (session: Session | null) => {
    const seq = ++loadSeqRef.current
    sessionRef.current = session
    if (!session) {
      claimedUserIdRef.current = null
      claimInFlightRef.current = null
      setProfile(null)
      setOther(null)
      setSettings(null)
      setStatus('signed-out')
      return
    }

    try {
      let claimedError: { code?: string | null; message?: string | null } | null = null
      if (claimedUserIdRef.current !== session.user.id) {
        let inFlight = claimInFlightRef.current
        if (!inFlight || inFlight.userId !== session.user.id) {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
          const promise = Promise.resolve(supabase.rpc('claim_first_login', { tz })).then((res) => ({
            error: res.error ?? null,
          }))
          inFlight = { userId: session.user.id, promise }
          claimInFlightRef.current = inFlight
        }
        try {
          const claimed = await inFlight.promise
          claimedError = claimed.error
          if (!claimedError) {
            claimedUserIdRef.current = session.user.id
          }
        } finally {
          if (claimInFlightRef.current === inFlight) {
            claimInFlightRef.current = null
          }
        }
      }

      const [p, s] = await Promise.all([
        supabase.from('profiles').select('*'),
        supabase.from('app_settings').select('*').limit(1).maybeSingle(),
      ])
      if (seq !== loadSeqRef.current) return

      const people = (p.data ?? []) as Profile[]
      const me = people.find((row) => row.id === session.user.id)
      const outcome = classifyAuthLoad({
        claimedError,
        profilesError: p.error,
        hasProfile: Boolean(me),
      })

      if (outcome !== 'ready' || !me) {
        setProfile(null)
        setOther(null)
        setSettings(null)
        setStatus(outcome === 'no-access' ? 'no-access' : 'connection-error')
        return
      }

      setProfile(me)
      setOther(people.find((row) => row.id !== me.id) ?? null)
      setSettings((s.data as AppSettings | null) ?? null)
      setStatus('ready')
    } catch {
      if (seq !== loadSeqRef.current) return
      setProfile(null)
      setOther(null)
      setSettings(null)
      setStatus('connection-error')
    }
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return
      // Deferred on purpose: calling Supabase directly inside this callback can deadlock the auth lock.
      setTimeout(() => void load(session), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [load])

  const refresh = useCallback(async () => {
    let session = sessionRef.current
    if (!session) {
      try {
        const { data } = await supabase.auth.getSession()
        session = data.session
      } catch {
        setStatus('connection-error')
        return
      }
    }
    await load(session)
  }, [load])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const value = useMemo(() => ({ status, profile, other, settings, refresh, signOut }), [status, profile, other, settings, refresh, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
